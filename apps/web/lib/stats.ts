// What the owner's own log says, for the map, the charts and the sales page. Counted on the device, so it
// works offline. Nothing here is a forecast: those come from the server.
import type { Location, Stop, Weekday } from '@regulars/contracts';
import { addDays, daysBetween, weekStart } from './dates.ts';

export const WEEKDAY_ORDER: Weekday[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const weekdayOf = (date: string): Weekday => WEEKDAY_ORDER[daysBetween(weekStart(date), date)]!;

/** Stops that happened and have a sales figure, oldest first. */
export const served = <S extends Stop>(stops: S[]): S[] =>
  stops.filter((s) => !s.cancelled && s.gross_sales_cents !== null).sort((a, b) => a.date.localeCompare(b.date) || (a.start_time ?? '').localeCompare(b.start_time ?? ''));

export const salesOf = (stops: Stop[]) => stops.reduce((n, s) => n + (s.gross_sales_cents ?? 0), 0);
export const ordersOf = (stops: Stop[]) => stops.reduce((n, s) => n + (s.transactions_count ?? 0), 0);

/** Each gives null when there is nothing to count, never zero. */
export const METRICS = {
  average: { label: 'Sales per stop', money: true, of: (stops: Stop[]) => (stops.length ? salesOf(stops) / stops.length : null) },
  total: { label: 'Total sales', money: true, of: (stops: Stop[]) => (stops.length ? salesOf(stops) : null) },
  orders: {
    label: 'Orders per stop', money: false,
    of: (stops: Stop[]) => { const counted = stops.filter((s) => s.transactions_count !== null); return counted.length ? ordersOf(counted) / counted.length : null; },
  },
  stops: { label: 'Number of stops', money: false, of: (stops: Stop[]) => (stops.length ? stops.length : null) },
} as const;
export type Metric = keyof typeof METRICS;

/** Sales per order, only from stops that have both. */
export function averageOrder(stops: Stop[]): number | null {
  const counted = stops.filter((s) => s.transactions_count);
  return counted.length ? salesOf(counted) / ordersOf(counted) : null;
}

export const isWet = ({ weather: w }: Pick<Stop, 'weather'>) => w.condition === 'rain' || w.condition === 'snow' || w.condition === 'storm' || (w.precip_mm ?? 0) >= 1;
export const hasWeather = ({ weather: w }: Pick<Stop, 'weather'>) => w.condition !== null || w.precip_mm !== null;

/** Every Monday from the first stop to this week, the newest `most` of them and at least `least`. */
export function weeksOf(stops: Stop[], today: string, most = 52, least = 8): string[] {
  const last = weekStart(today);
  const first = stops.reduce((min, s) => (s.date < min ? s.date : min), today);
  const count = Math.min(most, Math.max(least, daysBetween(weekStart(first), last) / 7 + 1));
  return Array.from({ length: count }, (_, i) => addDays(last, (i - count + 1) * 7));
}

/** The weekdays the owner usually works, from the last 8 weeks: at least a third of them. */
export function usualDays(stops: Stop[], today: string): Weekday[] {
  const from = addDays(weekStart(today), -56);
  const recent = served(stops).filter((s) => s.date >= from && s.date < weekStart(today));
  const weeks = new Set(recent.map((s) => weekStart(s.date))).size;
  return WEEKDAY_ORDER.filter((d) => weeks > 0 && new Set(recent.filter((s) => weekdayOf(s.date) === d).map((s) => s.date)).size >= weeks / 3);
}

/** Weekdays with any stop at all, in order. */
export const workedDays = (stops: Stop[]) => { const seen = new Set(stops.map((s) => weekdayOf(s.date))); return WEEKDAY_ORDER.filter((d) => seen.has(d)); };

export type WeekDay = { date: string; weekday: Weekday; stops: Stop[]; state: 'done' | 'missing' | 'today' | 'ahead' };
/** This week as the home screen shows it: days with a stop, the usual days, and always today. */
export function thisWeek(stops: Stop[], today: string): WeekDay[] {
  const monday = weekStart(today), usual = usualDays(stops, today);
  return WEEKDAY_ORDER.map((weekday, i) => {
    const date = addDays(monday, i);
    const here = stops.filter((s) => s.date === date);
    return { date, weekday, stops: here, state: here.length ? 'done' as const : date === today ? 'today' as const : date < today ? 'missing' as const : 'ahead' as const };
  }).filter((d) => d.stops.length > 0 || d.state === 'today' || usual.includes(d.weekday));
}

/** The stops since `from`, and those on the same days 8 weeks earlier. `latest` is the newest log, so a week that
 * is still running is set against the same part of a week, not against a whole one. */
export const eightWeekPair = <S extends Stop>(stops: S[], from: string, latest: string) => ({
  recent: stops.filter((s) => s.date >= from),
  before: stops.filter((s) => s.date >= addDays(from, -56) && s.date <= addDays(latest, -56)),
});

/** The change from one figure to another, in whole percent. Null when there is nothing to compare with. */
export const percentChange = (now: number | null, before: number | null) => (now === null || !before ? null : Math.round((now / before - 1) * 100));

/** Axis steps at round numbers: at most `lines` of them above zero. */
export function axis(max: number, lines = 4): { top: number; step: number } {
  const size = 10 ** Math.floor(Math.log10(Math.max(max, 1) / lines));
  const step = [1, 2, 2.5, 5, 10, 20].map((n) => n * size).find((s) => max / s <= lines)!;
  return { step, top: Math.max(1, Math.ceil(max / step)) * step };
}

/** 0 to 1 onto the orange scale, from the palest to the darkest. It skips a narrow band where neither ink nor white can be read. */
export function heat(share: number): { background: string; color: string } {
  const [a, b, c] = [[253, 236, 227], [240, 150, 116], [184, 48, 8]] as const;
  const f = share > 0.77 && share < 0.86 ? (share < 0.815 ? 0.77 : 0.86) : Math.min(1, Math.max(0, share));
  const [from, to, t] = f < 0.5 ? [a, b, f * 2] : [b, c, f * 2 - 1];
  return { background: `rgb(${from.map((v, i) => Math.round(v + (to[i]! - v) * t)).join(' ')})`, color: f >= 0.86 ? '#fff' : 'var(--ink)' };
}

export const onMap = (l: Pick<Location, 'lat' | 'lng'>): l is { lat: number; lng: number } => l.lat !== null && l.lng !== null;
