import { randomUUID } from 'node:crypto';
import { createApp, type AppDeps } from '../src/app.ts';
import { openDatabase } from '../src/db/client.ts';

export const NOW = new Date('2026-12-29T12:00:00Z');

export function setup(deps: Partial<AppDeps> = {}) {
  const db = openDatabase(':memory:');
  const app = createApp({ db, weather: null, now: () => NOW, ...deps });
  async function call<T = any>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await app.request(`http://localhost${path}`, {
      method,
      headers: { host: 'localhost', ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: (text ? JSON.parse(text) : null) as T };
  }
  return { app, db, call };
}

/** A vendor with one truck and one geolocated location. */
export async function seedVendor(call: ReturnType<typeof setup>['call'], overrides: Record<string, unknown> = {}) {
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
