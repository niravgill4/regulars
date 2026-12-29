// Fits the model to the current stops, or reuses the fit made from exactly these stops.
import { randomUUID } from 'node:crypto';
import { and, desc, eq, getTableColumns, sql } from 'drizzle-orm';
import { calibrationRecords } from '../db/schema.ts';
import { historyHash, type EngineHistory } from '../engine/history.ts';
import type { AppDeps } from '../routes/context.ts';

/** Fixed, so the same stops give the same figures (build prompt 5.5). */
export const SEED = 7;
export const DRAWS = 500;

/** A fit of exactly these stops. One stored before the engine gave weekly sales does not count. */
const fitOf = (vendorId: string, hash: string) => and(
  eq(calibrationRecords.vendor_id, vendorId), eq(calibrationRecords.history_hash, hash),
  sql`jsonb_exists(${calibrationRecords.engine_output}, 'weekly_sales')`,
);

export async function findCalibration({ db }: Pick<AppDeps, 'db'>, vendorId: string, hash: string) {
  const [row] = await db.select().from(calibrationRecords).where(fitOf(vendorId, hash))
    .orderBy(desc(calibrationRecords.seq)).limit(1);
  return row;
}

/**
 * The same, or the latest fit of any stops when no hash is given, without the history and the parameter
 * draws. Those are most of a record's size, and the model's status is asked for every few seconds.
 */
export async function calibrationStatus({ db }: Pick<AppDeps, 'db'>, vendorId: string, hash?: string) {
  const { history: _, engine_output: __, ...columns } = getTableColumns(calibrationRecords);
  const [row] = await db.select({
    ...columns, engine_output: sql<unknown>`${calibrationRecords.engine_output} - 'parameter_draws'`,
  }).from(calibrationRecords)
    .where(hash === undefined ? eq(calibrationRecords.vendor_id, vendorId) : fitOf(vendorId, hash))
    .orderBy(desc(calibrationRecords.seq)).limit(1);
  return row;
}

export async function ensureCalibration(deps: AppDeps, vendorId: string, history: EngineHistory, today: string) {
  const hash = historyHash(history);
  const found = await findCalibration(deps, vendorId, hash);
  if (found) return found;
  const output = await deps.engine({ command: 'calibrate', history, as_of: today, seed: SEED, draws: deps.draws ?? DRAWS });
  const [row] = await deps.db.insert(calibrationRecords)
    .values({ id: randomUUID(), vendor_id: vendorId, ...output.record, history, history_hash: hash, engine_output: output })
    .returning();
  return row!;
}
