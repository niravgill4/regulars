// Reading a sales export or the owner's own log into stops. Preview and commit plan the same way,
// so what the owner was shown is what gets stored.
import { createHmac } from 'node:crypto';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { importRequest, type ImportPreview, type ImportProblem } from '@regulars/contracts';
import { groupStops, readExport, UnreadableFile, type Reading, type StopGroup } from '@regulars/importers';
import type { Db } from '../db/client.ts';
import { locations, stops, trucks, vendors, visits } from '../db/schema.ts';
import { HttpError, invalid, parse } from '../lib/errors.ts';
import { UNTYPED_CARD } from '../lib/cards.ts';
import { privacyOf } from '../lib/privacy.ts';
import { hashCreate } from '../lib/records.ts';
import { todayIn, utcOffset } from '../lib/time.ts';
import { lookupWeather } from '../weather/service.ts';
import { body, requireVendor, type AppDeps } from './context.ts';

type Vendor = typeof vendors.$inferSelect;
type Location = typeof locations.$inferSelect;
type Status = ImportPreview['items'][number]['status'];
type Row = typeof stops.$inferInsert;

const SHOWN_PROBLEMS = 100;
const SHOWN_ITEMS = 200;
const WEATHER_AT_ONCE = 4;
// Postgres takes at most 65,535 values in one statement.
const ROWS_AT_ONCE = 500;

const chunks = <T>(rows: T[]) =>
  Array.from({ length: Math.ceil(rows.length / ROWS_AT_ONCE) }, (_, i) => rows.slice(i * ROWS_AT_ONCE, (i + 1) * ROWS_AT_ONCE));

/**
 * The same parts always give the same id, so a file sent again finds what it made. The parts can hold card
 * digits, which are few enough to try one by one, so the id is made with the secret that scrambles card codes.
 */
function idFrom(secret: string, ...parts: string[]): string {
  const h = createHmac('sha256', secret).update(parts.join('\n')).digest('hex');
  const variant = ((parseInt(h[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/**
 * A stop built from sales takes the location's usual hours when the first sale fits them,
 * which keeps it in step with stops logged by hand. Otherwise the sales show when it was open.
 */
function hours(group: StopGroup, location: Location) {
  if (group.start_time !== null || group.end_time !== null) {
    return { start_time: group.start_time ?? location.typical_start, end_time: group.end_time ?? location.typical_end };
  }
  const { typical_start: start, typical_end: end } = location;
  const { first_time: first, last_time: last } = group;
  if (first === null) return { start_time: start, end_time: end };
  if (start && end) {
    const opens = minutes(start) - 60;
    const after = (time: string) => (minutes(time) - opens + 1440) % 1440;
    if (after(first) <= after(end)) return { start_time: start, end_time: end };
  }
  return { start_time: first, end_time: last === first ? null : last };
}

export function importRoutes(deps: AppDeps) {
  const { db, now } = deps;

  const request = async (c: Context) => ({ vendor: await requireVendor(db, c), input: parse(importRequest, await body(c)) });

  async function plan(from: Db, vendor: Vendor, input: ReturnType<typeof importRequest.parse>) {
    const places = await from.select().from(locations).where(eq(locations.vendor_id, vendor.id));
    const fleet = await from.select().from(trucks).where(eq(trucks.vendor_id, vendor.id));

    const mine = new Set(places.map((l) => l.id));
    const fields: Record<string, string> = {};
    for (const [name, choices] of [['places', input.places], ['days', input.days]] as const) {
      if (Object.values(choices ?? {}).some((v) => v !== 'skip' && v !== 'by_day' && !mine.has(v!))) fields[name] = 'Pick from your own locations.';
    }
    const working = fleet.filter((t) => t.active);
    const truck = input.truck_id ? fleet.find((t) => t.id === input.truck_id) : (working.length ? working : fleet).length === 1 ? (working[0] ?? fleet[0]) : undefined;
    if (!truck) fields.truck_id = input.truck_id ? 'Pick one of your trucks.' : fleet.length ? 'Pick the truck these sales are from.' : 'Add your truck first.';
    if (Object.keys(fields).length) throw invalid(fields);

    let reading: Reading;
    try {
      reading = readExport(input.content, {
        timezone: vendor.timezone, currency: vendor.currency, format: input.format, kind: input.kind,
        columns: input.columns, date_order: input.date_order,
      });
    } catch (error) {
      if (error instanceof UnreadableFile) throw invalid({ content: error.message });
      throw error;
    }
    const grouped = groupStops(reading, {
      locations: places, places: input.places as Record<string, string> | undefined, days: input.days as Record<string, string> | undefined,
    });
    return { vendor, places, reading, grouped, save_cards: input.save_cards === true, ...(await sort(from, vendor, truck!.id, places, reading, grouped.groups)) };
  }

  /** Splits the stops in a file into new ones, ones already logged and ones that cannot be stored. */
  async function sort(from: Db, vendor: Vendor, truckId: string, places: Location[], reading: Reading, groups: StopGroup[]) {
    const where = new Map(places.map((l) => [l.id, l]));
    const logged = await from.select().from(stops).where(eq(stops.vendor_id, vendor.id));
    const ids = new Set(logged.map((s) => s.id));
    const at = new Map<string, typeof logged>();
    for (const s of logged.filter((s) => s.truck_id === truckId)) {
      const key = `${s.location_id} ${s.date}`;
      at.set(key, [...(at.get(key) ?? []), s]);
    }

    const today = todayIn(vendor.timezone, now());
    const fresh: Row[] = [];
    const cardRows: (typeof visits.$inferInsert)[] = [];
    /** Card sales belong to the stop the rows are about, whether it is new or was logged before. */
    function visit(group: StopGroup, stopId: string) {
      for (const sale of group.card_sales) {
        const time = sale.time ?? '12:00';
        cardRows.push({
          id: idFrom(deps.cardKey, stopId, sale.ref), vendor_id: vendor.id, stop_id: stopId, amount_cents: sale.cents,
          // Scrambled per vendor, so the same card cannot be followed from one business to another.
          // A code made from the digits alone is marked: more different cards share it.
          customer_key: (sale.card.startsWith(':') ? UNTYPED_CARD : '')
            + createHmac('sha256', deps.cardKey).update(`${vendor.id}\n${sale.card}`).digest('hex'),
          timestamp: `${sale.date}T${time}:00${utcOffset(vendor.timezone, sale.date, time)}`,
        });
      }
    }
    const inFile = new Set<string>();
    const items: ImportPreview['items'] = [];
    const problems: ImportProblem[] = [];
    const stamp = now().toISOString();
    for (const group of groups) {
      const refuse = (reason: string) => problems.push({ row: group.row, kind: 'bad', reason });
      if (group.date > today) { refuse('The date is in the future.'); continue; }
      const { start_time, end_time } = hours(group, where.get(group.location_id)!);
      // Two trucks can have identical rows in their own logs. Sales rows carry their own ids.
      const id = idFrom(deps.cardKey, vendor.id, reading.kind === 'stops' ? truckId : '', group.fingerprint);
      const slot = `${group.location_id} ${group.date}`;
      const exact = `${slot} ${start_time}`;
      const show = (status: Status) => items.push({
        date: group.date, location_id: group.location_id, start_time, status,
        sales_cents: group.gross_sales_cents, orders: group.transactions_count,
      });

      // A sales file makes one stop per place and day. A log row only meets a stop with its start time, or one without.
      const twin = at.get(slot)?.find((s) => reading.kind === 'transactions' || group.start_time === null || s.start_time === null || s.start_time === start_time);
      if (ids.has(id)) {
        visit(group, id);
        show('already_logged');
        continue;
      }
      if (inFile.has(exact) || inFile.has(id)) { refuse('The same stop is in the file twice.'); continue; }
      inFile.add(exact).add(id);
      if (twin) {
        const same = twin.gross_sales_cents === group.gross_sales_cents
          && (group.transactions_count === null || twin.transactions_count === group.transactions_count);
        if (!twin.cancelled) visit(group, twin.id);
        show(same ? 'already_logged' : 'different');
        continue;
      }

      const { temp_c = null, precip_mm = null, wind_kph = null, condition = null } = group.weather;
      const content = {
        id, truck_id: truckId, location_id: group.location_id, date: group.date, start_time, end_time,
        gross_sales_cents: group.gross_sales_cents, transactions_count: group.transactions_count,
        temp_c, precip_mm, wind_kph, condition,
        weather_source: Object.keys(group.weather).length ? 'manual' as const : null,
        event_flag: group.event_flag, event_note: group.event_note, sold_out_at: group.sold_out_at,
        cancelled: group.cancelled, cancel_reason: group.cancel_reason, notes: group.notes,
      };
      fresh.push({
        ...content, vendor_id: vendor.id, utc_offset: utcOffset(vendor.timezone, group.date, start_time ?? '12:00'),
        create_hash: hashCreate(content), created_at: stamp, updated_at: stamp,
      });
      if (!group.cancelled) visit(group, id);
      show('new');
    }
    const kept = new Set((await from.select({ id: visits.id }).from(visits).where(eq(visits.vendor_id, vendor.id))).map((v) => v.id));
    const newVisits = cardRows.filter((v) => !kept.has(v.id));
    return { fresh, items, refused: problems, cardRows, newVisits };
  }

  async function preview(planned: Awaited<ReturnType<typeof plan>>): Promise<ImportPreview> {
    const { places, reading, grouped, items, refused, cardRows, newVisits } = planned;
    const problems = [...reading.problems, ...grouped.problems, ...refused].sort((a, b) => a.row - b.row);
    const counts = new Map<string, ImportPreview['problem_counts'][number]>();
    for (const { kind, reason } of problems) {
      const entry = counts.get(`${kind} ${reason}`) ?? { kind, reason, count: 0 };
      entry.count++;
      counts.set(`${kind} ${reason}`, entry);
    }
    const suggest = await suggester(planned.vendor.id, places);
    const tally = (status: Status) => items.filter((i) => i.status === status).length;
    const dates = items.map((i) => i.date).sort();
    const { format, kind, headers, columns, missing, date_order, date_order_ambiguous, sample, total } = reading;
    return {
      format, kind, headers, columns, missing, date_order, date_order_ambiguous, sample,
      rows: { total, bad: problems.filter((p) => p.kind === 'bad').length, skipped: problems.filter((p) => p.kind === 'skipped').length },
      problems: problems.slice(0, SHOWN_PROBLEMS),
      problem_counts: [...counts.values()].sort((a, b) => b.count - a.count),
      places: grouped.places,
      days: grouped.days.map((day) => ({ ...day, suggested_location_id: suggest(day.date) })),
      stops: {
        new: tally('new'), already_logged: tally('already_logged'), different: tally('different'),
        needs_location: grouped.needs_location, left_out: grouped.left_out,
      },
      items: items.reverse().slice(0, SHOWN_ITEMS),
      from: dates[0] ?? null,
      to: dates.at(-1) ?? null,
      cards: {
        available: kind === 'transactions' && columns.card_digits !== undefined,
        visits: cardRows.length, new_visits: newVisits.length, distinct: new Set(cardRows.map((v) => v.customer_key)).size,
      },
    };
  }

  /** The only location, or the one the truck is most often at on that weekday. A guess for the owner to confirm. */
  async function suggester(vendorId: string, places: Location[]): Promise<(date: string) => string | null> {
    const open = places.filter((l) => l.active);
    if (open.length === 1) return () => open[0]!.id;
    const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
    const tally = new Map<string, number>();
    for (const s of await db.select({ date: stops.date, location_id: stops.location_id }).from(stops).where(eq(stops.vendor_id, vendorId))) {
      if (!open.some((l) => l.id === s.location_id)) continue;
      const key = `${weekday(s.date)} ${s.location_id}`;
      tally.set(key, (tally.get(key) ?? 0) + 1);
    }
    // Least frequent first, so the most frequent one for a weekday is written last.
    const usual = new Map([...tally].sort((a, b) => a[1] - b[1]).map(([key]) => [Number(key[0]), key.slice(2)]));
    return (date) => usual.get(weekday(date)) ?? null;
  }

  /** Runs after the answer is sent: a year of stops would keep the owner waiting. A stop that fails stays blank. */
  async function fillWeather(vendor: Vendor, rows: Row[]) {
    const where = new Map((await db.select().from(locations).where(eq(locations.vendor_id, vendor.id))).map((l) => [l.id, l]));
    const queue = rows.filter((r) => !r.weather_source && !r.cancelled);
    await Promise.all(Array.from({ length: WEATHER_AT_ONCE }, async () => {
      for (let row = queue.shift(); row; row = queue.shift()) {
        // Asked for each stop: the owner can switch weather off, or delete the account, while this runs.
        if (!(await privacyOf(db, vendor.owner_id)).weather_lookup) return;
        const location = where.get(row.location_id)!;
        const found = await lookupWeather(deps, {
          ownerId: vendor.owner_id, lat: location.lat, lng: location.lng, date: row.date, timezone: vendor.timezone,
          start: row.start_time ?? null, end: row.end_time ?? null,
        });
        // Only if nobody has given or changed anything in the meantime.
        if (found) await db.update(stops).set(found).where(and(eq(stops.id, row.id!), isNull(stops.weather_source), eq(stops.date, row.date), eq(stops.location_id, row.location_id)));
      }
    }));
  }

  return new Hono()
    .post('/preview', async (c) => {
      const { vendor, input } = await request(c);
      return c.json(await preview(await plan(db, vendor, input)));
    })
    .post('/commit', async (c) => {
      const { vendor, input } = await request(c);
      // Planning and saving are one transaction, one commit at a time per vendor, so a retry or a
      // double tap sees what the first one saved. It is all or nothing.
      const done = await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${vendor.id}))`);
        const planned = await plan(tx, vendor, input);
        const { reading, fresh, newVisits, save_cards } = planned;
        if (reading.missing.length) {
          throw invalid({ columns: `Choose the column for: ${reading.missing.join(', ')}.` });
        }
        const saving = save_cards ? newVisits : [];
        for (const rows of chunks(fresh)) await tx.insert(stops).values(rows);
        // Two orders in one file can carry the same id.
        for (const rows of chunks(saving)) await tx.insert(visits).values(rows).onConflictDoNothing();
        return { planned, saved: saving.length };
      });
      const { fresh } = done.planned;
      // The suggestions read the stops just saved, outside the finished transaction.
      const answer = await preview(done.planned);
      if (deps.weather) {
        const filling = fillWeather(vendor, fresh).catch((error: unknown) => {
          console.warn('Weather for an import was not filled:', error instanceof Error ? error.name : 'unknown error');
        });
        deps.background?.(filling);
      }
      return c.json({ ...answer, created: fresh.length, saved_visits: done.saved });
    });
}
