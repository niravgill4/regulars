// Putting each sale or logged stop at a location, then making one stop per place and day.
import type { ImportPreview, ImportProblem } from '@regulars/contracts';
import type { LoggedStop, Reading, Sale } from './read.ts';
import { MAX_CENTS } from './values.ts';

export type Assignment = {
  /** The vendor's locations, so names in the file can be matched to them. */
  locations: { id: string; name: string }[];
  places?: Record<string, string>;
  days?: Record<string, string>;
};

/** A sale before this hour belongs to the service that started the evening before. */
const NEW_DAY = '04:00';

export type StopGroup = {
  date: string;
  location_id: string;
  start_time: string | null;
  end_time: string | null;
  gross_sales_cents: number | null;
  transactions_count: number | null;
  /** First and last sale, for a stop built from a sales file. */
  first_time: string | null;
  last_time: string | null;
  sold_out_at: string | null;
  cancelled: boolean;
  cancel_reason: LoggedStop['cancel_reason'];
  event_flag: LoggedStop['event_flag'];
  event_note: string | null;
  notes: string | null;
  weather: LoggedStop['weather'];
  /** Orders paid by card. Empty for a logged stop or a file without card digits. */
  card_sales: CardSale[];
  /** The rows the stop came from. The same rows always give the same text, wherever they are put. */
  fingerprint: string;
  /** Lowest row number, for reporting a problem with this stop. */
  row: number;
};

/** `ref` tells one order from another within a stop, the same way each time the rows are read. */
export type CardSale = { ref: string; date: string; time: string | null; cents: number; card: string };

/** One entry per order that had a card, with what it came to after refunds. */
function cardSales(sales: Sale[]): CardSale[] {
  const orders = new Map<string, Omit<CardSale, 'card'> & { card: string | null }>();
  const seen = new Map<string, number>();
  for (const sale of sales) {
    let ref = sale.order;
    if (ref === null) {
      const same = `${sale.date} ${sale.time}|${sale.cents}|${sale.card}`;
      const nth = (seen.get(same) ?? 0) + 1;
      seen.set(same, nth);
      ref = `${same}|${nth}`;
    }
    const order = orders.get(ref) ?? { ref, date: sale.date, time: sale.time, cents: 0, card: null };
    order.cents += sale.cents;
    if (!sale.refund) order.card ??= sale.card;
    orders.set(ref, order);
  }
  return [...orders.values()].filter((o): o is CardSale => o.card !== null && o.cents > 0 && o.cents <= MAX_CENTS);
}

export type Grouped = {
  groups: StopGroup[];
  places: ImportPreview['places'];
  days: Omit<ImportPreview['days'][number], 'suggested_location_id'>[];
  /** Days (per name in the file) still waiting for the owner to say where they were. */
  needs_location: number;
  /** Days the owner chose to leave out. */
  left_out: number;
  problems: ImportProblem[];
};

const key = (text: string) => text.trim().toLowerCase();
/** A name from the file must not reach anything inherited, such as "constructor". */
const own = (map: Record<string, string> | undefined, name: string) => (map && Object.hasOwn(map, name) ? map[name] : undefined);
/** Orders times within one service, where 00:45 comes after 23:30. */
const serviceOrder = (time: string) => (time < NEW_DAY ? `b${time}` : `a${time}`);

function serviceDay(sale: Sale): string {
  if (!sale.time || sale.time >= NEW_DAY) return sale.date;
  return new Date(Date.parse(`${sale.date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
}

export function groupStops(reading: Reading, assignment: Assignment): Grouped {
  const byName = new Map<string, string>();
  for (const l of assignment.locations) {
    byName.set(key(l.name), l.id);
    byName.set(l.id, l.id);
  }
  const places = new Map<string, Grouped['places'][number]>();
  const choiceFor = (tag: string) => {
    let place = places.get(tag);
    if (!place) places.set(tag, (place = { tag, rows: 0, choice: own(assignment.places, tag) ?? byName.get(key(tag)) ?? null }));
    place.rows++;
    return place.choice;
  };

  const days = new Map<string, Grouped['days'][number] & { ids: Set<string> }>();
  const waiting = new Set<string>();
  const leftOut = new Set<string>();

  /** The location id for a row, or null when the row is not going to be imported. */
  function locate(date: string, tag: string | null, sale?: Sale): string | null {
    const choice = tag === null ? 'by_day' : choiceFor(tag);
    if (choice === 'by_day') {
      const picked = own(assignment.days, date) ?? null;
      let day = days.get(date);
      if (!day) days.set(date, (day = { date, sales_cents: 0, orders: 0, first_time: null, last_time: null, choice: picked, ids: new Set() }));
      if (sale) addSale(day, sale);
      if (picked === null) waiting.add(date);
      if (picked === 'skip') leftOut.add(date);
      return picked === 'skip' ? null : picked;
    }
    if (choice === null) waiting.add(`${date}\n${tag}`);
    if (choice === 'skip') leftOut.add(`${date}\n${tag}`);
    return choice === 'skip' ? null : choice;
  }

  function addSale(into: { sales_cents: number; ids: Set<string>; orders: number; first_time: string | null; last_time: string | null }, sale: Sale) {
    into.sales_cents += sale.cents;
    if (!sale.refund) {
      into.ids.add(sale.order ?? `row ${sale.row}`);
      into.orders = into.ids.size;
    }
    const t = sale.time;
    if (t === null || sale.refund) return;
    if (into.first_time === null || serviceOrder(t) < serviceOrder(into.first_time)) into.first_time = t;
    if (into.last_time === null || serviceOrder(t) > serviceOrder(into.last_time)) into.last_time = t;
  }

  const problems: ImportProblem[] = [];
  const groups: StopGroup[] = [];

  if (reading.kind === 'transactions') {
    type Pile = { date: string; location_id: string; sales_cents: number; orders: number; ids: Set<string>; first_time: string | null; last_time: string | null; sales: Sale[]; row: number };
    const piles = new Map<string, Pile>();
    for (const sale of reading.sales) {
      const date = serviceDay(sale);
      const location_id = locate(date, sale.tag, sale);
      if (location_id === null) continue;
      const id = `${date}\n${location_id}`;
      let pile = piles.get(id);
      if (!pile) piles.set(id, (pile = { date, location_id, sales_cents: 0, orders: 0, ids: new Set(), first_time: null, last_time: null, sales: [], row: sale.row }));
      addSale(pile, sale);
      pile.sales.push(sale);
    }
    for (const pile of piles.values()) {
      if (!pile.orders) {
        problems.push({ row: pile.row, kind: 'skipped', reason: 'Only refunds that day, so it is not a stop.' });
        continue;
      }
      if (pile.sales_cents > MAX_CENTS) {
        problems.push({ row: pile.row, kind: 'bad', reason: 'The day adds up to more than a stop can hold.' });
        continue;
      }
      groups.push({
        date: pile.date, location_id: pile.location_id, start_time: null, end_time: null,
        gross_sales_cents: Math.max(0, pile.sales_cents), transactions_count: pile.orders,
        first_time: pile.first_time, last_time: pile.last_time,
        sold_out_at: null, cancelled: false, cancel_reason: null, event_flag: 'none', event_note: null, notes: null, weather: {},
        card_sales: cardSales(pile.sales), fingerprint: pile.sales.map((s) => s.raw).sort().join('\n'), row: pile.row,
      });
    }
  } else {
    for (const { raw, tag, row, ...stop } of reading.stops) {
      const location_id = locate(stop.date, tag);
      // So the owner can tell the days apart when the log does not say where they were.
      const day = days.get(stop.date);
      if (day && (tag === null || own(assignment.places, tag) === 'by_day')) {
        day.sales_cents += stop.gross_sales_cents ?? 0;
        day.orders += stop.transactions_count ?? 0;
      }
      if (location_id === null) continue;
      groups.push({ ...stop, location_id, first_time: null, last_time: null, card_sales: [], fingerprint: raw, row });
    }
  }

  groups.sort((a, b) => a.date.localeCompare(b.date) || a.row - b.row);
  return {
    groups,
    places: [...places.values()],
    days: [...days.values()].map(({ ids: _, ...day }) => day).sort((a, b) => a.date.localeCompare(b.date)),
    needs_location: waiting.size,
    left_out: leftOut.size,
    problems,
  };
}
