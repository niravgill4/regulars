// What-if scenarios: saved drafts, their runs and their results.
import { and, count, desc, eq, gt, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import {
  DAILY_RUN_LIMIT, runRequest, scenarioCreate, scenarioDuplicate, scenarioPatch, scenarioPreview,
  type Result, type Scenario, type ScenarioChange, type ScenarioPreview, type ScheduleSlot,
} from '@regulars/contracts';
import type { Db, Tx } from '../db/client.ts';
import { calibrationRecords, jobs, locations, results, runLog, scenarios, stops } from '../db/schema.ts';
import { engineHistory } from '../engine/history.ts';
import { HttpError, notFound, parse } from '../lib/errors.ts';
import { hashCreate, idConflict, replayed } from '../lib/records.ts';
import { todayIn } from '../lib/time.ts';
import { describeChange, DISCLAIMER, limitations, toCalibration, toRun, type JobRow } from '../lib/what-if.ts';
import { wake, type JobInput } from '../jobs/worker.ts';
import { askEngine } from './engine-call.ts';
import { body, requireVendor, type AppDeps } from './context.ts';

type Row = typeof scenarios.$inferSelect;
type Vendor = Awaited<ReturnType<typeof requireVendor>>;

export function scenarioRoutes(deps: AppDeps) {
  const { db, now } = deps;

  /** With lock, the row is held until the transaction ends, so changes and runs take turns. */
  async function find(on: Db | Tx, vendorId: string, id: string, lock = false) {
    const query = on.select().from(scenarios).where(and(eq(scenarios.id, id), eq(scenarios.vendor_id, vendorId)));
    const [row] = await (lock ? query.for('update') : query);
    if (!row) throw notFound('scenario');
    return row;
  }

  async function latestJob(on: Db | Tx, scenarioId: string) {
    const [job] = await on.select().from(jobs).where(eq(jobs.scenario_id, scenarioId)).orderBy(desc(jobs.seq)).limit(1);
    return job;
  }
  async function activeJob(on: Db | Tx, scenarioId: string) {
    const job = await latestJob(on, scenarioId);
    return job && (job.status === 'queued' || job.status === 'running') ? job : undefined;
  }

  async function toScenario(row: Row): Promise<Scenario> {
    const job = await latestJob(db, row.id);
    const [result] = row.result_id ? await db.select().from(results).where(eq(results.id, row.result_id)) : [];
    const delta = result?.delta as Result['delta'] | undefined;
    return {
      id: row.id, vendor_id: row.vendor_id, name: row.name, changes: row.changes as ScenarioChange[],
      summary: (row.summary as string[] | null) ?? [], status: row.status, run: job ? toRun(job) : null,
      result_id: row.result_id,
      headline: delta ? {
        revenue_cents: delta.revenue_cents, regular_visits: delta.regular_visits,
        confidence: (result!.details as { confidence: Result['confidence'] }).confidence.level,
      } : null,
      created_at: row.created_at, updated_at: row.updated_at,
    };
  }

  /** Checks changes against the current weekly pattern and words them. 400 when one does not fit. */
  async function check(vendor: Vendor, changes: ScenarioChange[]) {
    const today = todayIn(vendor.timezone, now());
    const history = await engineHistory(db, vendor.id, today);
    const plan = await askEngine(deps, { command: 'plan', history, changes, as_of: today });
    const names = new Map(history.locations.map((l) => [l.id, l.name]));
    const slots = plan.after as ScheduleSlot[];
    const summary = changes.map((change) =>
      describeChange(change, (id) => names.get(id) ?? 'a location', plan.slots as ScheduleSlot[]));
    return { plan, slots, summary };
  }

  const blank = (vendor: Vendor) => {
    const today = todayIn(vendor.timezone, now());
    const from = new Date(Date.parse(`${today}T00:00Z`) - 55 * 86_400_000).toISOString().slice(0, 10);
    const stamp = now().toISOString();
    return {
      vendor_id: vendor.id, base_period_from: from, base_period_to: today, status: 'draft' as const,
      result_id: null, created_at: stamp, updated_at: stamp,
    };
  };

  const resent = async (vendorId: string, id: string, hash: string) =>
    replayed((await db.select().from(scenarios).where(eq(scenarios.id, id)))[0], hash, vendorId);

  /** Saves a new scenario once, however many copies of the request arrive together. */
  async function add(values: typeof scenarios.$inferInsert & { create_hash: string }) {
    const [row] = await db.insert(scenarios).values(values).onConflictDoNothing().returning();
    if (row) return { row, status: 201 as const };
    return { row: (await resent(values.vendor_id, values.id, values.create_hash))!, status: 200 as const };
  }

  return new Hono()
    .post('/preview', async (c) => {
      const vendor = await requireVendor(db, c);
      const { changes } = parse(scenarioPreview, await body(c));
      const { plan, slots, summary } = await check(vendor, changes);
      const out: ScenarioPreview = { summary, slots, confidence: plan.confidence, missing: plan.missing };
      return c.json(out);
    })
    .get('/', async (c) => {
      const vendor = await requireVendor(db, c);
      const items = await db.select().from(scenarios).where(eq(scenarios.vendor_id, vendor.id))
        .orderBy(desc(scenarios.created_at), desc(scenarios.seq));
      if (items.some((row) => row.status === 'queued' || row.status === 'running')) wake(deps);
      return c.json({ items: await Promise.all(items.map(toScenario)) });
    })
    .post('/', async (c) => {
      const vendor = await requireVendor(db, c);
      const input = parse(scenarioCreate, await body(c));
      const hash = hashCreate(input);
      const done = await resent(vendor.id, input.id, hash);
      if (done) return c.json(await toScenario(done), 200);
      const { summary } = await check(vendor, input.changes);
      const { row, status } = await add({ ...input, ...blank(vendor), summary, create_hash: hash });
      return c.json(await toScenario(row), status);
    })
    .get('/:id', async (c) => {
      const row = await find(db, (await requireVendor(db, c)).id, c.req.param('id'));
      if (row.status === 'queued' || row.status === 'running') wake(deps);
      return c.json(await toScenario(row));
    })
    .patch('/:id', async (c) => {
      const vendor = await requireVendor(db, c);
      const id = c.req.param('id');
      await find(db, vendor.id, id);
      const input = parse(scenarioPatch, await body(c));
      const checked = input.changes ? await check(vendor, input.changes) : undefined;
      const row = await db.transaction(async (tx) => {
        const existing = await find(tx, vendor.id, id, true);
        if (input.changes && (await activeJob(tx, existing.id))) {
          throw new HttpError(409, 'busy', 'This scenario is running. Change it when the run has finished.');
        }
        if (input.changes) await tx.delete(results).where(eq(results.scenario_id, existing.id));
        const [updated] = await tx.update(scenarios).set({
          ...input, updated_at: now().toISOString(),
          ...(checked ? { summary: checked.summary, status: 'draft' as const, result_id: null } : {}),
        }).where(eq(scenarios.id, existing.id)).returning();
        return updated!;
      });
      return c.json(await toScenario(row));
    })
    .delete('/:id', async (c) => {
      const vendor = await requireVendor(db, c);
      const id = c.req.param('id');
      await db.transaction(async (tx) => {
        // Jobs before the scenario, the order the worker takes them in, so the two can't deadlock.
        await tx.select({ id: jobs.id }).from(jobs)
          .where(and(eq(jobs.scenario_id, id), eq(jobs.vendor_id, vendor.id))).for('update');
        await tx.delete(scenarios).where(and(eq(scenarios.id, id), eq(scenarios.vendor_id, vendor.id)));
      });
      return c.body(null, 204);
    })
    .post('/:id/duplicate', async (c) => {
      const vendor = await requireVendor(db, c);
      const input = parse(scenarioDuplicate, await body(c));
      const from = c.req.param('id');
      const hash = hashCreate({ ...input, from });
      const done = await resent(vendor.id, input.id, hash);
      if (done) return c.json(await toScenario(done), 200);
      const source = await find(db, vendor.id, from);
      const { row, status } = await add({
        ...blank(vendor), id: input.id, name: input.name ?? `${source.name.slice(0, 113)} (copy)`,
        changes: source.changes, summary: source.summary, create_hash: hash,
      });
      return c.json(await toScenario(row), status);
    })
    .post('/:id/run', async (c) => {
      const vendor = await requireVendor(db, c);
      const id = c.req.param('id');
      const owner = c.get('owner').id;
      const input = parse(runRequest, await body(c));

      /** A resent request, or a run already going, gets that run back. */
      const already = async (on: Db | Tx) => {
        const [same] = await on.select().from(jobs).where(eq(jobs.id, input.id));
        if (same && (same.vendor_id !== vendor.id || same.scenario_id !== id)) throw idConflict();
        return same ?? (await activeJob(on, id));
      };
      const limit = async (on: Db | Tx) => {
        const since = new Date(now().getTime() - 86_400_000).toISOString();
        const [used] = await on.select({ n: count() }).from(runLog)
          .where(and(eq(runLog.owner_id, owner), gt(runLog.created_at, since)));
        if (used!.n >= DAILY_RUN_LIMIT) {
          throw new HttpError(429, 'daily_limit', `You can run ${DAILY_RUN_LIMIT} simulations a day. Try again tomorrow.`);
        }
      };
      const answer = (job: JobRow) => {
        const over = job.status === 'done' || job.status === 'failed';
        if (!over) wake(deps);
        return c.json(toRun(job), over ? 200 : 202);
      };

      const scenario = await find(db, vendor.id, id);
      const early = await already(db);
      if (early) return answer(early);
      await limit(db);
      const changes = scenario.changes as ScenarioChange[];
      const { plan, summary } = await check(vendor, changes);
      if (plan.learning) {
        throw new HttpError(409, 'not_enough_data',
          `Still learning your regulars. ${plan.missing.stops} more stops and ${plan.missing.weeks} more weeks are needed.`,
          { missing: plan.missing });
      }
      const job = await db.transaction(async (tx) => {
        // One run request per account at a time, so the daily limit counts every one.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`run:${owner}`}))`);
        const fresh = await find(tx, vendor.id, id, true);
        const raced = await already(tx);
        if (raced) return raced;
        if (JSON.stringify(fresh.changes) !== JSON.stringify(scenario.changes)) {
          throw new HttpError(409, 'busy', 'This scenario changed while it was starting. Run it again.');
        }
        await limit(tx);
        await tx.update(scenarios).set({ status: 'queued', summary }).where(eq(scenarios.id, id));
        await tx.insert(runLog).values({ job_id: input.id, owner_id: owner, created_at: now().toISOString() });
        const [added] = await tx.insert(jobs).values({
          id: input.id, vendor_id: vendor.id, kind: 'scenario', scenario_id: id, status: 'queued',
          input: { changes, summary } satisfies JobInput, created_at: now().toISOString(),
        }).returning();
        return added!;
      });
      return answer(job);
    })
    .get('/:id/result', async (c) => {
      const vendor = await requireVendor(db, c);
      const scenario = await find(db, vendor.id, c.req.param('id'));
      const [row] = scenario.result_id ? await db.select().from(results).where(eq(results.id, scenario.result_id)) : [];
      if (!row) throw notFound('result');
      const [record] = await db.select().from(calibrationRecords).where(eq(calibrationRecords.id, row.calibration_snapshot_id));
      const details = row.details as any;
      const input = row.input_snapshot as { changes: ScenarioChange[] };
      // Stale is about today, not about the day of the run.
      const today = todayIn(vendor.timezone, now());
      // A stop that ran and has something logged, as the engine counts it.
      const last = (await db.select({ date: stops.date, cancelled: stops.cancelled, sales: stops.gross_sales_cents, orders: stops.transactions_count })
        .from(stops).where(eq(stops.vendor_id, vendor.id)).orderBy(desc(stops.date)))
        .find((s) => s.date <= today && !s.cancelled && (s.sales !== null || s.orders !== null))?.date;
      const stale = last !== undefined && Date.parse(today) - Date.parse(last) >= 28 * 86_400_000;
      const names = new Map((await db.select({ id: locations.id, name: locations.name }).from(locations)
        .where(eq(locations.vendor_id, vendor.id))).map((l) => [l.id, l.name]));
      const out: Result = {
        id: row.id, scenario_id: row.scenario_id, created_at: row.created_at, weeks: details.weeks, draws: row.draws,
        changes: input.changes, summary: details.summary, confidence: details.confidence,
        data_state: details.data_state, stale,
        stale_message: stale ? `Your last data is from ${last}; results may be out of date.` : null,
        baseline: row.baseline_forecast as Result['baseline'], scenario: row.scenario_forecast as Result['scenario'],
        delta: row.delta as Result['delta'],
        better_share: details.better_share ?? null, weekly_distribution: details.weekly_distribution ?? null,
        by_location: (row.by_location as Result['by_location'])
          .map((l) => ({ ...l, name: names.get(l.location_id) ?? l.name })),
        regulars_estimate: details.regulars ? { estimated: details.regulars, is_guess: true } : null,
        calibration: { ...toCalibration(record!), ...(stale ? { status: 'stale' as const } : {}) },
        limitations: limitations(details.limitations), assumptions: row.assumptions as string[],
        narrative: { text: row.narrative!, source: row.narrative_source! },
        disclaimer: DISCLAIMER,
      };
      return c.json(out);
    });
}
