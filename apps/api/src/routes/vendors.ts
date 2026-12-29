import { and, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { vendorCreate, vendorPatch } from '@regulars/contracts';
import { calibrationRecords, scenarios, stops, vendors } from '../db/schema.ts';
import { parse } from '../lib/errors.ts';
import { hashCreate, idConflict, publicRow, replayed } from '../lib/records.ts';
import { body, requireVendor, type AppDeps } from './context.ts';

const toVendor = ({ owner_id: _, ...row }: typeof vendors.$inferSelect) => publicRow(row);

export function vendorRoutes({ db, now }: AppDeps) {
  return new Hono()
    .get('/', (c) => {
      const items = db.select().from(vendors).where(eq(vendors.owner_id, c.get('owner').id)).orderBy(vendors.name).all();
      return c.json({ items: items.map(toVendor) });
    })
    .post('/', async (c) => {
      const input = parse(vendorCreate, await body(c));
      const hash = hashCreate(input);
      const owner_id = c.get('owner').id;
      const existing = db.select().from(vendors).where(eq(vendors.id, input.id)).get();
      if (existing && existing.owner_id !== owner_id) throw idConflict();
      const done = replayed(existing, hash);
      if (done) return c.json(toVendor(done), 200);
      const stamp = now().toISOString();
      const row = db.insert(vendors).values({
        ...input, owner_id, default_menu_currency: input.default_menu_currency ?? input.currency,
        create_hash: hash, created_at: stamp, updated_at: stamp,
      }).returning().get();
      return c.json(toVendor(row), 201);
    })
    .get('/:vendorId', (c) => c.json(toVendor(requireVendor(db, c))))
    .patch('/:vendorId', async (c) => {
      const vendor = requireVendor(db, c);
      const input = parse(vendorPatch, await body(c));
      const row = db.update(vendors).set({ ...input, updated_at: now().toISOString() })
        .where(eq(vendors.id, vendor.id)).returning().get();
      return c.json(toVendor(row));
    })
    .delete('/:vendorId', (c) => {
      const id = c.req.param('vendorId');
      const mine = db.select({ id: vendors.id }).from(vendors)
        .where(and(eq(vendors.id, id), eq(vendors.owner_id, c.get('owner').id))).get();
      // 204 either way, so a repeated delete works and nothing is learned about other owners.
      if (mine) db.transaction((tx) => {
        // Order matters: stops point at trucks and locations, results point at calibration records.
        tx.delete(stops).where(eq(stops.vendor_id, id)).run();
        tx.delete(scenarios).where(eq(scenarios.vendor_id, id)).run();
        tx.delete(calibrationRecords).where(eq(calibrationRecords.vendor_id, id)).run();
        tx.delete(vendors).where(eq(vendors.id, id)).run();
      });
      return c.body(null, 204);
    });
}
