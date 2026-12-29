// What the model knows, and the weekly pattern it carries forward.
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { runRequest, type ModelStatus, type Run, type Schedule } from '@regulars/contracts';
import { jobs } from '../db/schema.ts';
import { engineHistory, historyHash } from '../engine/history.ts';
import { engineCards } from '../lib/cards.ts';
import { parse } from '../lib/errors.ts';
import { idConflict } from '../lib/records.ts';
import { todayIn } from '../lib/time.ts';
import { limitations, toCalibration, toRun } from '../lib/what-if.ts';
import { calibrationStatus } from '../jobs/calibrate.ts';
import { wake } from '../jobs/worker.ts';
import { askEngine } from './engine-call.ts';
import { body, requireVendor, type AppDeps } from './context.ts';

export function modelRoutes(deps: AppDeps) {
  const { db, now } = deps;

  /** withCards also measures regulars from any card visits kept. Nothing from that is stored. */
  async function status(vendor: Awaited<ReturnType<typeof requireVendor>>, { withCards = false } = {}) {
    const today = todayIn(vendor.timezone, now());
    const history = await engineHistory(db, vendor.id, today);
    const cards = withCards ? await engineCards(db, vendor.id, history.stops.at(-1)?.date ?? today) : undefined;
    const plan = await askEngine(deps, { command: 'plan', history, as_of: today, ...cards });
    return { history, plan, current: await calibrationStatus(deps, vendor.id, historyHash(history)) };
  }

  /** The stored figures, with the 12 coming weeks counted from today. */
  function weeklySales(stored: ModelStatus['weekly_sales'] | undefined, today: string): ModelStatus['weekly_sales'] {
    if (!stored) return null;
    const last = stored.past.at(-1)?.week ?? '';
    return { past: stored.past, next: stored.next.filter((w) => w.week >= today && w.week > last).slice(0, 12) };
  }

  return new Hono()
    .get('/model', async (c) => {
      const vendor = await requireVendor(db, c);
      const { history, plan, current } = await status(vendor, { withCards: true });
      const record = current ?? await calibrationStatus(deps, vendor.id);
      const output = record?.engine_output as any;
      const fitted = !plan.learning && output && output.data_state !== 'learning' ? output : null;
      const [job] = await db.select().from(jobs).where(and(eq(jobs.vendor_id, vendor.id), eq(jobs.kind, 'calibration')))
        .orderBy(desc(jobs.seq)).limit(1);
      if (job?.status === 'queued' || job?.status === 'running') wake(deps);
      // A failure says nothing about stops logged since, so it is dropped and the app asks for a new fit.
      const outdated = job?.status === 'failed' && (job.input as { history_hash?: string } | null)?.history_hash !== historyHash(history);
      const { by_location: _, ...averages } = plan.simple_averages;
      const out: ModelStatus = {
        data_state: plan.learning ? 'learning' : (fitted?.data_state ?? null),
        missing: plan.missing,
        stale: plan.stale,
        stale_message: plan.stale ? `Your last data is from ${plan.last_stop_date}; results may be out of date.` : null,
        up_to_date: plan.learning || current !== undefined,
        calibration: fitted ? { ...toCalibration(record!), status: plan.stale ? 'stale' : fitted.data_state } : null,
        regulars_estimate: fitted?.regulars ? { estimated: fitted.regulars.estimated, is_guess: true } : null,
        came_last_4_weeks: fitted?.regulars?.came_last_4_weeks ?? null,
        weekly_sales: weeklySales(fitted?.weekly_sales, todayIn(vendor.timezone, now())),
        card_regulars: plan.card_regulars ?? null,
        limitations: fitted ? limitations(fitted.limitations) : [],
        assumptions: fitted?.assumptions ?? [],
        simple_averages: averages,
        run: job && job.status !== 'done' && !outdated ? toRun(job) : null,
      };
      return c.json(out);
    })
    .post('/model/refresh', async (c) => {
      const vendor = await requireVendor(db, c);
      const { id } = parse(runRequest, await body(c));
      const { history, plan, current } = await status(vendor);
      const found = await db.transaction(async (tx) => {
        // Requests for one vendor take turns, so only one calibration is queued.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`model:${vendor.id}`}))`);
        const [same] = await tx.select().from(jobs).where(eq(jobs.id, id));
        if (same) {
          if (same.vendor_id !== vendor.id || same.kind !== 'calibration') throw idConflict();
          return same;
        }
        if (plan.learning || current) return undefined;
        const [active] = await tx.select().from(jobs).where(and(
          eq(jobs.vendor_id, vendor.id), eq(jobs.kind, 'calibration'), inArray(jobs.status, ['queued', 'running']),
        ));
        if (active) return active;
        const [added] = await tx.insert(jobs).values({
          id, vendor_id: vendor.id, kind: 'calibration', status: 'queued', created_at: now().toISOString(),
          input: { history_hash: historyHash(history) },
        }).returning();
        return added!;
      });
      if (!found) {
        const done: Run = {
          id, status: 'done', step: null, message: 'Done', error: null,
          created_at: now().toISOString(), finished_at: now().toISOString(),
        };
        return c.json(done, 200);
      }
      const over = found.status === 'done' || found.status === 'failed';
      if (!over) wake(deps);
      return c.json(toRun(found), over ? 200 : 202);
    })
    .get('/schedule', async (c) => {
      const { plan } = await status(await requireVendor(db, c));
      const out: Schedule = { slots: plan.slots, missing: plan.missing };
      return c.json(out);
    });
}
