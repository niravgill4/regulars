import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { vendorCreate, vendorPatch } from '@regulars/contracts';
import { calibrationRecords, scenarios, stops, vendors } from '../db/schema.ts';
import { parse } from '../lib/errors.ts';
import { hashCreate, publicRow, replayed } from '../lib/records.ts';
import { body, requireVendor, type AppDeps } from './context.ts';

export function vendorRoutes({ db, now }: AppDeps) {
  return new Hono()
    .get('/', (c) => c.json({ items: db.select().from(vendors).orderBy(vendors.name).all().map(publicRow) }))
    .post('/', async (c) => {
      const input = parse(vendorCreate, await body(c));
      const hash = hashCreate(input);
      const done = replayed(db.select().from(vendors).where(eq(vendors.id, input.id)).get(), hash);
      if (done) return c.json(publicRow(done), 200);
      const stamp = now().toISOString();
      const row = db.insert(vendors).values({
        ...input, default_menu_currency: input.default_menu_currency ?? input.currency,
        create_hash: hash, created_at: stamp, updated_at: stamp,
      }).returning().get();
      return c.json(publicRow(row), 201);
    })
    .get('/:vendorId', (c) => c.json(publicRow(requireVendor(db, c))))
    .patch('/:vendorId', async (c) => {
      const vendor = requireVendor(db, c);
      const input = parse(vendorPatch, await body(c));
      const row = db.update(vendors).set({ ...input, updated_at: now().toISOString() })
        .where(eq(vendors.id, vendor.id)).returning().get();
      return c.json(publicRow(row));
    })
    .delete('/:vendorId', (c) => {
      const id = c.req.param('vendorId');
      db.transaction((tx) => {
        // Order matters: stops point at trucks and locations, results point at calibration records.
        tx.delete(stops).where(eq(stops.vendor_id, id)).run();
        tx.delete(scenarios).where(eq(scenarios.vendor_id, id)).run();
        tx.delete(calibrationRecords).where(eq(calibrationRecords.vendor_id, id)).run();
        tx.delete(vendors).where(eq(vendors.id, id)).run();
      });
      return c.body(null, 204);
    });
}
