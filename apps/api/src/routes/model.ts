// What the model knows, and the weekly pattern it carries forward.
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { runRequest, type ModelStatus, type Run, type Schedule } from '@regulars/contracts';
import { calibrationRecords, jobs } from '../db/schema.ts';
import { engineHistory, historyHash } from '../engine/history.ts';
import { parse } from '../lib/errors.ts';
import { idConflict } from '../lib/records.ts';
import { todayIn } from '../lib/time.ts';
import { limitations, toCalibration, toRun } from '../lib/what-if.ts';
import { findCalibration } from '../jobs/calibrate.ts';
import { askEngine } from './engine-call.ts';
import { body, requireVendor, type AppDeps } from './context.ts';

export function modelRoutes(deps: AppDeps) {
  const { db, now } = deps;

  async function status(vendor: ReturnType<typeof requireVendor>) {
    const today = todayIn(vendor.timezone, now());
    const history = engineHistory(db, vendor.id, today);
    const plan = await askEngine(deps, { command: 'plan', history, as_of: today });
    return { history, plan, current: findCalibration(deps, vendor.id, historyHash(history)) };
  }

  return new Hono()
    .get('/model', async (c) => {
      const vendor = requireVendor(db, c);
      const { plan, current } = await status(vendor);
      const record = current ?? db.select().from(calibrationRecords)
        .where(eq(calibrationRecords.vendor_id, vendor.id)).orderBy(desc(sql`rowid`)).get();
      const output = record?.engine_output as any;
      const fitted = !plan.learning && output && output.data_state !== 'learning' ? output : null;
      const job = db.select().from(jobs).where(and(eq(jobs.vendor_id, vendor.id), eq(jobs.kind, 'calibration')))
        .orderBy(desc(sql`rowid`)).get();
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
        limitations: fitted ? limitations(fitted.limitations) : [],
        assumptions: fitted?.assumptions ?? [],
        simple_averages: averages,
        run: job && job.status !== 'done' ? toRun(job) : null,
      };
      return c.json(out);
    })
    .post('/model/refresh', async (c) => {
      const vendor = requireVendor(db, c);
      const { id } = parse(runRequest, await body(c));
      const { plan, current } = await status(vendor);
      // Nothing below this line awaits.
      const same = db.select().from(jobs).where(eq(jobs.id, id)).get();
      if (same) {
        if (same.vendor_id !== vendor.id || same.kind !== 'calibration') throw idConflict();
        return c.json(toRun(same), same.status === 'done' || same.status === 'failed' ? 200 : 202);
      }
      if (plan.learning || current) {
        const done: Run = {
          id, status: 'done', step: null, message: 'Done', error: null,
          created_at: now().toISOString(), finished_at: now().toISOString(),
        };
        return c.json(done, 200);
      }
      const active = db.select().from(jobs).where(and(
        eq(jobs.vendor_id, vendor.id), eq(jobs.kind, 'calibration'), inArray(jobs.status, ['queued', 'running']),
      )).get();
      if (active) return c.json(toRun(active), 202);
      const row = db.insert(jobs).values({
        id, vendor_id: vendor.id, kind: 'calibration', status: 'queued', created_at: now().toISOString(),
      }).returning().get();
      return c.json(toRun(row), 202);
    })
    .get('/schedule', async (c) => {
      const { plan } = await status(requireVendor(db, c));
      const out: Schedule = { slots: plan.slots, missing: plan.missing };
      return c.json(out);
    });
}
