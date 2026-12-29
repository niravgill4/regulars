import type { Location, Stop } from '@regulars/contracts';
import { addDays, daysBetween, weekStart } from './dates.ts';

export type Totals = { revenue: number; stops: number; orders: number; stopsWithoutOrders: number };

const total = (stops: Stop[]): Totals => {
  const served = stops.filter((s) => !s.cancelled);
  return {
    revenue: served.reduce((n, s) => n + (s.gross_sales_cents ?? 0), 0),
    stops: served.length,
    orders: served.reduce((n, s) => n + (s.transactions_count ?? 0), 0),
    stopsWithoutOrders: served.filter((s) => s.transactions_count === null).length,
  };
};

/** This week so far against the same days of last week, so a Tuesday is not compared with a full week. Today counts once it is logged. */
export function weekSummary(stops: Stop[], now: string) {
  const monday = weekStart(now);
  const today = stops.some((s) => s.date === now) ? now : addDays(now, -1);
  const between = (from: string, to: string) => total(stops.filter((s) => s.date >= from && s.date <= to));
  return { now: between(monday, today), before: between(addDays(monday, -7), addDays(today, -7)) };
}

export const NEEDED = { stops: 20, weeks: 8 };
export type ModelStatus = { state: 'learning'; stopsLeft: number; weeksLeft: number; stops: number; weeks: number } | { state: 'enough' };

/**
 * Part 6.3's first row, from the owner's own log. The Basic, Ready and Stale labels come from the forecast
 * engine's calibration record, so they are not guessed here.
 */
export function modelStatus(stops: Stop[]): ModelStatus {
  const served = stops.filter((s) => !s.cancelled);
  const weeks = new Set(served.map((s) => weekStart(s.date))).size;
  const stopsLeft = Math.max(0, NEEDED.stops - served.length);
  const weeksLeft = Math.max(0, NEEDED.weeks - weeks);
  return stopsLeft || weeksLeft ? { state: 'learning', stopsLeft, weeksLeft, stops: served.length, weeks } : { state: 'enough' };
}

export const lastStopDate = (stops: Stop[]) => stops[0]?.date ?? null;

/** Ask about a missed day once per gap, on one day only. Returns the last logged date the gap follows. */
export function gapToAsk(stops: Stop[], today: string, asked: { after: string; on: string; done: boolean } | null): string | null {
  const last = lastStopDate(stops);
  if (!last || daysBetween(last, today) < 2) return null;
  if (asked?.after === last && (asked.done || asked.on !== today)) return null;
  return last;
}

/** Most recently used first, then the ones never used. */
export function recentLocations(locations: Location[], stops: Stop[]) {
  const rank = new Map<string, number>();
  stops.forEach((s, i) => { if (!rank.has(s.location_id)) rank.set(s.location_id, i); });
  return locations.filter((l) => l.active).sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity) || a.name.localeCompare(b.name));
}
