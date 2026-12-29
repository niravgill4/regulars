// What is kept from card sales, so the owner can see it and delete it (build prompt Part 9).
import { count, countDistinct, desc, eq, max, min } from 'drizzle-orm';
import { Hono } from 'hono';
import type { CardData } from '@regulars/contracts';
import { visits } from '../db/schema.ts';
import { requireVendor, type AppDeps } from './context.ts';

export function cardVisitRoutes({ db }: AppDeps) {
  return new Hono()
    .get('/', (c) => {
      const vendor = requireVendor(db, c);
      const mine = eq(visits.vendor_id, vendor.id);
      const total = db.select({
        visits: count(), distinct: countDistinct(visits.customer_key), from: min(visits.timestamp), to: max(visits.timestamp),
      }).from(visits).where(mine).get()!;
      const sample = db.select({ timestamp: visits.timestamp, amount_cents: visits.amount_cents, customer_key: visits.customer_key })
        .from(visits).where(mine).orderBy(desc(visits.timestamp), desc(visits.id)).limit(5).all();
      return c.json<CardData>({ ...total, from: total.from?.slice(0, 10) ?? null, to: total.to?.slice(0, 10) ?? null, sample });
    })
    .delete('/', (c) => {
      const vendor = requireVendor(db, c);
      db.delete(visits).where(eq(visits.vendor_id, vendor.id)).run();
      return c.body(null, 204);
    });
}
