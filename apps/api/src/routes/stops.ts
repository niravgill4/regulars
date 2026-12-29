import { and, count, desc, eq, gte, lte, ne, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { stopCreate, stopListQuery, stopPatch, type Stop } from '@regulars/contracts';
import { locations, stops, trucks, vendors } from '../db/schema.ts';
import { HttpError, invalid, notFound, parse } from '../lib/errors.ts';
import { hashCreate, idConflict, replayed } from '../lib/records.ts';
import { todayIn, utcOffset } from '../lib/time.ts';
import { privacyOf } from '../lib/privacy.ts';
import { lookupWeather } from '../weather/service.ts';
import { body, requireVendor, type AppDeps } from './context.ts';

type Row = typeof stops.$inferSelect;
type Vendor = typeof vendors.$inferSelect;

function toStop({ create_hash, temp_c, precip_mm, wind_kph, condition, weather_source, ...row }: Row): Stop {
  return { ...row, weather: { temp_c, precip_mm, wind_kph, condition, source: weather_source } };
}

const NO_WEATHER = { temp_c: null, precip_mm: null, wind_kph: null, condition: null, weather_source: null };

export function stopRoutes(deps: AppDeps) {
  const { db, now } = deps;

  const find = async (vendorId: string, id: string) =>
    (await db.select().from(stops).where(and(eq(stops.id, id), eq(stops.vendor_id, vendorId))))[0];
  const byId = async (id: string) => (await db.select().from(stops).where(eq(stops.id, id)))[0];

  /** Rules that need the whole stop or the database, checked on create and after every edit. */
  async function check(vendor: Vendor, row: Omit<Row, 'create_hash' | 'utc_offset' | 'created_at' | 'updated_at'>) {
    const fields: Record<string, string> = {};
    const [truck] = await db.select({ id: trucks.id }).from(trucks)
      .where(and(eq(trucks.id, row.truck_id), eq(trucks.vendor_id, vendor.id)));
    if (!truck) fields.truck_id = 'Pick one of your trucks.';
    const [location] = await db.select().from(locations)
      .where(and(eq(locations.id, row.location_id), eq(locations.vendor_id, vendor.id)));
    if (!location) fields.location_id = 'Pick one of your locations.';
    if (row.date > todayIn(vendor.timezone, now())) fields.date = 'A stop can be logged on the day or after, not before.';
    if (row.cancelled) {
      if (row.gross_sales_cents) fields.gross_sales_cents = 'A cancelled stop has no sales.';
      if (row.transactions_count) fields.transactions_count = 'A cancelled stop has no orders.';
      if (row.sold_out_at) fields.sold_out_at = 'A cancelled stop cannot sell out.';
    } else {
      if (row.gross_sales_cents === null) fields.gross_sales_cents = 'Enter the sales for this stop.';
      if (row.cancel_reason) fields.cancel_reason = 'Only a cancelled stop has a reason.';
    }
    if (Object.keys(fields).length) throw invalid(fields);
    return location!;
  }

  async function refuseDuplicate(row: Pick<Row, 'id' | 'truck_id' | 'location_id' | 'date' | 'start_time'>) {
    const sameDay = await db.select({ id: stops.id, start_time: stops.start_time }).from(stops).where(and(
      eq(stops.truck_id, row.truck_id), eq(stops.location_id, row.location_id), eq(stops.date, row.date), ne(stops.id, row.id),
    ));
    const twin = sameDay.find((s) => s.start_time === row.start_time);
    if (twin) {
      throw new HttpError(409, 'duplicate_stop', 'This stop is already logged. Edit it instead.', { existing_id: twin.id });
    }
  }

  async function autoWeather(vendor: Vendor, location: typeof locations.$inferSelect, row: Pick<Row, 'date' | 'start_time' | 'end_time'>) {
    if (!(await privacyOf(db, vendor.owner_id)).weather_lookup) return null;
    return lookupWeather(deps, {
      ownerId: vendor.owner_id, lat: location.lat, lng: location.lng, date: row.date, timezone: vendor.timezone, start: row.start_time, end: row.end_time,
    });
  }

  const manualWeather = (weather: object | undefined) =>
    weather && Object.keys(weather).length ? { ...weather, weather_source: 'manual' as const } : null;

  return new Hono()
    .get('/', async (c) => {
      const vendor = await requireVendor(db, c);
      const q = parse(stopListQuery, c.req.query());
      const where = and(
        eq(stops.vendor_id, vendor.id),
        q.location_id ? eq(stops.location_id, q.location_id) : undefined,
        q.truck_id ? eq(stops.truck_id, q.truck_id) : undefined,
        q.from ? gte(stops.date, q.from) : undefined,
        q.to ? lte(stops.date, q.to) : undefined,
      );
      const items = await db.select().from(stops).where(where)
        // A stop with no start time goes last within its day.
        .orderBy(desc(stops.date), sql`${stops.start_time} desc nulls last`, desc(stops.id)).limit(q.limit).offset(q.offset);
      const [total] = await db.select({ n: count() }).from(stops).where(where);
      return c.json({ items: items.map(toStop), total: total!.n });
    })
    .post('/', async (c) => {
      const vendor = await requireVendor(db, c);
      const input = parse(stopCreate, await body(c));
      const hash = hashCreate(input);
      const done = replayed(await byId(input.id), hash, vendor.id);
      if (done) return c.json(toStop(done), 200);

      const { weather, ...fields } = input;
      const draft = {
        start_time: undefined, end_time: undefined, gross_sales_cents: null, transactions_count: null,
        event_flag: 'none' as const, event_note: null, sold_out_at: null, cancelled: false, cancel_reason: null, notes: null,
        ...fields, vendor_id: vendor.id, ...NO_WEATHER,
      };
      const location = await check(vendor, draft as never);
      const row = {
        ...draft,
        start_time: fields.start_time === undefined ? location.typical_start : fields.start_time,
        end_time: fields.end_time === undefined ? location.typical_end : fields.end_time,
      };
      await refuseDuplicate(row);
      const filled = manualWeather(weather) ?? (await autoWeather(vendor, location, row));
      const stamp = now().toISOString();
      const [saved] = await db.insert(stops).values({
        ...row, ...filled, utc_offset: utcOffset(vendor.timezone, row.date, row.start_time ?? '12:00'),
        create_hash: hash, created_at: stamp, updated_at: stamp,
      }).onConflictDoNothing().returning();
      if (saved) return c.json(toStop(saved), 201);
      // Something else got in while we waited: the same create resent, or the same stop logged twice.
      const raced = replayed(await byId(input.id), hash, vendor.id);
      if (raced) return c.json(toStop(raced), 200);
      await refuseDuplicate(row);
      throw idConflict();
    })
    .get('/:id', async (c) => {
      const row = await find((await requireVendor(db, c)).id, c.req.param('id'));
      if (!row) throw notFound('stop');
      return c.json(toStop(row));
    })
    .patch('/:id', async (c) => {
      const vendor = await requireVendor(db, c);
      const existing = await find(vendor.id, c.req.param('id'));
      if (!existing) throw notFound('stop');
      const { weather, ...fields } = parse(stopPatch, await body(c));
      const row = { ...existing, ...fields };
      const location = await check(vendor, row);
      await refuseDuplicate(row);

      let filled: object | null = manualWeather(weather);
      const moved = (['date', 'location_id', 'start_time', 'end_time'] as const).some((k) => row[k] !== existing[k]);
      if (!filled && moved && existing.weather_source !== 'manual') {
        filled = (await autoWeather(vendor, location, row)) ?? NO_WEATHER;
      }
      const [saved] = await db.update(stops).set({
        ...fields, ...filled, utc_offset: utcOffset(vendor.timezone, row.date, row.start_time ?? '12:00'),
        updated_at: now().toISOString(),
      }).where(eq(stops.id, existing.id)).returning();
      if (!saved) throw notFound('stop'); // Deleted while we waited for weather.
      return c.json(toStop(saved));
    })
    .delete('/:id', async (c) => {
      const vendor = await requireVendor(db, c);
      await db.delete(stops).where(and(eq(stops.id, c.req.param('id')), eq(stops.vendor_id, vendor.id)));
      return c.body(null, 204);
    });
}
