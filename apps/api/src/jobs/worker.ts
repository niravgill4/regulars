// Runs queued jobs one at a time. A job is claimed with a conditional update and kept alive with
// a heartbeat, so one left behind by a stopped process is picked up again. Results take the job's
// id, so running a job twice can't make two of them.
import { and, asc, eq, lt, or } from 'drizzle-orm';
import { FORECAST_WEEKS, type ScenarioChange } from '@regulars/contracts';
import { jobs, locations, results, scenarios, vendors } from '../db/schema.ts';
import { engineHistory } from '../engine/history.ts';
import { EngineError } from '../engine/run.ts';
import { todayIn } from '../lib/time.ts';
import type { JobRow } from '../lib/what-if.ts';
import { writeNarrative } from '../narrative/write.ts';
import type { AppDeps } from '../routes/context.ts';
import { ensureCalibration } from './calibrate.ts';

const LEASE_MS = 60_000;
const BEAT_MS = 10_000;
export const MAX_ATTEMPTS = 3;

export type JobInput = { changes: ScenarioChange[]; summary: string[] };

function claim({ db, now }: AppDeps): JobRow | undefined {
  const cutoff = new Date(now().getTime() - LEASE_MS).toISOString();
  const abandoned = and(eq(jobs.status, 'running'), lt(jobs.heartbeat_at, cutoff));
  return db.transaction((tx) => {
    for (const job of tx.select().from(jobs).where(abandoned).all()) {
      if (job.attempts < MAX_ATTEMPTS) continue;
      tx.update(jobs).set({
        status: 'failed', error_code: 'interrupted', finished_at: now().toISOString(),
        error_message: 'The simulation was interrupted several times. Please run it again.',
      }).where(eq(jobs.id, job.id)).run();
      if (job.scenario_id) tx.update(scenarios).set({ status: 'failed' }).where(eq(scenarios.id, job.scenario_id)).run();
    }
    const next = tx.select().from(jobs).where(or(eq(jobs.status, 'queued'), abandoned))
      .orderBy(asc(jobs.created_at), asc(jobs.id)).get();
    if (!next) return undefined;
    const taken = tx.update(jobs).set({ status: 'running', attempts: next.attempts + 1, heartbeat_at: now().toISOString() })
      .where(and(eq(jobs.id, next.id), eq(jobs.attempts, next.attempts))).returning().get();
    if (taken?.scenario_id) tx.update(scenarios).set({ status: 'running' }).where(eq(scenarios.id, taken.scenario_id)).run();
    return taken;
  }, { behavior: 'immediate' });
}

/** Still this process's job: not deleted with its vendor, and not taken over after a long stall. */
const mine = (job: JobRow) => and(eq(jobs.id, job.id), eq(jobs.attempts, job.attempts), eq(jobs.status, 'running'));

function step({ db, now }: AppDeps, job: JobRow, name: JobRow['step']) {
  db.update(jobs).set({ step: name, heartbeat_at: now().toISOString() }).where(mine(job)).run();
}

function finish({ db, now }: AppDeps, job: JobRow) {
  db.update(jobs).set({ status: 'done', step: null, finished_at: now().toISOString() }).where(mine(job)).run();
}

async function work(deps: AppDeps, job: JobRow) {
  const { db, now } = deps;
  const vendor = db.select().from(vendors).where(eq(vendors.id, job.vendor_id)).get();
  if (!vendor) return;
  const today = todayIn(vendor.timezone, now());
  const history = engineHistory(db, vendor.id, today);
  const scenario = () => db.select().from(scenarios).where(eq(scenarios.id, job.scenario_id ?? '')).get();
  const deleted = () => db.update(jobs).set({
    status: 'failed', step: null, finished_at: now().toISOString(),
    error_code: 'interrupted', error_message: 'The scenario was deleted.',
  }).where(mine(job)).run();
  if (job.kind === 'scenario' && !scenario()) return void deleted();

  step(deps, job, 'learning');
  const calibration = await ensureCalibration(deps, vendor.id, history, today);
  if (job.kind === 'calibration') return finish(deps, job);
  const { changes, summary } = job.input as JobInput;
  step(deps, job, 'simulating');
  const out = await deps.engine({
    command: 'scenario', history, calibration: calibration.engine_output, changes,
    weeks: FORECAST_WEEKS, as_of: today,
  });

  step(deps, job, 'writing');
  const names = new Map(db.select({ id: locations.id, name: locations.name }).from(locations)
    .where(eq(locations.vendor_id, vendor.id)).all().map((l) => [l.id, l.name]));
  const byLocation = Object.entries(out.by_location as Record<string, any>).map(([id, row]) => ({
    location_id: id, name: names.get(id) ?? 'A location', ...row,
  }));
  const narrative = await writeNarrative(deps.llm, {
    currency: vendor.currency, summary, delta: out.delta, baseline: out.baseline, scenario: out.scenario,
    by_location: byLocation.map((l) => ({
      name: l.name, revenue_cents: l.delta.revenue_cents, orders: l.delta.orders, effect: l.effect,
    })),
    confidence: out.confidence, calibration: out.calibration,
  }, [...names.values()]);

  // The last stops the weekly pattern was read from: eight weeks ending at the latest one.
  const last = history.stops.at(-1)!.date;
  const eightWeeksBack = new Date(Date.parse(`${last}T00:00Z`) - 55 * 86_400_000).toISOString().slice(0, 10);
  const first = history.stops[0]!.date;

  db.transaction((tx) => {
    if (!tx.select({ id: jobs.id }).from(jobs).where(mine(job)).get()) return;
    if (!scenario()) return void deleted(); // Same connection, so this is inside the transaction.
    tx.insert(results).values({
      id: job.id, scenario_id: job.scenario_id!, calibration_snapshot_id: calibration.id,
      seed: out.seed, draws: out.draws,
      input_snapshot: {
        changes, weeks: FORECAST_WEEKS, as_of: today, seed: out.seed,
        calibration_id: calibration.id, history_hash: calibration.history_hash,
      },
      baseline_forecast: out.baseline, scenario_forecast: out.scenario, delta: out.delta,
      by_segment: {}, // No customer groups: daily totals can't tell them apart.
      by_location: byLocation, assumptions: out.assumptions,
      narrative: narrative.text, narrative_source: narrative.source,
      details: {
        summary, weeks: FORECAST_WEEKS, confidence: out.confidence, data_state: out.data_state,
        limitations: out.limitations, regulars: out.regulars, assumption_values: out.assumption_values,
      },
      created_at: now().toISOString(),
    }).onConflictDoNothing().run();
    tx.update(scenarios).set({
      status: 'done', result_id: job.id, base_period_from: eightWeeksBack > first ? eightWeeksBack : first,
      base_period_to: last,
    }).where(eq(scenarios.id, job.scenario_id!)).run();
    tx.update(jobs).set({ status: 'done', step: null, finished_at: now().toISOString() }).where(mine(job)).run();
  });
}

function failure(error: unknown): Pick<JobRow, 'error_code' | 'error_message'> {
  if (error instanceof EngineError) {
    if (error.code === 'not_enough_data') {
      const { stops = 0, weeks = 0 } = error.detail.missing ?? {};
      return {
        error_code: 'not_enough_data',
        error_message: `Still learning your regulars. ${stops} more stops and ${weeks} more weeks are needed.`,
      };
    }
    if (error.code === 'invalid_change') return { error_code: 'invalid_change', error_message: error.message };
  }
  return { error_code: 'engine_failed', error_message: 'The simulation could not finish. Please run it again.' };
}

/** Runs the oldest waiting job. False when there is none. */
export async function runNextJob(deps: AppDeps): Promise<boolean> {
  const job = claim(deps);
  if (!job) return false;
  const beat = setInterval(() => {
    deps.db.update(jobs).set({ heartbeat_at: deps.now().toISOString() }).where(mine(job)).run();
  }, BEAT_MS);
  try {
    await work(deps, job);
  } catch (error) {
    // Only the kind of error: messages can hold the owner's place names.
    console.error('Job failed:', job.kind, (error as Error).name, (error as { code?: string }).code ?? '');
    deps.db.transaction((tx) => {
      const changed = tx.update(jobs).set({ status: 'failed', step: null, finished_at: deps.now().toISOString(), ...failure(error) })
        .where(mine(job)).run().changes;
      if (changed && job.scenario_id) tx.update(scenarios).set({ status: 'failed' }).where(eq(scenarios.id, job.scenario_id)).run();
    });
  } finally {
    clearInterval(beat);
  }
  return true;
}

/** The local worker loop. Returns a function that stops it. */
export function startWorker(deps: AppDeps, intervalMs = 1000) {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  const tick = async () => {
    try {
      while (!stopped && (await runNextJob(deps)));
    } catch (error) {
      console.error('Worker error:', (error as Error).name, (error as { code?: string }).code ?? '');
    }
    if (!stopped) timer = setTimeout(tick, intervalMs);
  };
  void tick();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
