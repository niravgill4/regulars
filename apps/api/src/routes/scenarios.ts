// What-if scenarios: saved drafts, their runs and their results.
import { and, count, desc, eq, gt, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import {
  DAILY_RUN_LIMIT, runRequest, scenarioCreate, scenarioDuplicate, scenarioPatch, scenarioPreview,
  type Result, type Scenario, type ScenarioChange, type ScenarioPreview, type ScheduleSlot,
} from '@regulars/contracts';
import { calibrationRecords, jobs, locations, results, runLog, scenarios, stops } from '../db/schema.ts';
import { engineHistory } from '../engine/history.ts';
import { HttpError, notFound, parse } from '../lib/errors.ts';
import { hashCreate, idConflict, replayed } from '../lib/records.ts';
import { todayIn } from '../lib/time.ts';
import { describeChange, DISCLAIMER, limitations, toCalibration, toRun } from '../lib/what-if.ts';
import type { JobInput } from '../jobs/worker.ts';
import { askEngine } from './engine-call.ts';
import { body, requireVendor, type AppDeps } from './context.ts';

type Row = typeof scenarios.$inferSelect;
type Vendor = ReturnType<typeof requireVendor>;

export function scenarioRoutes(deps: AppDeps) {
  const { db, now } = deps;

  const find = (vendorId: string, id: string) => {
    const row = db.select().from(scenarios).where(and(eq(scenarios.id, id), eq(scenarios.vendor_id, vendorId))).get();
    if (!row) throw notFound('scenario');
    return row;
  };

  const latestJob = (scenarioId: string) =>
    db.select().from(jobs).where(eq(jobs.scenario_id, scenarioId)).orderBy(desc(sql`rowid`)).get();
  const activeJob = (scenarioId: string) => {
    const job = latestJob(scenarioId);
    return job && (job.status === 'queued' || job.status === 'running') ? job : undefined;
  };

  function toScenario(row: Row): Scenario {
    const job = latestJob(row.id);
    const result = row.result_id ? db.select().from(results).where(eq(results.id, row.result_id)).get() : undefined;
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
    const history = engineHistory(db, vendor.id, today);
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

  const resent = (vendorId: string, id: string, hash: string) =>
    replayed(db.select().from(scenarios).where(eq(scenarios.id, id)).get(), hash, vendorId);

  return new Hono()
    .post('/preview', async (c) => {
      const vendor = requireVendor(db, c);
      const { changes } = parse(scenarioPreview, await body(c));
      const { plan, slots, summary } = await check(vendor, changes);
      const out: ScenarioPreview = { summary, slots, confidence: plan.confidence, missing: plan.missing };
      return c.json(out);
    })
    .get('/', (c) => {
      const vendor = requireVendor(db, c);
      const items = db.select().from(scenarios).where(eq(scenarios.vendor_id, vendor.id))
        .orderBy(desc(scenarios.created_at), desc(sql`rowid`)).all();
      return c.json({ items: items.map(toScenario) });
    })
    .post('/', async (c) => {
      const vendor = requireVendor(db, c);
      const input = parse(scenarioCreate, await body(c));
      const hash = hashCreate(input);
      const done = resent(vendor.id, input.id, hash);
      if (done) return c.json(toScenario(done), 200);
      const { summary } = await check(vendor, input.changes);
      const raced = resent(vendor.id, input.id, hash); // Nothing below this line awaits.
      if (raced) return c.json(toScenario(raced), 200);
      const row = db.insert(scenarios).values({ ...input, ...blank(vendor), summary, create_hash: hash }).returning().get();
      return c.json(toScenario(row), 201);
    })
    .get('/:id', (c) => c.json(toScenario(find(requireVendor(db, c).id, c.req.param('id')))))
    .patch('/:id', async (c) => {
      const vendor = requireVendor(db, c);
      const id = c.req.param('id');
      find(vendor.id, id);
      const input = parse(scenarioPatch, await body(c));
      const checked = input.changes ? await check(vendor, input.changes) : undefined;
      // Nothing below this line awaits.
      const existing = find(vendor.id, id);
      if (input.changes && activeJob(existing.id)) {
        throw new HttpError(409, 'busy', 'This scenario is running. Change it when the run has finished.');
      }
      const row = db.transaction((tx) => {
        if (input.changes) tx.delete(results).where(eq(results.scenario_id, existing.id)).run();
        return tx.update(scenarios).set({
          ...input, updated_at: now().toISOString(),
          ...(checked ? { summary: checked.summary, status: 'draft' as const, result_id: null } : {}),
        }).where(eq(scenarios.id, existing.id)).returning().get();
      });
      return c.json(toScenario(row));
    })
    .delete('/:id', (c) => {
      const vendor = requireVendor(db, c);
      db.delete(scenarios).where(and(eq(scenarios.id, c.req.param('id')), eq(scenarios.vendor_id, vendor.id))).run();
      return c.body(null, 204);
    })
    .post('/:id/duplicate', async (c) => {
      const vendor = requireVendor(db, c);
      const input = parse(scenarioDuplicate, await body(c));
      const from = c.req.param('id');
      const hash = hashCreate({ ...input, from });
      const done = resent(vendor.id, input.id, hash);
      if (done) return c.json(toScenario(done), 200);
      const source = find(vendor.id, from);
      const row = db.insert(scenarios).values({
        ...blank(vendor), id: input.id, name: input.name ?? `${source.name.slice(0, 113)} (copy)`,
        changes: source.changes, summary: source.summary, create_hash: hash,
      }).returning().get();
      return c.json(toScenario(row), 201);
    })
    .post('/:id/run', async (c) => {
      const vendor = requireVendor(db, c);
      const id = c.req.param('id');
      const input = parse(runRequest, await body(c));

      /** A resent request, or a run already going, gets that run back. */
      const already = () => {
        const same = db.select().from(jobs).where(eq(jobs.id, input.id)).get();
        if (same && (same.vendor_id !== vendor.id || same.scenario_id !== id)) throw idConflict();
        const job = same ?? activeJob(id);
        return job && c.json(toRun(job), job.status === 'done' || job.status === 'failed' ? 200 : 202);
      };
      const limit = () => {
        const since = new Date(now().getTime() - 86_400_000).toISOString();
        const used = db.select({ n: count() }).from(runLog)
          .where(and(eq(runLog.owner_id, c.get('owner').id), gt(runLog.created_at, since))).get()!.n;
        if (used >= DAILY_RUN_LIMIT) {
          throw new HttpError(429, 'daily_limit', `You can run ${DAILY_RUN_LIMIT} simulations a day. Try again tomorrow.`);
        }
      };

      const scenario = find(vendor.id, id);
      const early = already();
      if (early) return early;
      limit();
      const changes = scenario.changes as ScenarioChange[];
      const { plan, summary } = await check(vendor, changes);
      if (plan.learning) {
        throw new HttpError(409, 'not_enough_data',
          `Still learning your regulars. ${plan.missing.stops} more stops and ${plan.missing.weeks} more weeks are needed.`,
          { missing: plan.missing });
      }
      // Nothing below this line awaits.
      const fresh = find(vendor.id, id);
      const raced = already();
      if (raced) return raced;
      if (JSON.stringify(fresh.changes) !== JSON.stringify(scenario.changes)) {
        throw new HttpError(409, 'busy', 'This scenario changed while it was starting. Run it again.');
      }
      limit();
      const job = db.transaction((tx) => {
        tx.update(scenarios).set({ status: 'queued', summary }).where(eq(scenarios.id, id)).run();
        tx.insert(runLog).values({ job_id: input.id, owner_id: c.get('owner').id, created_at: now().toISOString() }).run();
        return tx.insert(jobs).values({
          id: input.id, vendor_id: vendor.id, kind: 'scenario', scenario_id: id, status: 'queued',
          input: { changes, summary } satisfies JobInput, created_at: now().toISOString(),
        }).returning().get();
      });
      return c.json(toRun(job), 202);
    })
    .get('/:id/result', (c) => {
      const vendor = requireVendor(db, c);
      const scenario = find(vendor.id, c.req.param('id'));
      const row = scenario.result_id ? db.select().from(results).where(eq(results.id, scenario.result_id)).get() : undefined;
      if (!row) throw notFound('result');
      const record = db.select().from(calibrationRecords).where(eq(calibrationRecords.id, row.calibration_snapshot_id)).get()!;
      const details = row.details as any;
      const input = row.input_snapshot as { changes: ScenarioChange[] };
      // Stale is about today, not about the day of the run.
      const today = todayIn(vendor.timezone, now());
      // A stop that ran and has something logged, as the engine counts it.
      const last = db.select({ date: stops.date, cancelled: stops.cancelled, sales: stops.gross_sales_cents, orders: stops.transactions_count })
        .from(stops).where(eq(stops.vendor_id, vendor.id)).orderBy(desc(stops.date)).all()
        .find((s) => s.date <= today && !s.cancelled && (s.sales !== null || s.orders !== null))?.date;
      const stale = last !== undefined && Date.parse(today) - Date.parse(last) >= 28 * 86_400_000;
      const names = new Map(db.select({ id: locations.id, name: locations.name }).from(locations)
        .where(eq(locations.vendor_id, vendor.id)).all().map((l) => [l.id, l.name]));
      const out: Result = {
        id: row.id, scenario_id: row.scenario_id, created_at: row.created_at, weeks: details.weeks, draws: row.draws,
        changes: input.changes, summary: details.summary, confidence: details.confidence,
        data_state: details.data_state, stale,
        stale_message: stale ? `Your last data is from ${last}; results may be out of date.` : null,
        baseline: row.baseline_forecast as Result['baseline'], scenario: row.scenario_forecast as Result['scenario'],
        delta: row.delta as Result['delta'],
        by_location: (row.by_location as Result['by_location'])
          .map((l) => ({ ...l, name: names.get(l.location_id) ?? l.name })),
        regulars_estimate: details.regulars ? { estimated: details.regulars, is_guess: true } : null,
        calibration: { ...toCalibration(record), ...(stale ? { status: 'stale' as const } : {}) },
        limitations: limitations(details.limitations), assumptions: row.assumptions as string[],
        narrative: { text: row.narrative!, source: row.narrative_source! },
        disclaimer: DISCLAIMER,
      };
      return c.json(out);
    });
}
