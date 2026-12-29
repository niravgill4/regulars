import { and, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { vendorCreate, vendorPatch } from '@regulars/contracts';
import { calibrationRecords, jobs, scenarios, stops, vendors } from '../db/schema.ts';
import { parse } from '../lib/errors.ts';
import { hashCreate, idConflict, publicRow, replayed } from '../lib/records.ts';
import { body, requireVendor, type AppDeps } from './context.ts';

const toVendor = ({ owner_id: _, ...row }: typeof vendors.$inferSelect) => publicRow(row);

export function vendorRoutes({ db, now }: AppDeps) {
  return new Hono()
    .get('/', async (c) => {
      const items = await db.select().from(vendors).where(eq(vendors.owner_id, c.get('owner').id)).orderBy(vendors.name);
      return c.json({ items: items.map(toVendor) });
    })
    .post('/', async (c) => {
      const input = parse(vendorCreate, await body(c));
      const hash = hashCreate(input);
      const owner_id = c.get('owner').id;
      const byId = async () => (await db.select().from(vendors).where(eq(vendors.id, input.id)))[0];
      // A resend of a create that already worked. Anyone else's id is a conflict.
      const resent = (existing: typeof vendors.$inferSelect) => {
        if (existing.owner_id !== owner_id) throw idConflict();
        return c.json(toVendor(replayed(existing, hash)!), 200);
      };
      const existing = await byId();
      if (existing) return resent(existing);
      const stamp = now().toISOString();
      const [row] = await db.insert(vendors).values({
        ...input, owner_id, default_menu_currency: input.default_menu_currency ?? input.currency,
        create_hash: hash, created_at: stamp, updated_at: stamp,
      }).onConflictDoNothing().returning();
      // No row means the same create arrived twice at once.
      return row ? c.json(toVendor(row), 201) : resent((await byId())!);
    })
    .get('/:vendorId', async (c) => c.json(toVendor(await requireVendor(db, c))))
    .patch('/:vendorId', async (c) => {
      const vendor = await requireVendor(db, c);
      const input = parse(vendorPatch, await body(c));
      const [row] = await db.update(vendors).set({ ...input, updated_at: now().toISOString() })
        .where(eq(vendors.id, vendor.id)).returning();
      return c.json(toVendor(row!));
    })
    .delete('/:vendorId', async (c) => {
      const id = c.req.param('vendorId');
      const [mine] = await db.select({ id: vendors.id }).from(vendors)
        .where(and(eq(vendors.id, id), eq(vendors.owner_id, c.get('owner').id)));
      // 204 either way, so a repeated delete works and nothing is learned about other owners.
      if (mine) await db.transaction(async (tx) => {
        // Jobs first, the order the worker takes them in, so the two can't deadlock.
        await tx.select({ id: jobs.id }).from(jobs).where(eq(jobs.vendor_id, id)).for('update');
        // Order matters: stops point at trucks and locations, results point at calibration records.
        await tx.delete(stops).where(eq(stops.vendor_id, id));
        await tx.delete(scenarios).where(eq(scenarios.vendor_id, id));
        await tx.delete(calibrationRecords).where(eq(calibrationRecords.vendor_id, id));
        await tx.delete(vendors).where(eq(vendors.id, id));
      });
      return c.body(null, 204);
    });
}
