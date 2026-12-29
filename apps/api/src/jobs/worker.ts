// Runs queued jobs one at a time. A job is claimed with a conditional update and kept alive with
// a heartbeat, so one left behind by a stopped process is picked up again. Results take the job's
// id, so running a job twice can't make two of them.
import { and, asc, eq, gte, lt, notInArray, or, sql } from 'drizzle-orm';
import { FORECAST_WEEKS, type ScenarioChange } from '@regulars/contracts';
import type { Db, Tx } from '../db/client.ts';
import { jobs, locations, results, scenarios, vendors } from '../db/schema.ts';
import { engineHistory } from '../engine/history.ts';
import { EngineError } from '../engine/types.ts';
import { privacyOf } from '../lib/privacy.ts';
import { todayIn } from '../lib/time.ts';
import type { JobRow } from '../lib/what-if.ts';
import { writeNarrative } from '../narrative/write.ts';
import type { AppDeps } from '../routes/context.ts';
import { ensureCalibration } from './calibrate.ts';

const LEASE_MS = 60_000;
const BEAT_MS = 10_000;
export const MAX_ATTEMPTS = 3;

export type JobInput = { changes: ScenarioChange[]; summary: string[] };

async function claim({ db, now }: AppDeps): Promise<JobRow | undefined> {
  const cutoff = new Date(now().getTime() - LEASE_MS).toISOString();
  const abandoned = and(eq(jobs.status, 'running'), lt(jobs.heartbeat_at, cutoff));
  // Claims take turns. One business has one job running at a time: two would each make the same slow fit.
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('regulars:claim'))`);
    for (const job of await tx.select().from(jobs).where(abandoned).for('update', { skipLocked: true })) {
      if (job.attempts < MAX_ATTEMPTS) continue;
      await tx.update(jobs).set({
        status: 'failed', error_code: 'interrupted', finished_at: now().toISOString(),
        error_message: 'The simulation was interrupted several times. Please run it again.',
      }).where(eq(jobs.id, job.id));
      if (job.scenario_id) await tx.update(scenarios).set({ status: 'failed' }).where(eq(scenarios.id, job.scenario_id));
    }
    const busy = tx.select({ vendor_id: jobs.vendor_id }).from(jobs)
      .where(and(eq(jobs.status, 'running'), gte(jobs.heartbeat_at, cutoff)));
    const [next] = await tx.select().from(jobs)
      .where(and(or(eq(jobs.status, 'queued'), abandoned), notInArray(jobs.vendor_id, busy)))
      .orderBy(asc(jobs.created_at), asc(jobs.seq)).limit(1).for('update', { skipLocked: true });
    if (!next) return undefined;
    const [taken] = await tx.update(jobs).set({ status: 'running', attempts: next.attempts + 1, heartbeat_at: now().toISOString() })
      .where(eq(jobs.id, next.id)).returning();
    if (taken?.scenario_id) await tx.update(scenarios).set({ status: 'running' }).where(eq(scenarios.id, taken.scenario_id));
    return taken;
  });
}

/** Still this process's job: not deleted with its vendor, and not taken over after a long stall. */
const mine = (job: JobRow) => and(eq(jobs.id, job.id), eq(jobs.attempts, job.attempts), eq(jobs.status, 'running'));

async function step({ db, now }: AppDeps, job: JobRow, name: JobRow['step']) {
  await db.update(jobs).set({ step: name, heartbeat_at: now().toISOString() }).where(mine(job));
}

async function finish({ db, now }: AppDeps, job: JobRow) {
  await db.update(jobs).set({ status: 'done', step: null, finished_at: now().toISOString() }).where(mine(job));
}

async function work(deps: AppDeps, job: JobRow) {
  const { db, now } = deps;
  const [vendor] = await db.select().from(vendors).where(eq(vendors.id, job.vendor_id));
  if (!vendor) return;
  const today = todayIn(vendor.timezone, now());
  const history = await engineHistory(db, vendor.id, today);
  const scenario = async (on: Db | Tx, lock = false) => {
    const query = on.select().from(scenarios).where(eq(scenarios.id, job.scenario_id ?? ''));
    const [row] = await (lock ? query.for('update') : query);
    return row;
  };
  const deleted = async (on: Db | Tx) => {
    await on.update(jobs).set({
      status: 'failed', step: null, finished_at: now().toISOString(),
      error_code: 'interrupted', error_message: 'The scenario was deleted.',
    }).where(mine(job));
  };
  if (job.kind === 'scenario' && !(await scenario(db))) return deleted(db);

  await step(deps, job, 'learning');
  const calibration = await ensureCalibration(deps, vendor.id, history, today);
  if (job.kind === 'calibration') return finish(deps, job);
  const { changes, summary } = job.input as JobInput;
  await step(deps, job, 'simulating');
  const out = await deps.engine({
    command: 'scenario', history, calibration: calibration.engine_output, changes,
    weeks: FORECAST_WEEKS, as_of: today,
  });

  await step(deps, job, 'writing');
  const names = new Map((await db.select({ id: locations.id, name: locations.name }).from(locations)
    .where(eq(locations.vendor_id, vendor.id))).map((l) => [l.id, l.name]));
  const byLocation = Object.entries(out.by_location as Record<string, any>).map(([id, row]) => ({
    location_id: id, name: names.get(id) ?? 'A location', ...row,
  }));
  const { ai_summaries } = await privacyOf(db, vendor.owner_id);
  const narrative = await writeNarrative(ai_summaries ? deps.llm : null, {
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

  await db.transaction(async (tx) => {
    // The job first, then its scenario: the order deleting a scenario takes them in.
    const [held] = await tx.select({ id: jobs.id }).from(jobs).where(mine(job)).for('update');
    if (!held) return;
    if (!(await scenario(tx, true))) return deleted(tx);
    await tx.insert(results).values({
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
        better_share: out.better_share, weekly_distribution: out.weekly_distribution,
      },
      created_at: now().toISOString(),
    }).onConflictDoNothing();
    await tx.update(scenarios).set({
      status: 'done', result_id: job.id, base_period_from: eightWeeksBack > first ? eightWeeksBack : first,
      base_period_to: last,
    }).where(eq(scenarios.id, job.scenario_id!));
    await tx.update(jobs).set({ status: 'done', step: null, finished_at: now().toISOString() }).where(mine(job));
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
  const job = await claim(deps);
  if (!job) return false;
  const beat = setInterval(() => {
    deps.db.update(jobs).set({ heartbeat_at: deps.now().toISOString() }).where(mine(job))
      .then(() => {}, () => {}); // A missed beat is made up by the next one.
  }, BEAT_MS);
  try {
    await work(deps, job);
  } catch (error) {
    // Only the kind of error: messages can hold the owner's place names.
    console.error('Job failed:', job.kind, (error as Error).name, (error as { code?: string }).code ?? '');
    await deps.db.transaction(async (tx) => {
      const changed = await tx.update(jobs).set({ status: 'failed', step: null, finished_at: deps.now().toISOString(), ...failure(error) })
        .where(mine(job)).returning({ id: jobs.id });
      if (changed.length && job.scenario_id) {
        await tx.update(scenarios).set({ status: 'failed' }).where(eq(scenarios.id, job.scenario_id));
      }
    });
  } finally {
    clearInterval(beat);
  }
  return true;
}

async function drain(deps: AppDeps) {
  try {
    while (await runNextJob(deps));
  } catch (error) {
    console.error('Worker error:', (error as Error).name, (error as { code?: string }).code ?? '');
  }
}

/**
 * For a host that pauses between requests: runs what is waiting after the answer has gone.
 * Called when a run is asked for and again when it is asked about, which picks up one that was cut off.
 */
export function wake(deps: AppDeps) {
  deps.background?.(drain(deps));
}

/** The local worker loop. Returns a function that stops it. */
export function startWorker(deps: AppDeps, intervalMs = 1000) {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  const tick = async () => {
    while (!stopped) {
      try {
        if (!(await runNextJob(deps))) break;
      } catch (error) {
        console.error('Worker error:', (error as Error).name, (error as { code?: string }).code ?? '');
        break;
      }
    }
    if (!stopped) timer = setTimeout(tick, intervalMs);
  };
  void tick();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}
