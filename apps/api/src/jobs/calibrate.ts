// Fits the model to the current stops, or reuses the fit made from exactly these stops.
import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { calibrationRecords } from '../db/schema.ts';
import { historyHash, type EngineHistory } from '../engine/history.ts';
import type { AppDeps } from '../routes/context.ts';

/** Fixed, so the same stops give the same figures (build prompt 5.5). */
export const SEED = 7;
export const DRAWS = 500;

export async function findCalibration({ db }: Pick<AppDeps, 'db'>, vendorId: string, hash: string) {
  const [row] = await db.select().from(calibrationRecords)
    .where(and(eq(calibrationRecords.vendor_id, vendorId), eq(calibrationRecords.history_hash, hash)))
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
