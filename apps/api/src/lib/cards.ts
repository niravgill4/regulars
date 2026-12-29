// Kept card visits, as the forecast engine gets them: who is the same code as whom, at which stop.
import { and, eq, gte } from 'drizzle-orm';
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
  const rows = await db.select({ stop_id: visits.stop_id, key: visits.customer_key }).from(visits)
    .innerJoin(stops, eq(stops.id, visits.stop_id))
    .where(and(eq(visits.vendor_id, vendorId), gte(stops.date, since)));
  if (!rows.length) {
    const [older] = await db.select({ id: visits.id }).from(visits).where(eq(visits.vendor_id, vendorId)).limit(1);
    if (!older) return undefined;
  }
  const numbers = new Map<string, number>();
  const untyped: number[] = [];
  const byStop = new Map<string, number[]>();
  for (const { stop_id, key } of rows) {
    let number = numbers.get(key);
    if (number === undefined) {
      numbers.set(key, number = numbers.size);
      if (key.startsWith(UNTYPED_CARD)) untyped.push(number);
    }
    const cards = byStop.get(stop_id);
    if (cards) cards.push(number);
    else byStop.set(stop_id, [number]);
  }
  return { card_visits: [...byStop].map(([stop_id, cards]) => ({ stop_id, cards })), untyped_cards: untyped };
}
