// Kept card visits, as the forecast engine gets them: who is the same code as whom, at which stop.
import { and, eq, gte, sql } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { stops, visits } from '../db/schema.ts';

/** Starts the stored code when the export gave no card type, so only the last 4 digits were hashed. */
export const UNTYPED_CARD = 'last4:';

/** The engine compares the latest 8 weeks with the 8 before. This leaves room to spare. */
const DAYS_SENT = 180;

/**
 * Undefined when nothing is kept. The stored codes are swapped for numbers that mean nothing
 * outside this one request, and amounts and times stay behind.
 */
export async function engineCards(db: Db, vendorId: string, latest: string) {
  const since = new Date(Date.parse(`${latest}T00:00:00Z`) - DAYS_SENT * 86_400_000).toISOString().slice(0, 10);
  // Numbered and gathered by stop in the database, so a season of card sales is not sent here row by row.
  const ranked = db.select({
    stop_id: visits.stop_id,
    number: sql<number>`(dense_rank() over (order by ${visits.customer_key}) - 1)::int`.as('number'),
    untyped: sql<boolean>`starts_with(${visits.customer_key}, ${UNTYPED_CARD})`.as('untyped'),
  }).from(visits).innerJoin(stops, eq(stops.id, visits.stop_id))
    .where(and(eq(visits.vendor_id, vendorId), gte(stops.date, since))).as('ranked');
  const rows = await db.select({
    stop_id: ranked.stop_id,
    cards: sql<number[]>`array_agg(${ranked.number} order by ${ranked.number})`,
    untyped: sql<number[] | null>`array_agg(${ranked.number}) filter (where ${ranked.untyped})`,
  }).from(ranked).groupBy(ranked.stop_id).orderBy(ranked.stop_id);
  if (!rows.length) {
    const [older] = await db.select({ id: visits.id }).from(visits).where(eq(visits.vendor_id, vendorId)).limit(1);
    if (!older) return undefined;
  }
  const untyped = [...new Set(rows.flatMap((r) => r.untyped ?? []))].sort((a, b) => a - b);
  return { card_visits: rows.map(({ stop_id, cards }) => ({ stop_id, cards })), untyped_cards: untyped };
}
