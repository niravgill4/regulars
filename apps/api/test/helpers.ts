import { randomUUID } from 'node:crypto';
import { createApp, type AppDeps } from '../src/app.ts';
import { sql } from 'drizzle-orm';
import { localDatabase } from '../src/db/local.ts';
import type { Email } from '../src/email/sender.ts';

export const NOW = new Date('2026-12-29T12:00:00Z');

export async function setup(deps: Partial<AppDeps> = {}) {
  const db = await localDatabase(':memory:');
  /** Reads or changes the database behind the API's back. */
  const query = async (text: string) => (await db.execute(sql.raw(text)) as unknown as { rows: Record<string, unknown>[] }).rows;
  const outbox: Email[] = [];
  const clock = { now: NOW };
  const all = {
    db, weather: null, now: () => clock.now, appUrl: 'http://localhost:3000', cardKey: 'test-card-key',
    email: { send: async (mail) => { outbox.push(mail); } },
    engine: async () => { throw new Error('This test has no forecast engine.'); }, llm: null, ...deps,
  } satisfies AppDeps;
  const app = createApp(all);

  /** A request with no session. */
  async function send<T = any>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await app.request(`http://localhost${path}`, {
      method,
      headers: { host: 'localhost', ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: (text ? JSON.parse(text) : null) as T, headers: res.headers };
  }

  /** Signs in the way an owner does and returns the Cookie header to send. */
  async function signIn(email: string) {
    await send('POST', '/api/auth/link', { email });
    const res = await send('POST', '/api/auth/verify', { token: tokenIn(outbox.at(-1)!) });
    if (res.status !== 200) throw new Error(`sign-in failed: ${res.status} ${JSON.stringify(res.body)}`);
    return res.headers.get('set-cookie')!.split(';')[0]!;
  }

  let session: Promise<string> | undefined;
  const cookie = () => (session ??= signIn('owner@example.com'));
  /** A request from the signed-in test owner. */
  const call = async <T = any>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    send<T>(method, path, body, { cookie: await cookie(), ...headers });

  return { app, db, query, call, send, signIn, cookie, outbox, clock, deps: all as AppDeps };
}

export const tokenIn = (mail: Email) => new URL(mail.text.match(/https?:\/\/\S+/)![0]).hash.replace('#token=', '');

/** A vendor with one truck and one geolocated location. */
export async function seedVendor(call: Awaited<ReturnType<typeof setup>>['call'], overrides: Record<string, unknown> = {}) {
  const vendor = { id: randomUUID(), name: 'Test Tacos', timezone: 'America/Chicago', currency: 'USD' };
  const truck = { id: randomUUID(), name: 'Truck 1' };
  const location = {
    id: randomUUID(), name: 'Library lot', type: 'office', lat: 41.87812, lng: -87.62981,
    typical_start: '11:30', typical_end: '14:00', ...overrides,
  };
  const base = `/api/vendors/${vendor.id}`;
  await call('POST', '/api/vendors', vendor);
  await call('POST', `${base}/trucks`, truck);
  await call('POST', `${base}/locations`, location);
  const stop = (over: Record<string, unknown> = {}) => ({
    id: randomUUID(), truck_id: truck.id, location_id: location.id, date: '2026-12-21',
    gross_sales_cents: 54_300, transactions_count: 41, ...over,
  });
  return { vendor, truck, location, base, stop };
}
