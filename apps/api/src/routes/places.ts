// Trucks and locations behave the same way, apart from their fields.
import { and, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { locationCreate, locationPatch, truckCreate, truckPatch } from '@regulars/contracts';
import { locations, stops, trucks } from '../db/schema.ts';
import { HttpError, invalid, notFound, parse } from '../lib/errors.ts';
import { hashCreate, publicRow, replayed } from '../lib/records.ts';
import { body, requireVendor, type AppDeps } from './context.ts';

const kinds = {
  truck: { table: trucks, create: truckCreate, patch: truckPatch, stopColumn: stops.truck_id },
  location: { table: locations, create: locationCreate, patch: locationPatch, stopColumn: stops.location_id },
} as const;

function checkCoordinates(row: { lat?: number | null; lng?: number | null }) {
  if ((row.lat == null) !== (row.lng == null)) {
    throw invalid({ [row.lat == null ? 'lat' : 'lng']: 'Give both latitude and longitude, or neither.' });
  }
}

export function placeRoutes({ db, now }: AppDeps, kind: keyof typeof kinds) {
  const { create, patch, stopColumn } = kinds[kind];
  // The two tables share every column used here.
  const table = kinds[kind].table as typeof locations;

  const find = async (vendorId: string, id: string) => {
    const [row] = await db.select().from(table).where(and(eq(table.id, id), eq(table.vendor_id, vendorId)));
    if (!row) throw notFound(kind);
    return row;
  };

  return new Hono()
    .get('/', async (c) => {
      const vendor = await requireVendor(db, c);
      const items = await db.select().from(table).where(eq(table.vendor_id, vendor.id)).orderBy(table.name);
      return c.json({ items: items.map(publicRow) });
    })
    .post('/', async (c) => {
      const vendor = await requireVendor(db, c);
      const input = parse(create, await body(c)) as typeof locations.$inferInsert;
      if (kind === 'location') checkCoordinates(input);
      const hash = hashCreate(input);
      const byId = async () => (await db.select().from(table).where(eq(table.id, input.id)))[0];
      const done = replayed(await byId(), hash, vendor.id);
      if (done) return c.json(publicRow(done), 200);
      const stamp = now().toISOString();
      const [row] = await db.insert(table).values({ ...input, vendor_id: vendor.id, create_hash: hash, created_at: stamp, updated_at: stamp })
        .onConflictDoNothing().returning();
      if (row) return c.json(publicRow(row), 201);
      // The same create arrived twice at once.
      return c.json(publicRow(replayed(await byId(), hash, vendor.id)!), 200);
    })
    .get('/:id', async (c) => c.json(publicRow(await find((await requireVendor(db, c)).id, c.req.param('id')))))
    .patch('/:id', async (c) => {
      const existing = await find((await requireVendor(db, c)).id, c.req.param('id'));
      const input = parse(patch, await body(c)) as Partial<typeof locations.$inferInsert>;
      if (kind === 'location') checkCoordinates({ ...existing, ...input });
      const [row] = await db.update(table).set({ ...input, updated_at: now().toISOString() }).where(eq(table.id, existing.id)).returning();
      if (!row) throw notFound(kind); // Deleted while we read the request.
      return c.json(publicRow(row));
    })
    .delete('/:id', async (c) => {
      const vendor = await requireVendor(db, c);
      const id = c.req.param('id');
      const [used] = await db.select({ id: stops.id }).from(stops).where(and(eq(stopColumn, id), eq(stops.vendor_id, vendor.id))).limit(1);
      if (used) {
        throw new HttpError(409, 'in_use', `This ${kind} has logged stops. Archive it instead, so your history is kept.`);
      }
      await db.delete(table).where(and(eq(table.id, id), eq(table.vendor_id, vendor.id)));
      return c.body(null, 204);
    });
}
