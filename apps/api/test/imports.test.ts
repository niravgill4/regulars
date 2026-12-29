import { randomUUID } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { describe, expect, test, vi } from 'vitest';
import { STOPS_TEMPLATE } from '@regulars/importers';
import { FIXTURES, readFixture } from '../src/fixtures.ts';
import type { WeatherProvider } from '../src/weather/provider.ts';
import { readFileSync } from 'node:fs';
import { seedVendor, setup } from './helpers.ts';

const csv = (...lines: string[]) => lines.join('\n') + '\n';

async function world(deps: Parameters<typeof setup>[0] = {}) {
  const api = await setup(deps);
  const seeded = await seedVendor(api.call);
  const imports = `${seeded.base}/imports`;
  const preview = (body: Record<string, unknown>) => api.call('POST', `${imports}/preview`, body);
  const commit = (body: Record<string, unknown>) => api.call('POST', `${imports}/commit`, body);
  const logged = async () => (await api.call('GET', `${seeded.base}/stops`)).body;
  return { ...api, ...seeded, preview, commit, logged };
}

const sales = csv(
  'Date,Time,Amount,Order ID',
  '2026-12-01,11:45,10.00,A', '2026-12-01,12:30,15.50,B', '2026-12-02,12:00,8.00,C',
);
const days = (location: string) => ({ '2026-12-01': location, '2026-12-02': location });

describe('importing sales', () => {
  test('preview counts everything and writes nothing', async () => {
    const t = await world();
    const before = await t.preview({ content: sales });
    expect(before.status).toBe(200);
    expect(before.body).toMatchObject({
      format: 'generic', kind: 'transactions', rows: { total: 3, bad: 0, skipped: 0 },
      stops: { new: 0, needs_location: 2 }, items: [],
    });
    expect(before.body.days.map((d: any) => [d.date, d.sales_cents, d.orders, d.suggested_location_id])).toEqual([
      ['2026-12-01', 2550, 2, t.location.id], ['2026-12-02', 800, 1, t.location.id],
    ]);
    const after = await t.preview({ content: sales, days: days(t.location.id) });
    expect(after.body.stops).toEqual({ new: 2, already_logged: 0, different: 0, needs_location: 0, left_out: 0 });
    expect(after.body).toMatchObject({ from: '2026-12-01', to: '2026-12-02' });
    expect(await t.logged()).toMatchObject({ total: 0 });
  });

  test('commit adds the stops once, however often the file is sent', async () => {
    const t = await world();
    const body = { content: sales, days: days(t.location.id) };
    const first = await t.commit(body);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ created: 2, stops: { new: 2 } });
    const again = await t.commit(body);
    expect(again.body).toMatchObject({ created: 0, stops: { new: 0, already_logged: 2, different: 0 } });
    const { items } = await t.logged();
    expect(items.map((s: any) => [s.date, s.start_time, s.end_time, s.gross_sales_cents, s.transactions_count, s.truck_id])).toEqual([
      ['2026-12-02', '11:30', '14:00', 800, 1, t.truck.id], ['2026-12-01', '11:30', '14:00', 2550, 2, t.truck.id],
    ]);
  });

  test('putting the same days somewhere else the second time adds nothing', async () => {
    const t = await world();
    const other = randomUUID();
    await t.call('POST', `${t.base}/locations`, { id: other, name: 'Brewery', type: 'brewery' });
    await t.commit({ content: sales, days: days(t.location.id) });
    expect((await t.commit({ content: sales, days: days(other) })).body).toMatchObject({ created: 0, stops: { already_logged: 2 } });
    expect((await t.logged()).total).toBe(2);
  });

  test('a stop already logged by hand is left alone, and a difference is reported', async () => {
    const t = await world();
    await t.call('POST', `${t.base}/stops`, t.stop({ date: '2026-12-01', gross_sales_cents: 2550, transactions_count: 2 }));
    await t.call('POST', `${t.base}/stops`, t.stop({ date: '2026-12-02', gross_sales_cents: 999, transactions_count: 1 }));
    const out = await t.commit({ content: sales, days: days(t.location.id) });
    expect(out.body).toMatchObject({ created: 0, stops: { new: 0, already_logged: 1, different: 1 } });
    expect(out.body.items.map((i: any) => [i.date, i.status])).toEqual([['2026-12-02', 'different'], ['2026-12-01', 'already_logged']]);
    expect((await t.logged()).items[0].gross_sales_cents).toBe(999);
  });

  test('sales outside the usual hours keep their own times', async () => {
    const t = await world();
    await t.commit({ content: csv('Date,Time,Amount', '2026-12-01,17:10,5', '2026-12-01,20:40,5'), days: days(t.location.id) });
    expect((await t.logged()).items[0]).toMatchObject({ start_time: '17:10', end_time: '20:40', utc_offset: '-06:00' });
  });

  test('a day that has not happened yet is reported, not stored', async () => {
    const t = await world();
    const out = await t.commit({ content: csv('Date,Amount', '2027-01-05,5'), days: { '2027-01-05': t.location.id } });
    expect(out.body).toMatchObject({ created: 0, rows: { bad: 1 } });
    expect(out.body.problems).toEqual([{ row: 2, kind: 'bad', reason: 'The date is in the future.' }]);
  });

  test('bad rows are counted by reason', async () => {
    const t = await world();
    const bad = Array.from({ length: 150 }, () => 'never,5');
    const out = await t.preview({ content: csv('Date,Amount', ...bad) });
    expect(out.body.rows).toEqual({ total: 150, bad: 150, skipped: 0 });
    expect(out.body.problems).toHaveLength(100);
    expect(out.body.problem_counts).toEqual([{ kind: 'bad', reason: 'The date could not be read.', count: 150 }]);
  });
});

describe('importing the owner’s own log', () => {
  test('the template imports as it is, once', async () => {
    const t = await world();
    expect((await t.commit({ content: STOPS_TEMPLATE })).body).toMatchObject({ format: 'stops', created: 2 });
    expect((await t.commit({ content: STOPS_TEMPLATE })).body).toMatchObject({ created: 0, stops: { already_logged: 2 } });
    expect((await t.logged()).items[0]).toMatchObject({ cancelled: true, cancel_reason: 'weather', notes: 'Rained out' });
  });

  test('keeps weather from the file', async () => {
    const t = await world();
    await t.commit({ content: csv('date,location,gross_sales,temp_c,precip_mm', '2026-12-01,Library lot,5,-3,1.5') });
    expect((await t.logged()).items[0].weather).toMatchObject({ temp_c: -3, precip_mm: 1.5, source: 'manual' });
  });

  test('two rows for the same stop are not both stored', async () => {
    const t = await world();
    const out = await t.commit({ content: csv('date,location,gross_sales', '2026-12-01,Library lot,5', '2026-12-01,Library lot,6') });
    expect(out.body).toMatchObject({ created: 1, rows: { bad: 1 } });
    expect(out.body.problems[0]).toMatchObject({ row: 3, reason: 'The same stop is in the file twice.' });
  });

  test('two trucks with the same rows each get their stops', async () => {
    const t = await world();
    const second = randomUUID();
    await t.call('POST', `${t.base}/trucks`, { id: second, name: 'Truck 2' });
    const content = csv('date,location,gross_sales,cancelled,cancel_reason', '2026-12-01,Library lot,,yes,weather');
    expect((await t.commit({ content, truck_id: t.truck.id })).body.created).toBe(1);
    expect((await t.commit({ content, truck_id: second })).body.created).toBe(1);
    expect((await t.commit({ content, truck_id: second })).body.created).toBe(0);
  });

  test('suggests the usual place for the weekday', async () => {
    const t = await world();
    const brewery = randomUUID();
    await t.call('POST', `${t.base}/locations`, { id: brewery, name: 'Brewery', type: 'brewery' });
    // 2026-11-05 and 11-12 are Thursdays.
    await t.call('POST', `${t.base}/stops`, t.stop({ date: '2026-11-05', location_id: brewery }));
    await t.call('POST', `${t.base}/stops`, t.stop({ date: '2026-11-12', location_id: brewery }));
    const out = await t.preview({ content: csv('Date,Amount', '2026-12-03,5', '2026-12-04,5') });
    expect(out.body.days.map((d: any) => d.suggested_location_id)).toEqual([brewery, null]);
  });

  test.each(FIXTURES)('the %s fixture imports twice with no duplicates', async (slug) => {
    const api = await setup();
    const { vendor, trucks, locations } = readFixture(slug);
    await api.call('POST', '/api/vendors', vendor);
    for (const truck of trucks) await api.call('POST', `/api/vendors/${vendor.id}/trucks`, truck);
    for (const location of locations) await api.call('POST', `/api/vendors/${vendor.id}/locations`, location);
    const content = readFileSync(new URL(`../../../fixtures/${slug}/stops.csv`, import.meta.url), 'utf8');
    const rows = content.trim().split('\n').length - 1;
    const commit = () => api.call('POST', `/api/vendors/${vendor.id}/imports/commit`, { content });
    expect((await commit()).body).toMatchObject({ created: rows, rows: { total: rows, bad: 0 } });
    expect((await commit()).body).toMatchObject({ created: 0, stops: { already_logged: rows } });
  });
});

describe('importing POS exports', () => {
  test.each(['square', 'toast', 'clover', 'sumup'])('the %s export imports correctly, and nothing is added twice', async (format) => {
    const t = await world();
    const content = readFileSync(new URL(`../../../packages/importers/test/fixtures/${format}.csv`, import.meta.url), 'utf8');
    const seen = (await t.preview({ content })).body;
    expect(seen.format).toBe(format);
    // Every name and every day the file leaves open is put at the one location.
    const places = Object.fromEntries(seen.places.map((p: any) => [p.tag, t.location.id]));
    const dates = (await t.preview({ content, places })).body.days.map((d: any) => d.date);
    const choices = { places, days: Object.fromEntries(dates.map((d: string) => [d, t.location.id])) };
    const first = (await t.commit({ content, ...choices })).body;
    expect(first.created).toBeGreaterThan(0);
    expect(first).toMatchObject({ rows: { bad: 0 }, stops: { needs_location: 0, different: 0 } });
    expect((await t.logged()).total).toBe(first.created);
    expect((await t.commit({ content, ...choices })).body).toMatchObject({ created: 0, stops: { already_logged: first.created } });
    expect((await t.logged()).total).toBe(first.created);
  });
});

describe('card codes', () => {
  const file = csv(
    'Date,Time,Time Zone,Gross Sales,Transaction ID,Card Brand,PAN Suffix,Customer Name',
    '2026-12-01,11:45,CST,10.00,A,Visa,9731,Pat Sample',
    '2026-12-01,12:30,CST,15.50,B,,,',
    '2026-12-02,12:00,CST,8.00,C,Visa,9731,Pat Sample',
  );
  const stored = async (t: Awaited<ReturnType<typeof world>>) => (await t.call('GET', `${t.base}/card-visits`)).body;

  test('nothing is kept unless the owner asks', async () => {
    const t = await world();
    const seen = (await t.preview({ content: file, days: days(t.location.id) })).body;
    expect(seen.cards).toEqual({ available: true, visits: 2, new_visits: 2, distinct: 1 });
    expect((await t.commit({ content: file, days: days(t.location.id) })).body.saved_visits).toBe(0);
    expect(await stored(t)).toEqual({ visits: 0, distinct: 0, from: null, to: null, sample: [] });
  });

  test('keeps a scrambled code, the time and the amount, once', async () => {
    const t = await world();
    const body = { content: file, days: days(t.location.id), save_cards: true };
    expect((await t.commit(body)).body).toMatchObject({ created: 2, saved_visits: 2 });
    expect((await t.commit(body)).body).toMatchObject({ created: 0, saved_visits: 0, cards: { visits: 2, new_visits: 0 } });
    const data = await stored(t);
    expect(data).toMatchObject({ visits: 2, distinct: 1 });
    expect(data.sample[0]).toEqual({ timestamp: '2026-12-02T12:00:00-06:00', amount_cents: 800, customer_key: data.sample[1].customer_key });
    expect(data.sample[0].customer_key).toMatch(/^[0-9a-f]{64}$/);
    // No digits or names anywhere in the database. Ids and codes are long hex, so they are cut first.
    const tables = await t.query("select tablename from pg_tables where schemaname = 'public'");
    const everything = await Promise.all(tables.map((r) => t.query(`select * from ${r.tablename}`)));
    const text = JSON.stringify(everything).replace(/[0-9a-f-]{32,}/g, '');
    expect(tables.length).toBeGreaterThan(10);
    expect(text).not.toContain('9731');
    expect(text).not.toContain('Pat Sample');
  });

  test('can be switched on for a file already imported', async () => {
    const t = await world();
    await t.commit({ content: file, days: days(t.location.id) });
    expect((await t.commit({ content: file, days: days(t.location.id), save_cards: true })).body).toMatchObject({ created: 0, saved_visits: 2 });
  });

  test('the same card looks different to another vendor', async () => {
    const t = await world();
    const u = await seedVendor(t.call);
    await t.commit({ content: file, days: days(t.location.id), save_cards: true });
    await t.call('POST', `${u.base}/imports/commit`, { content: file, days: days(u.location.id), save_cards: true });
    const other = (await t.call('GET', `${u.base}/card-visits`)).body;
    expect(other.visits).toBe(2);
    expect(other.sample[0].customer_key).not.toBe((await stored(t)).sample[0].customer_key);
  });

  // Without this, four digits and a card type could be guessed from an id by trying them all.
  test('ids made from a file cannot be worked out without the secret', async () => {
    const ids = async (cardKey: string) => {
      const t = await world({ cardKey });
      // The same vendor, location and file each time, so only the secret differs.
      await t.query(`update locations set id = '00000000-0000-4000-8000-00000000000a' where id = '${t.location.id}'`);
      await t.commit({ content: file, days: days('00000000-0000-4000-8000-00000000000a'), save_cards: true });
      return (await t.query('select id from stops union all select id from visits order by id')).map((r) => r.id);
    };
    const first = await ids('one-secret');
    expect(first).toHaveLength(4);
    const other = await ids('another-secret');
    expect(other.filter((id) => first.includes(id))).toEqual([]);
  });

  test('the owner can delete it all, and only their own', async () => {
    const t = await world();
    await t.commit({ content: file, days: days(t.location.id), save_cards: true });
    const stranger = await t.signIn('other@example.com');
    expect((await t.send('DELETE', `${t.base}/card-visits`, undefined, { cookie: stranger })).status).toBe(404);
    expect((await t.call('DELETE', `${t.base}/card-visits`)).status).toBe(204);
    expect((await stored(t)).visits).toBe(0);
    expect((await t.logged()).total).toBe(2);
  });

  test('deleting a stop takes its card visits with it', async () => {
    const t = await world();
    await t.commit({ content: file, days: days(t.location.id), save_cards: true });
    await t.call('DELETE', `${t.base}/stops/${(await t.logged()).items[0].id}`);
    expect((await stored(t)).visits).toBe(1);
  });
});

describe('weather', () => {
  test('is filled in after the import, not while the owner waits', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const weather: WeatherProvider = {
      fetchDay: async () => { await gate; return Array.from({ length: 24 }, () => ({ temp_c: 4, precip_mm: 0, wind_kph: 10, code: 0 })); },
    };
    const t = await world({ weather });
    expect((await t.commit({ content: sales, days: days(t.location.id) })).body.created).toBe(2);
    expect((await t.logged()).items[0].weather.temp_c).toBeNull();
    release();
    await vi.waitFor(async () => expect((await t.logged()).items.map((s: any) => s.weather.temp_c)).toEqual([4, 4]));
  });
});

describe('who and what is accepted', () => {
  test('needs a session, and the vendor must be the owner’s', async () => {
    const t = await world();
    expect((await t.send('POST', `${t.base}/imports/preview`, { content: sales })).status).toBe(401);
    const other = await t.signIn('other@example.com');
    expect((await t.send('POST', `${t.base}/imports/commit`, { content: sales }, { cookie: other })).status).toBe(404);
  });

  test('a location or truck that is not theirs is refused', async () => {
    const t = await world();
    const id = randomUUID();
    for (const extra of [{ days: days(id) }, { places: { Main: id } }, { truck_id: id }]) {
      expect((await t.commit({ content: sales, ...extra })).status).toBe(400);
    }
  });

  test('two trucks means the owner says which', async () => {
    const t = await world();
    const second = randomUUID();
    await t.call('POST', `${t.base}/trucks`, { id: second, name: 'Truck 2' });
    const refused = await t.preview({ content: sales });
    expect(refused.body.error.fields).toEqual({ truck_id: 'Pick the truck these sales are from.' });
    await t.commit({ content: sales, truck_id: second, days: days(t.location.id) });
    expect((await t.logged()).items[0].truck_id).toBe(second);
  });

  test('commit refuses a file whose columns are not chosen yet', async () => {
    const t = await world();
    const content = csv('When,Money', '2026-12-01,5');
    expect((await t.preview({ content })).body.missing).toEqual(['date', 'amount']);
    const refused = await t.commit({ content });
    expect(refused.status).toBe(400);
    expect(refused.body.error.fields).toHaveProperty('columns');
  });

  test('a file that is not CSV gets a plain message', async () => {
    const t = await world();
    const refused = await t.preview({ content: 'Date,Amount\n' });
    expect(refused.status).toBe(400);
    expect(refused.body.error.fields).toEqual({ content: 'The file has no rows under its headings.' });
  });

  test('takes a gzipped file, and caps what it unpacks to', async () => {
    const t = await world();
    const send = async (body: string) => t.app.request(`http://localhost${t.base}/imports/preview`, {
      method: 'POST',
      headers: { host: 'localhost', cookie: await t.cookie(), 'content-type': 'application/json', 'content-encoding': 'gzip' },
      body: gzipSync(body),
    });
    const ok = await send(JSON.stringify({ content: sales }));
    expect([ok.status, ((await ok.json()) as any).rows.total]).toEqual([200, 3]);
    expect((await send('x'.repeat(41 * 1024 * 1024))).status).toBe(413);
  });

  test('takes a large file, while other requests stay small', async () => {
    const t = await world();
    const content = csv('Date,Amount', ...Array.from({ length: 20_000 }, () => '2026-12-01,1.00'));
    expect((await t.preview({ content })).status).toBe(200);
    expect((await t.call('POST', `${t.base}/trucks`, { id: randomUUID(), name: 'x'.repeat(70_000) })).status).toBe(413);
  });
});
