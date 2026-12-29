// What is stored for an account: counting it, downloading it, deleting it, and what may leave the app.
// Deletion is only ever run here on made-up data, in a database kept in memory.
import { randomUUID } from 'node:crypto';
import { crc32, inflateRawSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { getTableName, is, sql } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import { parse as parseCsv } from 'csv-parse/sync';
import type { AppDeps } from '../src/app.ts';
import * as schema from '../src/db/schema.ts';
import { loadFixtures, readFixture } from '../src/fixtures.ts';
import { runNextJob } from '../src/jobs/worker.ts';
import { localEngine, type Engine } from '../src/engine/run.ts';
import { NOW, seedVendor, setup } from './helpers.ts';

type World = Awaited<ReturnType<typeof setup>>;

const TABLES = Object.values(schema).filter((t) => is(t, PgTable)).map((t) => getTableName(t as PgTable));

const rowCounts = async (t: World) => Object.fromEntries(await Promise.all(TABLES.map(async (name) =>
  [name, Number((await t.query(`SELECT count(*) AS n FROM ${name}`))[0]!.n)] as const)));

/** Reads a zip the way an unzip tool does: from the list at its end. */
function unzip(zip: Buffer): Map<string, string> {
  const end = zip.length - 22;
  expect(zip.readUInt32LE(end)).toBe(0x06054b50);
  const files = new Map<string, string>();
  let at = zip.readUInt32LE(end + 16);
  for (let i = 0; i < zip.readUInt16LE(end + 10); i++) {
    expect(zip.readUInt32LE(at)).toBe(0x02014b50);
    const [packed, plain, nameLength] = [zip.readUInt32LE(at + 20), zip.readUInt32LE(at + 24), zip.readUInt16LE(at + 28)];
    const local = zip.readUInt32LE(at + 42);
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength);
    expect(zip.readUInt32LE(local)).toBe(0x04034b50);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const content = inflateRawSync(zip.subarray(start, start + packed));
    expect([content.length, crc32(content)]).toEqual([plain, zip.readUInt32LE(at + 16)]);
    files.set(name, content.toString('utf8'));
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return files;
}

async function download(t: World, cookie?: string) {
  const res = await t.app.request('http://localhost/api/account/export', { headers: { host: 'localhost', cookie: cookie ?? await t.cookie() } });
  return { res, zip: Buffer.from(await res.arrayBuffer()) };
}

const rows = (files: Map<string, string>, name: string) =>
  parseCsv(files.get(name)!, { bom: true, columns: true }) as Record<string, string>[];

const card = 'Date,Time,Gross Sales,Transaction ID,Location,Card Brand,PAN Suffix\n'
  + '2026-12-22,12:01,$12.00,a1,Library lot,Visa,9731\n'
  + '2026-12-22,12:09,$8.50,a2,Library lot,Visa,9731\n';

/** An owner with something in every table. */
async function full(deps: Partial<AppDeps> = {}) {
  const t = await setup(deps);
  const mine = await seedVendor(t.call, { notes: 'Gate code 4411', address: '1 Made Up Street' });
  const stop = mine.stop();
  await t.call('POST', `${mine.base}/stops`, stop);
  const commit = await t.call('POST', `${mine.base}/imports/commit`, { content: card, format: 'square', places: { 'Library lot': mine.location.id }, save_cards: true });
  expect([commit.status, commit.body.saved_visits]).toEqual([200, 2]);
  // A plan and what a finished run leaves behind, without needing the forecast engine.
  const scenario = randomUUID();
  const at = NOW.toISOString();
  await t.db.insert(schema.scenarios).values({
    id: scenario, vendor_id: mine.vendor.id, name: 'Prices up', base_period_from: '2026-10-27', base_period_to: '2026-12-22',
    changes: [{ type: 'change_prices', percent: 10 }], summary: ['Raise prices by 10%'], status: 'done', created_at: at,
  });
  const range = { p10: -1200, p50: 300, p90: 900 };
  const [owner] = await t.db.select().from(schema.owners);
  await t.db.insert(schema.calibrationRecords).values({
    id: 'cal-1', vendor_id: mine.vendor.id, run_at: at, seed: 1, holdout_weeks: 8, mape_revenue: 0.12,
    data_stops_used: 30, data_locations_used: 3, status: 'ready', engine_output: { draws: [1] }, history: { stops: [] },
  });
  await t.db.insert(schema.results).values({
    id: 'res-1', scenario_id: scenario, calibration_snapshot_id: 'cal-1', seed: 1, draws: 100, input_snapshot: {},
    baseline_forecast: { weekly: { revenue_cents: range } }, scenario_forecast: { weekly: { revenue_cents: range } },
    delta: { revenue_cents: range }, by_segment: {},
    by_location: [{ location_id: mine.location.id, name: 'Library lot', effect: 'gains', delta: { revenue_cents: range } }],
    narrative: 'A made-up summary.', narrative_source: 'template', assumptions: ['Weather is like last year.'], created_at: at,
    details: {
      data_state: 'basic', confidence: { level: 'low', reasons: ['Only two locations so far.'] }, limitations: ['one_group'],
      regulars: { p10: 20, p50: 40, p90: 70 }, better_share: 0.62,
    },
  });
  await t.db.insert(schema.jobs).values({ id: 'job-1', vendor_id: mine.vendor.id, kind: 'scenario', scenario_id: scenario, status: 'queued', created_at: at });
  await t.db.insert(schema.runLog).values({ job_id: 'job-1', owner_id: owner!.id, created_at: at });
  await t.db.insert(schema.regulars).values({
    id: 'reg-1', vendor_id: mine.vendor.id, segment: 'all_regulars', size: 40, visit_rate_per_week: 1, location_affinity: {},
    schedule_affinity: {}, price_sensitivity: 1, loyalty_strength: 0.5, source: 'estimated', last_updated: at,
  });
  await t.db.insert(schema.weatherCache).values({ lat: 41.88, lng: -87.63, date: '2026-12-21', timezone: 'America/Chicago', hours: [], fetched_at: at });
  return { ...t, mine, scenario };
}

/** A second account on the same server, to show nothing of theirs is read or removed. */
async function neighbour(t: World) {
  const cookie = await t.signIn('other@example.com');
  const call: World['call'] = (method, path, body, headers = {}) => t.send(method, path, body, { cookie, ...headers });
  const theirs = await seedVendor(call, { name: 'Harbour steps' });
  await call('POST', `${theirs.base}/stops`, theirs.stop());
  return { cookie, call, theirs };
}

describe('what is stored', () => {
  it('counts it all for the signed-in account only', async () => {
    const t = await full();
    await neighbour(t);
    expect((await t.call('GET', '/api/account/data')).body).toEqual({
      email: 'owner@example.com', businesses: ['Test Tacos'], trucks: 1, locations: 1, stops: 2,
      first_stop: '2026-12-21', last_stop: '2026-12-22', plans: 1, card_visits: 2,
    });
  });

  it('is all zeros for a new account', async () => {
    const t = await setup();
    expect((await t.call('GET', '/api/account/data')).body).toEqual({
      email: 'owner@example.com', businesses: [], trucks: 0, locations: 0, stops: 0,
      first_stop: null, last_stop: null, plans: 0, card_visits: 0,
    });
  });

  it('needs a session', async () => {
    const t = await setup();
    for (const [method, path] of [['GET', 'data'], ['GET', 'export'], ['GET', 'privacy'], ['PATCH', 'privacy'], ['POST', 'delete']] as const) {
      expect([path, (await t.send(method, `/api/account/${path}`, method === 'GET' ? undefined : { confirm: true })).status]).toEqual([path, 401]);
    }
  });
});

describe('export', () => {
  it('is one zip of CSV files, named by the day and never cached', async () => {
    const t = await full();
    const { res, zip } = await download(t);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/zip');
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="regulars-export-2026-12-29.zip"');
    expect(res.headers.get('cache-control')).toBe('no-store');
    const files = unzip(zip);
    expect([...files.keys()].sort()).toEqual([
      'README.txt', 'account.csv', 'businesses.csv', 'card_visits.csv', 'locations.csv', 'model_accuracy.csv',
      'plan_results.csv', 'plan_results_by_location.csv', 'plan_results_text.csv', 'plans.csv', 'regulars.csv',
      'stops.csv', 'trucks.csv',
    ]);
    for (const name of files.keys()) if (name.endsWith('.csv')) expect(files.get('README.txt')).toContain(name);
  });

  it('holds the records, the card visits as stored and the results in words and ranges', async () => {
    const t = await full();
    const files = unzip((await download(t)).zip);
    expect(rows(files, 'account.csv')).toMatchObject([{ email: 'owner@example.com', weather_lookup: 'yes', ai_summaries: 'yes' }]);
    expect(rows(files, 'locations.csv')).toMatchObject([{ business: 'Test Tacos', name: 'Library lot', address: '1 Made Up Street', notes: 'Gate code 4411', lat: '41.87812' }]);
    expect(rows(files, 'stops.csv')).toMatchObject([
      { date: '2026-12-21', location: 'Library lot', start_time: '11:30', gross_sales: '543.00', orders: '41', truck: 'Truck 1', utc_offset: '-06:00' },
      { date: '2026-12-22', gross_sales: '20.50', orders: '2' },
    ]);
    const visits = rows(files, 'card_visits.csv');
    expect(visits.map((v) => [v.date, v.location, v.amount])).toEqual([['2026-12-22', 'Library lot', '12.00'], ['2026-12-22', 'Library lot', '8.50']]);
    expect(visits[0]!.card_code).toMatch(/^[0-9a-f]{64}$/);
    expect(rows(files, 'plans.csv')).toMatchObject([{ name: 'Prices up', changes_in_words: 'Raise prices by 10%' }]);
    expect(rows(files, 'plan_results.csv')).toContainEqual(expect.objectContaining(
      { plan: 'Prices up', compared: 'difference', measure: 'revenue', p10: '-12.00', p50: '3.00', p90: '9.00' }));
    expect(rows(files, 'plan_results_by_location.csv')).toMatchObject([{ plan: 'Prices up', location: 'Library lot', effect: 'gains', measure: 'revenue', p50: '3.00' }]);
    expect(rows(files, 'plan_results_text.csv').map((r) => [r.part, r.text])).toEqual([
      ['summary', 'A made-up summary.'], ['assumption', 'Weather is like last year.'], ['data', 'basic'], ['confidence', 'low'],
      ['confidence reason', 'Only two locations so far.'], ['limitation', expect.any(String)], ['share of simulations doing better', '0.62'],
    ]);
    expect(rows(files, 'plan_results.csv')).toContainEqual(expect.objectContaining({ compared: 'rough guess', measure: 'regulars', p50: '40' }));
    expect(rows(files, 'model_accuracy.csv')).toMatchObject([{ status: 'ready', holdout_weeks: '8', mape_revenue: '0.12' }]);
    // Sign-in secrets stay behind.
    const everything = [...files.values()].join('\n');
    expect(everything).not.toContain('token_hash');
    expect(everything).not.toContain((await t.query('SELECT token_hash FROM sessions'))[0]!.token_hash);
  });

  it('holds nothing of another account', async () => {
    const t = await full();
    const other = await neighbour(t);
    const everything = [...unzip((await download(t)).zip).values()].join('\n');
    expect(everything).not.toContain('Harbour steps');
    expect(everything).not.toContain('other@example.com');
    expect(everything).not.toContain(other.theirs.vendor.id);
  });

  it('keeps a spreadsheet from running typed text as a formula', async () => {
    const t = await setup();
    const { base, stop } = await seedVendor(t.call, { name: '=HYPERLINK("http://x","y")', notes: '-2+3, "quoted"\nsecond line' });
    await t.call('POST', `${base}/stops`, stop({ notes: '@SUM(A1)' }));
    const files = unzip((await download(t)).zip);
    expect(rows(files, 'locations.csv')[0]).toMatchObject({ name: '\'=HYPERLINK("http://x","y")', notes: '\'-2+3, "quoted"\nsecond line', lng: '-87.62981' });
    expect(rows(files, 'stops.csv')[0]).toMatchObject({ notes: "'@SUM(A1)", utc_offset: '-06:00' });
  });

  it('writes a stops file the importer reads back', async () => {
    const t = await setup();
    const one = await seedVendor(t.call, { name: '@ Main St' });
    await t.call('POST', `${one.base}/stops`, one.stop({ sold_out_at: '13:15', event_flag: 'holiday', event_note: 'Parade, downtown', weather: { temp_c: -3.5, precip_mm: 1.2, condition: 'snow' } }));
    await t.call('POST', `${one.base}/stops`, one.stop({ date: '2026-12-22', gross_sales_cents: null, transactions_count: null, cancelled: true, cancel_reason: 'weather', notes: '- rained off' }));
    const before = (await t.call('GET', `${one.base}/stops`)).body.items;
    const content = unzip((await download(t)).zip).get('stops.csv')!;

    // The location is matched by its name, with no choice to make.
    const two = await seedVendor(t.call, { name: '@ Main St' });
    const res = await t.call('POST', `${two.base}/imports/commit`, { content });
    expect([res.status, res.body.format, res.body.created, res.body.rows.bad]).toEqual([200, 'stops', 2, 0]);
    const after = (await t.call('GET', `${two.base}/stops`)).body.items;
    const kept = ({ id, vendor_id, truck_id, location_id, created_at, updated_at, ...rest }: any) => rest;
    expect(after.map(kept)).toEqual(before.map(kept));
  });

  it('has a file, or a stated reason, for every table', async () => {
    // A new table has to be added to the export or to this list, and to the delete test by itself.
    const exported = ['owners', 'vendors', 'trucks', 'locations', 'stops', 'visits', 'regulars', 'calibration_records', 'scenarios', 'results'];
    const leftOut = ['sign_in_links', 'sessions', 'jobs', 'run_log', 'weather_cache'];
    expect([...exported, ...leftOut].sort()).toEqual([...TABLES].sort());
  });
});

describe('export of years of card sales', () => {
  it('does not fall over on a long list', async () => {
    const t = await full();
    await t.query(`insert into visits (id, vendor_id, stop_id, amount_cents, customer_key, timestamp)
      select 'bulk-' || n, vendor_id, stop_id, 900, customer_key, timestamp from (select * from visits limit 1) v, generate_series(1, 140000) n`);
    const { res, zip } = await download(t);
    expect(res.status).toBe(200);
    expect(rows(unzip(zip), 'card_visits.csv')).toHaveLength(140002);
  }, 60_000);
});

describe('deleting everything', () => {
  it('does nothing without the confirmation', async () => {
    const t = await full();
    const before = await rowCounts(t);
    for (const body of [{}, { confirm: false }, { confirm: 'yes' }, { confirm: true, also: 1 }]) {
      const res = await t.call('POST', '/api/account/delete', body);
      expect([res.status, res.body.error.code]).toEqual([400, 'invalid_request']);
    }
    expect((await t.send('POST', '/api/account/delete', '{"confirm":true}', { cookie: await t.cookie(), 'content-type': 'text/plain' })).status).toBe(415);
    expect(await rowCounts(t)).toEqual(before);
  });

  it('leaves no row in any table and signs out every device', async () => {
    const t = await full();
    const phone = await t.signIn('owner@example.com');
    await t.send('POST', '/api/auth/link', { email: 'owner@example.com' }); // A link not yet used.
    const before = await rowCounts(t);
    for (const name of TABLES) expect([name, before[name]! > 0]).toEqual([name, true]);

    const res = await t.call('POST', '/api/account/delete', { confirm: true });
    expect(res.status).toBe(204);
    expect(res.headers.get('set-cookie')).toMatch(/^regulars_session=;.*Max-Age=0/);
    expect(await rowCounts(t)).toEqual(Object.fromEntries(TABLES.map((name) => [name, 0])));
    for (const cookie of [await t.cookie(), phone]) expect((await t.send('GET', '/api/account/data', undefined, { cookie })).status).toBe(401);
  });

  it('leaves another account as it was', async () => {
    const t = await full();
    const other = await neighbour(t);
    const theirs = async () => [(await other.call('GET', '/api/account/data')).body, (await other.call('GET', `${other.theirs.base}/stops`)).body];
    const before = await theirs();
    expect((await t.call('POST', '/api/account/delete', { confirm: true })).status).toBe(204);
    expect(await theirs()).toEqual(before);
    expect(await rowCounts(t)).toMatchObject({ owners: 1, vendors: 1, trucks: 1, locations: 1, stops: 1, sessions: 1, visits: 0, scenarios: 0, results: 0, jobs: 0, run_log: 0 });
  });

  it('lets the same address start again, empty', async () => {
    const t = await full();
    await t.call('POST', '/api/account/delete', { confirm: true });
    const cookie = await t.signIn('owner@example.com');
    expect((await t.send('GET', '/api/account/data', undefined, { cookie })).body).toMatchObject({ businesses: [], stops: 0 });
    expect((await t.send('POST', '/api/account/delete', { confirm: true }, { cookie })).status).toBe(204);
  });
});

/** Fitting takes a while, and both summary cases ask the engine the same things. */
const real = localEngine();
const answers = new Map<string, Promise<any>>();
const cached: Engine = (request) => {
  const key = JSON.stringify(request);
  if (!answers.has(key)) answers.set(key, real(request));
  return answers.get(key)!;
};

describe('privacy settings', () => {
  const calm = { temperature: 5 };
  const hours = Array.from({ length: 24 }, () => ({ temp_c: calm.temperature, precip_mm: 0, wind_kph: 3, code: 0 }));

  it('starts with both on, and changes only what is sent', async () => {
    const t = await setup();
    expect((await t.call('GET', '/api/account/privacy')).body).toEqual({ weather_lookup: true, ai_summaries: true, ai_summaries_configured: false });
    expect((await t.call('PATCH', '/api/account/privacy', { weather_lookup: false })).body).toEqual({ weather_lookup: false, ai_summaries: true, ai_summaries_configured: false });
    expect((await t.call('PATCH', '/api/account/privacy', {})).body.weather_lookup).toBe(false);
    expect((await t.call('PATCH', '/api/account/privacy', { ai_summaries: false })).body).toMatchObject({ weather_lookup: false, ai_summaries: false });
    expect((await t.call('PATCH', '/api/account/privacy', { sell_my_data: true })).status).toBe(400);
    expect((await t.call('PATCH', '/api/account/privacy', { weather_lookup: 'no' })).status).toBe(400);
  });

  it('says when a language model is set up', async () => {
    const t = await setup({ llm: async () => '' });
    expect((await t.call('GET', '/api/account/privacy')).body.ai_summaries_configured).toBe(true);
  });

  it('sends nothing to the weather service when it is off', async () => {
    const fetchDay = vi.fn(async () => hours);
    const t = await setup({ weather: { fetchDay } });
    const { base, stop, location } = await seedVendor(t.call);
    await t.call('PATCH', '/api/account/privacy', { weather_lookup: false });

    const logged = await t.call('POST', `${base}/stops`, stop());
    expect([logged.status, logged.body.weather.source]).toEqual([201, null]);
    await t.call('PATCH', `${base}/stops/${logged.body.id}`, { date: '2026-12-20' });
    let filling: Promise<unknown> | undefined;
    t.deps.background = (work) => { filling = work; };
    await t.call('POST', `${base}/imports/commit`, { content: card, places: { 'Library lot': location.id } });
    await filling;
    expect(fetchDay).not.toHaveBeenCalled();

    await t.call('PATCH', '/api/account/privacy', { weather_lookup: true });
    expect((await t.call('POST', `${base}/stops`, stop({ date: '2026-12-18' }))).body.weather.source).toBe('auto');
    expect(fetchDay).toHaveBeenCalledTimes(1);
  });

  it('stops filling an import’s weather once the account is deleted', async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    const fetchDay = vi.fn(async () => { await held; return hours; });
    let filling: Promise<unknown> | undefined;
    const t = await setup({ weather: { fetchDay }, background: (work) => { filling = work; } });
    const { base, location } = await seedVendor(t.call);
    const days = Array.from({ length: 12 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')},Library lot,$10.00`);
    await t.call('POST', `${base}/imports/commit`, { content: ['Date,Location,Gross Sales', ...days].join('\n'), places: { 'Library lot': location.id } });
    await t.call('POST', '/api/account/delete', { confirm: true });
    release();
    await filling;
    // The few lookups already on their way finish, and nothing of them is kept. No more are started.
    expect(fetchDay.mock.calls.length).toBeLessThanOrEqual(4);
    expect(await rowCounts(t)).toMatchObject({ weather_cache: 0 });
  });

  it.each([[true, 'llm'], [false, 'template']] as const)('with model summaries %s, a result’s summary comes from the %s', async (on, source) => {
    const llm = vi.fn(async () => 'The model has a range for this change.');
    const t = await setup({ engine: cached, llm, draws: 100 });
    await loadFixtures(t.app, { cookie: await t.cookie() });
    const brewery = readFixture('brewery-event');
    const base = `/api/vendors/${brewery.vendor.id}`;
    await t.call('PATCH', '/api/account/privacy', { ai_summaries: on });
    const id = randomUUID();
    await t.call('POST', `${base}/scenarios`, { id, name: 'Prices up', changes: [{ type: 'change_prices', percent: 10 }] });
    await t.call('POST', `${base}/scenarios/${id}/run`, { id: randomUUID() });
    while (await runNextJob(t.deps));
    expect((await t.call('GET', `${base}/scenarios/${id}/result`)).body.narrative.source).toBe(source);
    expect(llm).toHaveBeenCalledTimes(on ? 1 : 0);
  }, 120_000);
});
