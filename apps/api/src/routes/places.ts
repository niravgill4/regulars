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

type Spot = { area_only?: boolean | null; address?: string | null; lat?: number | null; lng?: number | null };

/** A general area keeps no address and only a point to about a kilometre, whatever was sent. */
function asKept<R extends Spot>(row: R): R {
  if (!row.area_only) return row;
  const roughly = (n: number | null | undefined) => (n == null ? n : Math.round(n * 100) / 100);
  return { ...row, address: null, lat: roughly(row.lat), lng: roughly(row.lng) };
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
      let input = parse(create, await body(c)) as typeof locations.$inferInsert;
      if (kind === 'location') {
        checkCoordinates(input);
        input = asKept(input);
      }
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
      const vendor = await requireVendor(db, c);
      const id = c.req.param('id');
      await find(vendor.id, id);
      const input = parse(patch, await body(c)) as Partial<typeof locations.$inferInsert>;
      const row = await db.transaction(async (tx) => {
        // Held, so two changes at once can't leave an address on a general area.
        const [existing] = await tx.select().from(table).where(eq(table.id, id)).for('update');
        if (!existing) return null;
        let change = input;
        if (kind === 'location') {
          const after = { ...existing, ...input };
          checkCoordinates(after);
          if (after.area_only) {
            const { address, lat, lng } = asKept(after);
            change = { ...input, address, lat, lng };
          }
        }
        const [updated] = await tx.update(table).set({ ...change, updated_at: now().toISOString() }).where(eq(table.id, id)).returning();
        return updated;
      });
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
