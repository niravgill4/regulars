// What the engine is told about a vendor: aggregated stop rows, and no addresses or notes.
import { asc, eq, and, lte } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { locations, stops, trucks } from '../db/schema.ts';
import { hashCreate } from '../lib/records.ts';

/** Read as of one moment, so a stop can't arrive without the place it was saved with. */
export function engineHistory(db: Db, vendorId: string, today: string) {
  return db.transaction(async (tx) => ({
    locations: await tx.select({ id: locations.id, type: locations.type, name: locations.name }).from(locations)
      .where(eq(locations.vendor_id, vendorId)).orderBy(asc(locations.id)),
    trucks: await tx.select({ id: trucks.id, capacity_per_hour: trucks.capacity_per_hour }).from(trucks)
      .where(eq(trucks.vendor_id, vendorId)).orderBy(asc(trucks.id)),
    stops: await tx.select({
      id: stops.id, truck_id: stops.truck_id, location_id: stops.location_id, date: stops.date,
      start_time: stops.start_time, end_time: stops.end_time, transactions_count: stops.transactions_count,
      gross_sales_cents: stops.gross_sales_cents, precip_mm: stops.precip_mm, event_flag: stops.event_flag,
      sold_out_at: stops.sold_out_at, cancelled: stops.cancelled, cancel_reason: stops.cancel_reason,
    }).from(stops).where(and(eq(stops.vendor_id, vendorId), lte(stops.date, today)))
      .orderBy(asc(stops.date), asc(stops.id)),
  }), { isolationLevel: 'repeatable read', accessMode: 'read only' });
}

export type EngineHistory = Awaited<ReturnType<typeof engineHistory>>;

/** Changes when a figure the model is fitted to changes. Renaming a location does not count. */
export const historyHash = (history: EngineHistory) =>
  hashCreate({ ...history, locations: history.locations.map(({ id, type }) => ({ id, type })) });
