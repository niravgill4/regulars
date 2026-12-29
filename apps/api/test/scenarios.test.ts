// The what-if flow through the API, with the real forecast engine. Needs uv (see README).
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import type { AppDeps } from '../src/app.ts';
import { calibrationRecords, jobs, locations, results, runLog, scenarios, stops } from '../src/db/schema.ts';
import { engineHistory } from '../src/engine/history.ts';
import { EngineError, localEngine, type Engine } from '../src/engine/run.ts';
import { loadFixtures, readFixture } from '../src/fixtures.ts';
import { runNextJob } from '../src/jobs/worker.ts';
import { describeChange } from '../src/lib/what-if.ts';
import { unknownNumbers } from '../src/narrative/check.ts';
import { NOW, seedVendor, setup } from './helpers.ts';

// Starting the engine takes a second or two, and fitting longer.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const brewery = readFixture('brewery-event');
const base = `/api/vendors/${brewery.vendor.id}`;
const route = `/api/vendors/${readFixture('route-rotating').vendor.id}`;
const place = (name: string) => brewery.locations.find((l: { name: string }) => l.name === name).id as string;
const TALL_PINE = 'Tall Pine Brewing Taproom';

const real = localEngine();
/** Calibration is slow, so tests share answers for identical requests. */
const answers = new Map<string, Promise<any>>();
const cached: Engine = (request) => {
  const key = JSON.stringify(request);
  if (!answers.has(key)) answers.set(key, real(request));
  return answers.get(key)!;
};

async function world(engine: Engine = cached, over: Partial<AppDeps> = {}) {
  const t = await setup({ engine, draws: 100, ...over });
  await loadFixtures(t.app, { cookie: await t.cookie() });
  const drop = () => [{ type: 'drop_stop', location_id: place(TALL_PINE), weekday: 'Thu' }];
  const create = async (changes: unknown[] = drop(), name = 'No Thursdays at Tall Pine') => {
    const id = randomUUID();
    const res = await t.call('POST', `${base}/scenarios`, { id, name, changes });
    return { id, res, path: `${base}/scenarios/${id}` };
  };
  const run = async (path: string, id = randomUUID()) => ({ id, res: await t.call('POST', `${path}/run`, { id }) });
  const drain = async () => { while (await runNextJob(t.deps)); };
  return { ...t, drop, create, run, drain };
}

describe('a what-if from draft to result', () => {
  let w: Awaited<ReturnType<typeof world>>;
  let path: string;
  beforeAll(async () => {
    w = await world();
    path = (await w.create()).path;
  });

  it('previews the changes in plain words without saving', async () => {
    const res = await w.call('POST', `${base}/scenarios/preview`, { changes: w.drop() });
    expect(res.status).toBe(200);
    expect(res.body.summary).toEqual([`Drop the Thursday stop at ${TALL_PINE}`]);
    expect(res.body.confidence).toEqual({ level: 'normal', reasons: [] });
    expect(res.body.slots.some((s: any) => s.weekday === 'Thu' && s.location_id === place(TALL_PINE))).toBe(false);
  });

  it('saves a draft once however often the create is sent', async () => {
    const id = randomUUID();
    const body = { id, name: 'Prices up', changes: [{ type: 'change_prices', percent: 10 }] };
    const first = await w.call('POST', `${base}/scenarios`, body);
    expect([first.status, first.body.status, first.body.summary]).toEqual([201, 'draft', ['Raise prices by 10%']]);
    expect((await w.call('POST', `${base}/scenarios`, body)).status).toBe(200);
    expect((await w.call('POST', `${base}/scenarios`, { ...body, name: 'Other' })).status).toBe(409);
    await w.call('DELETE', `${base}/scenarios/${id}`);
  });

  it('queues a run without waiting, and a resend returns the same run', async () => {
    const id = randomUUID();
    const res = await w.call('POST', `${path}/run`, { id });
    expect([res.status, res.body.status, res.body.message]).toEqual([202, 'queued', 'Waiting to start']);
    expect((await w.call('POST', `${path}/run`, { id })).body.id).toBe(id);
    expect((await w.call('POST', `${path}/run`, { id: randomUUID() })).body.id).toBe(id);
    expect((await w.call('GET', path)).body.status).toBe('queued');
    expect((await w.call('GET', `${path}/result`)).status).toBe(404);
    const busy = await w.call('PATCH', path, { changes: w.drop() });
    expect([busy.status, busy.body.error.code]).toEqual([409, 'busy']);
    expect((await w.call('PATCH', path, { name: 'Renamed while queued' })).status).toBe(200);
  });

  it('finishes with ranges, the accuracy record, assumptions and a checked summary', async () => {
    await w.drain();
    const scenario = (await w.call('GET', path)).body;
    expect([scenario.status, scenario.run.status, scenario.run.message]).toEqual(['done', 'done', 'Done']);
    expect(scenario.headline.revenue_cents.p50).toBeLessThan(0);

    const { status, body: result } = await w.call('GET', `${path}/result`);
    expect(status).toBe(200);
    expect(result.weeks).toBe(12);
    for (const range of [result.delta.revenue_cents, result.delta.regular_visits, result.delta.retention['4'],
      result.baseline.weekly.revenue_cents, result.scenario.weekly.orders]) {
      expect(range.p10).toBeLessThanOrEqual(range.p50);
      expect(range.p50).toBeLessThanOrEqual(range.p90);
    }
    const tallPine = result.by_location.find((l: any) => l.name === TALL_PINE);
    expect(tallPine.effect).toBe('loses');
    expect(result.calibration.holdout_weeks).toBeGreaterThan(0);
    expect(result.calibration.coverage_p10_p90).not.toBeNull();
    expect(result.regulars_estimate.is_guess).toBe(true);
    expect(result).not.toHaveProperty('by_segment');
    expect(result.assumptions.length).toBeGreaterThan(3);
    expect(result.disclaimer).toContain('not financial, legal, or business advice');
    expect(result.narrative.source).toBe('template');
    expect(result.narrative.text).toContain(`Drop the Thursday stop at ${TALL_PINE}.`);
    expect(result.narrative.text).toContain('most likely');
  });

  it('gives the share of simulations that do better and the spread of a week, and null for older results', async () => {
    const { body: result } = await w.call('GET', `${path}/result`);
    expect(result.better_share).toBeGreaterThanOrEqual(0);
    expect(result.better_share).toBeLessThan(0.5); // The most likely difference is a loss.
    const { bin_cents, start_cents, baseline, scenario } = result.weekly_distribution;
    expect(bin_cents).toBeGreaterThan(0);
    expect(start_cents % bin_cents).toBe(0);
    expect(baseline.length).toBeGreaterThanOrEqual(24);
    expect(baseline.length).toBeLessThanOrEqual(40);
    expect(scenario).toHaveLength(baseline.length);
    for (const shares of [baseline, scenario]) expect(shares.reduce((a: number, b: number) => a + b, 0)).toBeCloseTo(1, 4);

    const [row] = await w.db.select().from(results);
    const { better_share: _, weekly_distribution: __, ...older } = row!.details as Record<string, unknown>;
    await w.db.update(results).set({ details: older });
    const read = (await w.call('GET', `${path}/result`)).body;
    expect([read.better_share, read.weekly_distribution]).toEqual([null, null]);
    await w.db.update(results).set({ details: row!.details });
  });

  it('stores what is needed to run it again', async () => {
    const [row] = await w.db.select().from(results);
    const [record] = await w.db.select().from(calibrationRecords).where(eq(calibrationRecords.id, row!.calibration_snapshot_id));
    expect(row!.input_snapshot).toMatchObject({ seed: 7, weeks: 12, calibration_id: record!.id, history_hash: record!.history_hash });
    expect((record!.history as any).stops.length).toBeGreaterThan(20);
  });

  it('gives the same figures on a second run and reuses the fit', async () => {
    const before = (await w.call('GET', `${path}/result`)).body;
    await w.run(path);
    await w.drain();
    const after = (await w.call('GET', `${path}/result`)).body;
    expect(after.id).not.toBe(before.id);
    expect(after.delta).toEqual(before.delta);
    expect(await w.db.select().from(calibrationRecords)).toHaveLength(1);
  });

  it('copies a scenario as a draft', async () => {
    const id = randomUUID();
    const res = await w.call('POST', `${path}/duplicate`, { id });
    expect([res.status, res.body.status, res.body.result_id]).toEqual([201, 'draft', null]);
    expect(res.body.name).toBe('Renamed while queued (copy)');
    expect((await w.call('POST', `${path}/duplicate`, { id })).status).toBe(200);
    const list = (await w.call('GET', `${base}/scenarios`)).body.items;
    expect(list.map((s: any) => s.id)).toContain(id);
  });

  it('drops the old result when the changes change', async () => {
    const res = await w.call('PATCH', path, { changes: [{ type: 'change_prices', percent: -5 }] });
    expect([res.body.status, res.body.result_id, res.body.summary]).toEqual(['draft', null, ['Lower prices by 5%']]);
    expect((await w.call('GET', `${path}/result`)).status).toBe(404);
  });

  it('keeps another owner out of every route', async () => {
    const cookie = await w.signIn('someone-else@example.com');
    const as = (method: string, url: string, body?: unknown) => w.send(method, url, body, { cookie });
    const change = { id: randomUUID(), name: 'x', changes: w.drop() };
    for (const res of await Promise.all([
      as('GET', `${base}/model`), as('POST', `${base}/model/refresh`, { id: randomUUID() }), as('GET', `${base}/schedule`),
      as('GET', `${base}/scenarios`), as('POST', `${base}/scenarios`, change), as('GET', path), as('PATCH', path, { name: 'x' }),
      as('POST', `${base}/scenarios/preview`, { changes: w.drop() }), as('POST', `${path}/run`, { id: randomUUID() }),
      as('GET', `${path}/result`), as('POST', `${path}/duplicate`, { id: randomUUID() }),
    ])) expect(res.status).toBe(404);
    expect((await as('DELETE', path)).status).toBe(404);
    expect((await w.call('GET', path)).status).toBe(200);
    expect((await w.send('GET', path)).status).toBe(401);
  });

  it('deletes a scenario with its results, and a vendor with everything', async () => {
    expect((await w.call('DELETE', path)).status).toBe(204);
    expect((await w.call('GET', path)).status).toBe(404);
    const other = await w.create();
    await w.run(other.path);
    await w.drain();
    expect((await w.call('DELETE', base)).status).toBe(204);
    for (const table of [scenarios, results, calibrationRecords, jobs]) expect(await w.db.select().from(table)).toEqual([]);
  });
});

describe('the model status', () => {
  it('calibrates on request and goes out of date when a stop is added', async () => {
    const w = await world();
    const before = (await w.call('GET', `${base}/model`)).body;
    expect([before.up_to_date, before.calibration, before.data_state]).toEqual([false, null, null]);
    expect(before.weekly_sales).toBeNull();
    const id = randomUUID();
    expect((await w.call('POST', `${base}/model/refresh`, { id })).status).toBe(202);
    expect((await w.call('GET', `${base}/model`)).body.run.status).toBe('queued');
    await w.drain();
    const after = (await w.call('GET', `${base}/model`)).body;
    expect([after.up_to_date, after.run, after.stale]).toEqual([true, null, false]);
    expect(['basic', 'ready']).toContain(after.data_state);
    expect(after.calibration.status).toBe(after.data_state);
    expect(after.regulars_estimate.is_guess).toBe(true);
    expect(after.simple_averages.stops).toBeGreaterThan(20);
    const { past, next } = after.weekly_sales;
    expect(past).toHaveLength(after.calibration.holdout_weeks);
    expect(past.filter((w: any) => w.p10 <= w.actual_cents && w.actual_cents <= w.p90))
      .toHaveLength(Math.round(after.calibration.coverage_p10_p90 * after.calibration.holdout_weeks));
    // 2026-12-29 is a Tuesday, so the coming weeks start the Monday after.
    expect(next.map((w: any) => w.week)).toEqual(Array.from({ length: 12 },
      (_, i) => new Date(Date.parse('2027-01-04T00:00Z') + i * 7 * 86_400_000).toISOString().slice(0, 10)));
    expect((await w.call('POST', `${base}/model/refresh`, { id: randomUUID() })).status).toBe(200);

    const stop = brewery.stops.at(-1)!;
    await w.call('POST', `${base}/stops`, { ...stop, id: randomUUID(), date: '2026-12-28', weather: undefined });
    const changed = (await w.call('GET', `${base}/model`)).body;
    expect(changed.up_to_date).toBe(false);
    expect(changed.calibration).not.toBeNull();
  });

  it('shows 12 weeks from today when the calibration is a few weeks old', async () => {
    const w = await world();
    await w.call('POST', `${base}/model/refresh`, { id: randomUUID() });
    await w.drain();
    w.clock.now = new Date('2027-01-19T12:00:00Z');
    const { next } = (await w.call('GET', `${base}/model`)).body.weekly_sales;
    expect([next.length, next[0].week]).toEqual([12, '2027-01-25']);
  });

  it('counts a calibration stored without weekly sales as out of date, and fits again', async () => {
    const w = await world();
    await w.call('POST', `${base}/model/refresh`, { id: randomUUID() });
    await w.drain();
    const [row] = await w.db.select().from(calibrationRecords);
    const { weekly_sales: _, ...older } = row!.engine_output as Record<string, unknown>;
    await w.db.update(calibrationRecords).set({ engine_output: older });
    const stale = (await w.call('GET', `${base}/model`)).body;
    expect([stale.up_to_date, stale.weekly_sales]).toEqual([false, null]);
    expect(stale.calibration).not.toBeNull();
    expect((await w.call('POST', `${base}/model/refresh`, { id: randomUUID() })).status).toBe(202);
    await w.drain();
    const fresh = (await w.call('GET', `${base}/model`)).body;
    expect(fresh.up_to_date).toBe(true);
    expect(fresh.weekly_sales.next).toHaveLength(12);
  });

  it('shows what is missing while learning, and refuses to forecast', async () => {
    const w = await world();
    const model = (await w.call('GET', `${route}/model`)).body;
    expect([model.data_state, model.calibration, model.regulars_estimate]).toEqual(['learning', null, null]);
    expect(model.weekly_sales).toBeNull();
    expect(model.missing).toEqual({ weeks: 2, stops: 6 });
    expect(model.simple_averages.revenue_per_stop_cents).toBeGreaterThan(0);

    const id = randomUUID();
    await w.call('POST', `${route}/scenarios`, { id, name: 'x', changes: [{ type: 'change_prices', percent: 5 }] });
    const res = await w.call('POST', `${route}/scenarios/${id}/run`, { id: randomUUID() });
    expect([res.status, res.body.error.code, res.body.error.missing]).toEqual([409, 'not_enough_data', { weeks: 2, stops: 6 }]);
    expect(await w.db.select().from(jobs)).toEqual([]);
  });
});

describe('changes that cannot be made', () => {
  it('say which change and why', async () => {
    const w = await world();
    const bad = await w.create([
      { type: 'change_prices', percent: 5 }, { type: 'drop_stop', location_id: place(TALL_PINE), weekday: 'Mon' },
    ]);
    expect(bad.res.status).toBe(400);
    expect(bad.res.body.error.fields['changes.1']).toContain('There is no Monday stop');
    const elsewhere = readFixture('office-lunch').locations[0].id;
    const foreign = await w.create([{ type: 'drop_stop', location_id: elsewhere, weekday: 'Thu' }]);
    expect(foreign.res.body.error.fields['changes.0']).toBe('Pick one of your locations.');
    expect((await w.create([{ type: 'change_menu' }])).res.status).toBe(400);
    expect((await w.create([])).res.status).toBe(400);
  });
});

describe('the job queue', () => {
  const failing = (error: Error): Engine => (request) => (request.command === 'scenario' ? Promise.reject(error) : cached(request));

  it('marks a failed run and lets it be run again, with one result', async () => {
    let broken = true;
    const w = await world((request) => (broken ? failing(new EngineError('failed', 'boom'))(request) : cached(request)));
    const { path } = await w.create();
    await w.run(path);
    await w.drain();
    const failed = (await w.call('GET', path)).body;
    expect([failed.status, failed.run.error.code]).toEqual(['failed', 'engine_failed']);
    expect(await w.db.select().from(results)).toEqual([]);
    broken = false;
    await w.run(path);
    await w.drain();
    expect((await w.call('GET', path)).body.status).toBe('done');
    expect(await w.db.select().from(results)).toHaveLength(1);
  });

  it('picks up a job whose worker stopped, and gives up after three tries', async () => {
    const w = await world();
    const { path } = await w.create();
    const { id } = await w.run(path);
    const abandon = (attempts: number) => w.db.update(jobs)
      .set({ status: 'running', attempts, heartbeat_at: new Date(NOW.getTime() - 5 * 60_000).toISOString() })
      .where(eq(jobs.id, id));
    await abandon(1);
    await w.drain();
    expect((await w.db.select().from(jobs).where(eq(jobs.id, id)))[0]).toMatchObject({ status: 'done', attempts: 2 });
    expect(await w.db.select().from(results)).toHaveLength(1);

    const next = await w.run(path);
    await w.db.update(jobs).set({ status: 'running', attempts: 3, heartbeat_at: new Date(NOW.getTime() - 5 * 60_000).toISOString() })
      .where(eq(jobs.id, next.id));
    await w.drain();
    expect((await w.call('GET', path)).body.run.error.code).toBe('interrupted');
  });

  it('runs one job at a time for a business, so the same fit is not made twice', async () => {
    const w = await world();
    const first = await w.run((await w.create()).path);
    const second = await w.run((await w.create([{ type: 'change_prices', percent: 10 }], 'Prices up')).path);
    await w.db.update(jobs).set({ status: 'running', attempts: 1, heartbeat_at: NOW.toISOString() }).where(eq(jobs.id, first.id));
    expect(await runNextJob(w.deps)).toBe(false);
    await w.db.update(jobs).set({ status: 'done' }).where(eq(jobs.id, first.id));
    expect(await runNextJob(w.deps)).toBe(true);
    expect((await w.db.select().from(jobs).where(eq(jobs.id, second.id)))[0]!.status).toBe('done');
  });

  // The app asks for a fit whenever the model is out of date, unless the last one failed.
  it('stops reporting a failed fit once there are new stops, so the app tries again', async () => {
    const w = await world((request) => (request.command === 'calibrate' ? Promise.reject(new EngineError('failed', 'boom')) : cached(request)));
    await w.call('POST', `${base}/model/refresh`, { id: randomUUID() });
    await w.drain();
    expect((await w.call('GET', `${base}/model`)).body.run).toMatchObject({ status: 'failed' });
    const stop = brewery.stops.at(-1)!;
    await w.call('POST', `${base}/stops`, { ...stop, id: randomUUID(), date: '2026-12-28', weather: undefined });
    expect((await w.call('GET', `${base}/model`)).body.run).toBeNull();
  });

  it('leaves a job that is still alive alone', async () => {
    const w = await world();
    const { path } = await w.create();
    const { id } = await w.run(path);
    await w.db.update(jobs).set({ status: 'running', attempts: 1, heartbeat_at: NOW.toISOString() }).where(eq(jobs.id, id));
    expect(await runNextJob(w.deps)).toBe(false);
  });

  it('writes nothing when the scenario is deleted during the run', async () => {
    let path = '';
    const w = await world(async (request) => {
      const out = await cached(request);
      if (request.command === 'scenario') await w.call('DELETE', path);
      return out;
    });
    path = (await w.create()).path;
    await w.run(path);
    await w.drain();
    expect(await w.db.select().from(results)).toEqual([]);
    expect(await w.db.select().from(scenarios)).toEqual([]);
  });

  it('stops at twenty runs a day, and deleting does not reset that', async () => {
    const w = await world();
    const { path } = await w.create();
    const owner = (await w.call('GET', '/api/auth/session')).body.owner.id;
    for (let i = 0; i < 20; i++) {
      await w.db.insert(runLog).values({ job_id: randomUUID(), owner_id: owner, created_at: NOW.toISOString() });
    }
    expect((await w.run(path)).res.status).toBe(429);
    await w.call('DELETE', path);
    expect((await w.run((await w.create()).path)).res.status).toBe(429);
    w.clock.now = new Date(NOW.getTime() + 25 * 3600_000);
    expect((await w.run((await w.create()).path)).res.status).toBe(202);
  });

  it('uses a model summary only when its numbers are in the result', async () => {
    const w = await world();
    const facts: string[] = [];
    w.deps.llm = async (_, user) => {
      facts.push(user);
      return 'You would take in $123456 more a week.';
    };
    const { path } = await w.create();
    await w.run(path);
    await w.drain();
    const narrative = (await w.call('GET', `${path}/result`)).body.narrative;
    expect(narrative.source).toBe('template');
    expect(unknownNumbers(narrative.text, [narrative.text], [TALL_PINE])).toEqual([]);
    // Only the worded figures go to the model: no stop rows, addresses or ids.
    expect(facts).toHaveLength(2);
    expect(facts[0]).not.toContain(brewery.stops[0]!.id);
    expect(facts[0]).not.toContain(brewery.stops[0]!.date);
  });
});

describe('changes made while something else is going on', () => {
  it('does not run old changes under a new description', async () => {
    let meanwhile: (() => Promise<unknown>) | undefined;
    const w = await world(async (request) => {
      const out = await cached(request);
      const act = meanwhile;
      meanwhile = undefined;
      await act?.();
      return out;
    });
    const { path } = await w.create();
    meanwhile = () => w.call('PATCH', path, { changes: [{ type: 'change_prices', percent: 10 }] });
    const res = (await w.run(path)).res;
    expect([res.status, res.body.error.code]).toEqual([409, 'busy']);
    expect((await w.call('GET', path)).body).toMatchObject({ status: 'draft', summary: ['Raise prices by 10%'], run: null });
  });

  it('closes the job when its scenario is deleted during the run', async () => {
    let path = '';
    const w = await world(async (request) => {
      const out = await cached(request);
      if (request.command === 'scenario') await w.call('DELETE', path);
      return out;
    });
    path = (await w.create()).path;
    await w.run(path);
    await w.drain();
    expect((await w.db.select().from(jobs)).map((j) => j.status)).toEqual(['failed']);
  });

  it('keeps the daily count when a vendor is deleted', async () => {
    const w = await world();
    const other = `/api/vendors/${readFixture('office-lunch').vendor.id}`;
    for (let i = 0; i < 20; i++) {
      const id = randomUUID();
      await w.call('POST', `${other}/scenarios`, { id, name: 'x', changes: [{ type: 'change_prices', percent: 5 }] });
      expect((await w.run(`${other}/scenarios/${id}`)).res.status).toBe(202);
    }
    await w.call('DELETE', other);
    expect((await w.run((await w.create()).path)).res.status).toBe(429);
  });
});

describe('a host that pauses between requests', () => {
  it('runs a queued job after the answer, and picks up one that was cut off when asked about it', async () => {
    const after: Promise<unknown>[] = [];
    const settled = () => Promise.all(after.splice(0));
    const w = await world(cached, { background: (work) => { after.push(work); } });
    const { path } = await w.create();
    const { id } = await w.run(path);
    await settled();
    expect((await w.call('GET', path)).body.status).toBe('done');

    const next = await w.run(path);
    await settled();
    // As if the function had been stopped half way: running, with no heartbeat for a while.
    await w.db.update(jobs).set({ status: 'running', heartbeat_at: new Date(NOW.getTime() - 5 * 60_000).toISOString() })
      .where(eq(jobs.id, next.id));
    await w.db.update(scenarios).set({ status: 'running' });
    await w.call('GET', path);
    await settled();
    expect((await w.call('GET', path)).body.run).toMatchObject({ id: next.id, status: 'done' });
    expect(next.id).not.toBe(id);
  });
});

describe('a result read later', () => {
  it('counts only stops that ran as recent data', async () => {
    const w = await world();
    const { path } = await w.create();
    await w.run(path);
    await w.drain();
    w.clock.now = new Date('2027-02-01T12:00:00Z');
    const stop = brewery.stops.at(-1)!;
    await w.call('POST', `${base}/stops`, {
      ...stop, id: randomUUID(), date: '2027-01-31', weather: undefined, cancelled: true, cancel_reason: 'weather',
      gross_sales_cents: null, transactions_count: null, sold_out_at: null,
    });
    const result = (await w.call('GET', `${path}/result`)).body;
    expect([result.stale, result.calibration.status]).toEqual([true, 'stale']);
  });
});

describe('the sentence for a move', () => {
  it('uses the hours of the truck that moves', () => {
    const slot = (truck_id: string, location_id: string, start_time: string) =>
      ({ truck_id, location_id, weekday: 'Mon' as const, start_time, end_time: '23:00', share: 1 });
    const before = [slot('t2', 'b', '07:00'), slot('t1', 'a', '11:30')];
    const text = describeChange({ type: 'move_stop', from_location: 'a', to_location: 'b', weekday: 'Mon', truck_id: 't1' },
      (id) => id.toUpperCase(), before);
    expect(text).toBe('Move Monday from A to B, 11:30 to 23:00');
  });
});

describe('what the engine is told', () => {
  it('is one moment of the records, even while a new place and its stop are being saved', async () => {
    const t = await setup();
    const { vendor, truck, location } = await seedVendor(t.call);
    const [place] = await t.db.select().from(locations).where(eq(locations.id, location.id));
    const save = () => t.db.transaction(async (tx) => {
      const id = randomUUID();
      await tx.insert(locations).values({ ...place!, id, name: 'New lot' });
      await tx.insert(stops).values({
        id: randomUUID(), vendor_id: vendor.id, truck_id: truck.id, location_id: id, date: '2026-12-21', utc_offset: '-06:00',
        create_hash: 'x', created_at: NOW.toISOString(), updated_at: NOW.toISOString(),
      });
    });
    // The save is started just before the second read, so it lands between the reads if it can.
    let reads = 0;
    let saving: Promise<unknown> | undefined;
    const watched = <T extends object>(on: T): T => new Proxy(on, {
      get(target, key) {
        if (key === 'select' && ++reads === 2) saving = save();
        if (key === 'transaction') {
          return (work: (tx: object) => unknown, config?: unknown) =>
            (target as any).transaction((tx: object) => work(watched(tx)), config);
        }
        const value = Reflect.get(target, key);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    const history = await engineHistory(watched(t.db), vendor.id, '2026-12-29');
    await saving;
    expect(saving).toBeDefined();
    const known = new Set(history.locations.map((l) => l.id));
    expect(history.stops.filter((s) => !known.has(s.location_id))).toEqual([]);
  });
});

describe('the engine runner', () => {
  it('stops an engine that takes too long, and whatever it started', async () => {
    const started = Date.now();
    const slow = localEngine({ command: 'sh', args: ['-c', 'sleep 30; echo {}'], timeoutMs: 500 });
    await expect(slow({ command: 'plan' })).rejects.toMatchObject({ code: 'failed' });
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it('reports an engine that cannot be started', async () => {
    await expect(localEngine({ command: 'no-such-command' })({ command: 'plan' })).rejects.toMatchObject({ code: 'unavailable' });
  });
});
