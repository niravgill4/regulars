// The store against the real API, with the network under the test's control.
import 'fake-indexeddb/auto';
import { beforeEach, expect, test, vi } from 'vitest';
import type { Stop } from '@regulars/contracts';
import { createApp } from '../../api/src/app.ts';
import { openDatabase } from '../../api/src/db/client.ts';
import type { Reply } from '../lib/api.ts';
import type { AuthClient } from '../lib/auth.ts';
import { Local } from '../lib/db.ts';
import { Store } from '../lib/store.ts';

const VENDOR = '11111111-1111-4111-8111-111111111111';
const TRUCK = '22222222-2222-4222-8222-222222222222';
let net: { mode: 'up' | 'down' | 'lose-reply' | 'signed-out' };
let app: ReturnType<typeof createApp>;
let store: Store;
let local: Local;
let n = 0;
let owner: string | null;
const session: AuthClient['session'] = async () => {
  if (net.mode === 'down') return { state: 'unreachable' };
  if (net.mode === 'signed-out') return { state: 'signed-out' };
  return owner ? { state: 'signed-in', owner: { id: owner, email: `${owner}@example.com` } } : { state: 'not-connected' };
};

async function send<T>(method: string, path: string, body?: unknown): Promise<Reply<T>> {
  if (net.mode === 'down') return { ok: false, kind: 'unreachable' };
  if (net.mode === 'signed-out') return { ok: false, kind: 'signed-out' };
  const res = await app.request(`http://localhost/api${path}`, {
    method, headers: { host: 'localhost', 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (net.mode === 'lose-reply') return { ok: false, kind: 'unreachable' };
  if (res.status === 204) return { ok: true, data: undefined as T };
  const json = (await res.json()) as never as { error: { code: string; message: string; existing_id?: string } };
  return res.ok ? { ok: true, data: json as T } : { ok: false, kind: 'refused', ...json.error, existingId: json.error.existing_id };
}
const onServer = async () => {
  const res = await app.request(`http://localhost/api/vendors/${VENDOR}/stops`, { headers: { host: 'localhost' } });
  return res.status === 404 ? [] : ((await res.json()) as { items: Stop[] }).items;
};
const setUp = async () => {
  await store.createVendor({ id: VENDOR, name: 'Taco Norte', timezone: 'America/Chicago', currency: 'USD' }, [{ id: TRUCK, name: 'Taco Norte' }]);
  return store.saveLocation(null, { name: 'Riverside', type: 'brewery', typical_start: '17:00', typical_end: '21:00' });
};
const log = (location_id: string, date: string, sales = 50000) =>
  store.createStop({ truck_id: TRUCK, location_id, date, gross_sales_cents: sales, transactions_count: 40 });

beforeEach(async () => {
  net = { mode: 'up' };
  owner = null;
  app = createApp({ db: openDatabase(':memory:'), weather: null, now: () => new Date('2026-12-29T18:00Z') });
  local = new Local(`t${n++}`);
  store = new Store(local, send as never, session);
  await store.reload();
});

test('setup and a week of stops made offline all arrive once online', async () => {
  net.mode = 'down';
  const place = await setUp();
  for (let d = 22; d < 29; d++) await log(place, `2026-12-${d}`);
  await store.sync();
  expect(store.state.connection).toBe('unreachable');
  expect(store.state.stops).toHaveLength(7);
  expect(store.state.stops[0]).toMatchObject({ date: '2026-12-28', start_time: '17:00', sync: 'waiting' });

  // Closing and reopening the app keeps them.
  const reopened = new Store(local, send as never, session);
  await reopened.reload();
  expect(reopened.state.stops).toHaveLength(7);

  net.mode = 'up';
  await reopened.sync();
  expect(await onServer()).toHaveLength(7);
  expect(reopened.state).toMatchObject({ connection: 'idle', changes: [] });
  expect(reopened.state.stops.every((s) => s.sync === 'synced')).toBe(true);
});

test('a lost reply does not log the stop twice, even when it was edited meanwhile', async () => {
  const place = await setUp();
  await store.sync();
  net.mode = 'lose-reply';
  const id = await log(place, '2026-12-28');
  await store.sync();
  await store.updateStop(id, { gross_sales_cents: 60000 });
  net.mode = 'up';
  await store.sync();
  expect(await onServer()).toMatchObject([{ id, gross_sales_cents: 60000 }]);
  expect(store.state.changes).toEqual([]);
});

test('signed out keeps the queue and sends it after sign-in', async () => {
  const place = await setUp();
  await store.sync();
  net.mode = 'signed-out';
  await log(place, '2026-12-28');
  await store.sync();
  expect(store.state).toMatchObject({ connection: 'signed-out' });
  expect(store.state.changes).toHaveLength(1);
  net.mode = 'up';
  await store.sync();
  expect(await onServer()).toHaveLength(1);
});

test('a refused stop waits for the owner, does not block others, and can be fixed or dropped', async () => {
  const place = await setUp();
  await log(place, '2026-12-28');
  await store.sync();
  const twin = await log(place, '2026-12-28', 100);
  await log(place, '2026-12-27');
  await store.sync();
  expect(await onServer()).toHaveLength(2);
  expect(store.state.stops.find((s) => s.id === twin)).toMatchObject({ sync: 'problem', problem: { message: expect.stringContaining('already logged') } });

  await store.updateStop(twin, { date: '2026-12-26' });
  await store.sync();
  expect(await onServer()).toHaveLength(3);
  expect(store.state.changes).toEqual([]);

  const again = await log(place, '2026-12-26', 100);
  await store.sync();
  await store.discard(again);
  await store.sync();
  expect(store.state.stops).toHaveLength(3);
});

test('a delete can be undone, before and after it was sent', async () => {
  const place = await setUp();
  const id = await log(place, '2026-12-28');
  await store.sync();
  const undo = await store.deleteStop(id);
  await store.sync();
  expect(store.state.stops).toHaveLength(0);
  expect(await onServer()).toHaveLength(1);
  await undo();
  await store.sync();
  expect(store.state.stops).toHaveLength(1);

  const later = await store.deleteStop(id);
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000);
  await store.sync();
  vi.restoreAllMocks();
  expect(await onServer()).toHaveLength(0);
  await later();
  await store.sync();
  expect(await onServer()).toMatchObject([{ id, gross_sales_cents: 50000 }]);
});

test('deleting a refused stop removes it here, and undo brings it back with its problem', async () => {
  const place = await setUp();
  await log(place, '2026-12-28');
  await store.sync();
  const twin = await log(place, '2026-12-28', 100);
  await store.sync();
  const undo = await store.deleteStop(twin);
  expect(store.state.stops).toHaveLength(1);
  expect(store.state.changes).toEqual([]);
  await undo();
  expect(store.state.stops.find((s) => s.id === twin)?.sync).toBe('problem');
});

test('another phone\'s stops show up after a pull, under this phone\'s unsent ones', async () => {
  const place = await setUp();
  await store.sync();
  const other = new Store(new Local(`other${n}`), send as never, session);
  await other.setMeta({ vendorId: VENDOR });
  await other.sync();
  await other.createStop({ truck_id: TRUCK, location_id: place, date: '2026-12-20', gross_sales_cents: 1 });
  await other.sync();
  net.mode = 'down';
  await log(place, '2026-12-28');
  await store.sync();
  net.mode = 'up';
  await store.sync({ pull: true });
  expect(store.state.stops.map((s) => s.date)).toEqual(['2026-12-28', '2026-12-20']);
});

test('records removed on the server are reported as gone, not as a bad connection', async () => {
  await setUp();
  await store.sync();
  await app.request(`http://localhost/api/vendors/${VENDOR}`, { method: 'DELETE', headers: { host: 'localhost' } });
  await store.sync({ pull: true });
  expect(store.state.connection).toBe('gone');
});

test('nothing is sent while a different owner is signed in', async () => {
  owner = 'ana';
  const place = await setUp();
  await store.sync();
  owner = 'ben';
  await log(place, '2026-12-28');
  await store.sync();
  expect(store.state.connection).toBe('other-owner');
  expect(await onServer()).toHaveLength(0);
  owner = 'ana';
  await store.sync();
  expect(await onServer()).toHaveLength(1);
});
