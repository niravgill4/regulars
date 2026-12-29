// The store against the real API, with the network under the test's control.
import 'fake-indexeddb/auto';
import { beforeEach, expect, test, vi } from 'vitest';
import type { Stop } from '@regulars/contracts';
import { setup } from '../../api/test/helpers.ts';
import type { Reply } from '../lib/api.ts';
import type { AuthClient } from '../lib/auth.ts';
import { Local } from '../lib/db.ts';
import { Store } from '../lib/store.ts';

const VENDOR = '11111111-1111-4111-8111-111111111111';
const TRUCK = '22222222-2222-4222-8222-222222222222';
let net: { mode: 'up' | 'down' | 'lose-reply' | 'signed-out' };
let api: Awaited<ReturnType<typeof setup>>;
let store: Store;
let local: Local;
let n = 0;
let ana: string;
let ben: string;
/** Whoever is signed in on this phone. */
let cookie: string;

async function send<T>(method: string, path: string, body?: unknown): Promise<Reply<T>> {
  if (net.mode === 'down') return { ok: false, kind: 'unreachable' };
  const res = await api.send(method, `/api${path}`, body, net.mode === 'signed-out' ? {} : { cookie });
  if (net.mode === 'lose-reply') return { ok: false, kind: 'unreachable' };
  if (res.status === 401) return { ok: false, kind: 'signed-out' };
  return res.status < 300 ? { ok: true, data: res.body } : { ok: false, kind: 'refused', ...res.body.error, existingId: res.body.error.existing_id };
}
const session: AuthClient['session'] = async () => {
  if (net.mode === 'down') return { state: 'unreachable' };
  const reply = await api.send('GET', '/api/auth/session', undefined, net.mode === 'signed-out' ? {} : { cookie });
  return reply.status === 401 ? { state: 'signed-out' } : { state: 'signed-in', owner: reply.body.owner };
};
const onServer = async (): Promise<Stop[]> => (await api.send('GET', `/api/vendors/${VENDOR}/stops`, undefined, { cookie: ana })).body.items ?? [];
const setUp = async () => {
  await store.createVendor({ id: VENDOR, name: 'Taco Norte', timezone: 'America/Chicago', currency: 'USD' }, [{ id: TRUCK, name: 'Taco Norte' }]);
  return store.saveLocation(null, { name: 'Riverside', type: 'brewery', typical_start: '17:00', typical_end: '21:00' });
};
const log = (location_id: string, date: string, sales = 50000) =>
  store.createStop({ truck_id: TRUCK, location_id, date, gross_sales_cents: sales, transactions_count: 40 });

beforeEach(async () => {
  net = { mode: 'up' };
  api = await setup();
  ana = cookie = await api.signIn('ana@example.com');
  ben = await api.signIn('ben@example.com');
  local = new Local(`t${n++}`);
  store = new Store(local, send as never, session);
  await store.reload();
});

test('truck details change on the phone at once and reach the server, new trucks too', async () => {
  await setUp();
  const second = '33333333-3333-4333-8333-333333333333';
  net.mode = 'down';
  await store.saveTruck(TRUCK, false, { name: 'Taco Sur', capacity_per_hour: 60 });
  await store.saveTruck(second, true, { name: 'Second', capacity_per_hour: null });
  await store.saveVendor({ currency: 'CAD' });
  expect(store.state.trucks.map((t) => t.name)).toEqual(['Taco Sur', 'Second']);
  expect(store.state.vendor!.currency).toBe('CAD');
  net.mode = 'up';
  await store.sync();
  const trucks = (await api.send('GET', `/api/vendors/${VENDOR}/trucks`, undefined, { cookie: ana })).body.items as { name: string; capacity_per_hour: number | null }[];
  expect(trucks.map((t) => [t.name, t.capacity_per_hour]).sort()).toEqual([['Second', null], ['Taco Sur', 60]]);
  expect((await api.send('GET', `/api/vendors/${VENDOR}`, undefined, { cookie: ana })).body).toMatchObject({ currency: 'CAD', timezone: 'America/Chicago' });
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
  await api.send('DELETE', `/api/vendors/${VENDOR}`, undefined, { cookie });
  await store.sync({ pull: true });
  expect(store.state.connection).toBe('gone');
});

test('nothing is sent while a different owner is signed in', async () => {
  const place = await setUp();
  await store.sync();
  cookie = ben;
  await log(place, '2026-12-28');
  await store.sync();
  expect(store.state.connection).toBe('other-owner');
  expect(await onServer()).toHaveLength(0);
  cookie = ana;
  await store.sync();
  expect(await onServer()).toHaveLength(1);
});

/** Holds the reply to the next request of one kind until released. */
function held(method: string, part: string) {
  let release!: () => void, reached!: () => void;
  const gate = new Promise<void>((r) => { release = r; }), waiting = new Promise<void>((r) => { reached = r; });
  let once = true;
  const slow = async <T>(m: string, path: string, body?: unknown): Promise<Reply<T>> => {
    const reply = await send<T>(m, path, body);
    if (once && m === method && path.includes(part)) { once = false; reached(); await gate; }
    return reply;
  };
  return { slow, waiting, release };
}

test('a download still arriving when the device is cleared does not put the records back', async () => {
  const place = await setUp();
  await log(place, '2026-12-22');
  await store.sync();
  const { slow, waiting, release } = held('GET', '/stops');
  const weak = new Store(local, slow as never, session);
  await weak.reload();
  const pull = weak.sync({ pull: true });
  await waiting;
  await weak.clear();
  release();
  await pull;
  expect(await local.load()).toMatchObject({ meta: { vendorId: null, ownerId: null }, changes: [], snapshot: { vendor: null, stops: [] } });
  expect(weak.state.stops).toEqual([]);
});

test('a save still on its way when the device is cleared leaves nothing behind', async () => {
  const place = await setUp();
  await store.sync();
  for (const refuse of [false, true]) {
    await local.setMeta({ vendorId: VENDOR });
    const { slow, waiting, release } = held('POST', '/stops');
    const weak = new Store(local, slow as never, session);
    await weak.reload();
    // The second is turned down by the server, which the phone would otherwise note on the change.
    await weak.createStop({ truck_id: TRUCK, location_id: place, date: refuse ? '2026-12-23' : '2026-12-24', gross_sales_cents: refuse ? -1 : 50000, transactions_count: 40 });
    const push = weak.sync();
    await waiting;
    await weak.clear();
    release();
    await push;
    expect(await local.load()).toMatchObject({ changes: [], snapshot: { vendor: null, stops: [] } });
  }
});
