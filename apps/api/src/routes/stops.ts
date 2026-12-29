import { and, count, desc, eq, gte, lte, ne } from 'drizzle-orm';
import { Hono } from 'hono';
import { stopCreate, stopListQuery, stopPatch, type Stop } from '@regulars/contracts';
import { locations, stops, trucks, vendors } from '../db/schema.ts';
import { HttpError, invalid, notFound, parse } from '../lib/errors.ts';
import { hashCreate, replayed } from '../lib/records.ts';
import { todayIn, utcOffset } from '../lib/time.ts';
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

  const find = (vendorId: string, id: string) =>
    db.select().from(stops).where(and(eq(stops.id, id), eq(stops.vendor_id, vendorId))).get();

  /** Rules that need the whole stop or the database, checked on create and after every edit. */
  function check(vendor: Vendor, row: Omit<Row, 'create_hash' | 'utc_offset' | 'created_at' | 'updated_at'>) {
    const fields: Record<string, string> = {};
    const owned = (table: typeof trucks | typeof locations, id: string) =>
      db.select().from(table).where(and(eq(table.id, id), eq(table.vendor_id, vendor.id))).get();
    if (!owned(trucks, row.truck_id)) fields.truck_id = 'Pick one of your trucks.';
    const location = owned(locations, row.location_id) as typeof locations.$inferSelect | undefined;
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

  function refuseDuplicate(row: Pick<Row, 'id' | 'truck_id' | 'location_id' | 'date' | 'start_time'>) {
    const twin = db.select({ id: stops.id, start_time: stops.start_time }).from(stops).where(and(
      eq(stops.truck_id, row.truck_id), eq(stops.location_id, row.location_id), eq(stops.date, row.date), ne(stops.id, row.id),
    )).all().find((s) => s.start_time === row.start_time);
    if (twin) {
      throw new HttpError(409, 'duplicate_stop', 'This stop is already logged. Edit it instead.', { existing_id: twin.id });
    }
  }

  const autoWeather = (vendor: Vendor, location: typeof locations.$inferSelect, row: Pick<Row, 'date' | 'start_time' | 'end_time'>) =>
    lookupWeather(deps, {
      lat: location.lat, lng: location.lng, date: row.date, timezone: vendor.timezone, start: row.start_time, end: row.end_time,
    });

  const manualWeather = (weather: object | undefined) =>
    weather && Object.keys(weather).length ? { ...weather, weather_source: 'manual' as const } : null;

  return new Hono()
    .get('/', (c) => {
      const vendor = requireVendor(db, c);
      const q = parse(stopListQuery, c.req.query());
      const where = and(
        eq(stops.vendor_id, vendor.id),
        q.location_id ? eq(stops.location_id, q.location_id) : undefined,
        q.truck_id ? eq(stops.truck_id, q.truck_id) : undefined,
        q.from ? gte(stops.date, q.from) : undefined,
        q.to ? lte(stops.date, q.to) : undefined,
      );
      const items = db.select().from(stops).where(where)
        .orderBy(desc(stops.date), desc(stops.start_time), desc(stops.id)).limit(q.limit).offset(q.offset).all();
      const total = db.select({ n: count() }).from(stops).where(where).get()!.n;
      return c.json({ items: items.map(toStop), total });
    })
    .post('/', async (c) => {
      const vendor = requireVendor(db, c);
      const input = parse(stopCreate, await body(c));
      const hash = hashCreate(input);
      const done = replayed(db.select().from(stops).where(eq(stops.id, input.id)).get(), hash, vendor.id);
      if (done) return c.json(toStop(done), 200);

      const { weather, ...fields } = input;
      const draft = {
        start_time: undefined, end_time: undefined, gross_sales_cents: null, transactions_count: null,
        event_flag: 'none' as const, event_note: null, sold_out_at: null, cancelled: false, cancel_reason: null, notes: null,
        ...fields, vendor_id: vendor.id, ...NO_WEATHER,
      };
      const location = check(vendor, draft as never);
      const row = {
        ...draft,
        start_time: fields.start_time === undefined ? location.typical_start : fields.start_time,
        end_time: fields.end_time === undefined ? location.typical_end : fields.end_time,
      };
      refuseDuplicate(row);
      const filled = manualWeather(weather) ?? (await autoWeather(vendor, location, row));
      // The same create may have been resent while we waited. Nothing below this line awaits.
      const raced = replayed(db.select().from(stops).where(eq(stops.id, input.id)).get(), hash, vendor.id);
      if (raced) return c.json(toStop(raced), 200);
      refuseDuplicate(row);
      const stamp = now().toISOString();
      const saved = db.insert(stops).values({
        ...row, ...filled, utc_offset: utcOffset(vendor.timezone, row.date, row.start_time ?? '12:00'),
        create_hash: hash, created_at: stamp, updated_at: stamp,
      }).returning().get();
      return c.json(toStop(saved), 201);
    })
    .get('/:id', (c) => {
      const row = find(requireVendor(db, c).id, c.req.param('id'));
      if (!row) throw notFound('stop');
      return c.json(toStop(row));
    })
    .patch('/:id', async (c) => {
      const vendor = requireVendor(db, c);
      const existing = find(vendor.id, c.req.param('id'));
      if (!existing) throw notFound('stop');
      const { weather, ...fields } = parse(stopPatch, await body(c));
      const row = { ...existing, ...fields };
      const location = check(vendor, row);
      refuseDuplicate(row);

      let filled: object | null = manualWeather(weather);
      const moved = (['date', 'location_id', 'start_time', 'end_time'] as const).some((k) => row[k] !== existing[k]);
      if (!filled && moved && existing.weather_source !== 'manual') {
        filled = (await autoWeather(vendor, location, row)) ?? NO_WEATHER;
      }
      const saved = db.update(stops).set({
        ...fields, ...filled, utc_offset: utcOffset(vendor.timezone, row.date, row.start_time ?? '12:00'),
        updated_at: now().toISOString(),
      }).where(eq(stops.id, existing.id)).returning().get();
      if (!saved) throw notFound('stop'); // Deleted while we waited for weather.
      return c.json(toStop(saved));
    })
    .delete('/:id', (c) => {
      const vendor = requireVendor(db, c);
      db.delete(stops).where(and(eq(stops.id, c.req.param('id')), eq(stops.vendor_id, vendor.id))).run();
      return c.body(null, 204);
    });
}
