// What-ifs: the words and formats behind plans and results. No UI here.
import { regularsChange, type ModelStatus, type Range, type Result, type Scenario, type ScheduleSlot, type Weekday } from '@regulars/contracts';
import { formatTime } from './dates.ts';
import { formatCount, formatMoney } from './money.ts';
import { plural } from './words.ts';

export const WEEKDAY_NAMES: Record<Weekday, string> = {
  Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday',
};
export const slotKey = (s: Pick<ScheduleSlot, 'truck_id' | 'location_id' | 'weekday'>) => [s.truck_id, s.location_id, s.weekday].join('|');
/** How often a stop really happens, when it is not every week. */
export const oftenText = (share: number) => (share >= 0.85 ? null : `about ${Math.max(1, Math.round(share * 10))} in 10 weeks`);

/** The server writes times as 16:00. Shows them the way the owner's device does. */
export const localTimes = (text: string) => text.replace(/\b([01]\d|2[0-3]):[0-5]\d\b/g, (time) => formatTime(time));

/** Turns fields["changes.0"] and fields["changes.0.percent"] into a message per change. */
export function errorsByChange(fields: Record<string, string> | undefined): Record<number, string> {
  const found: Record<number, string> = {};
  for (const [path, message] of Object.entries(fields ?? {})) {
    const at = /^changes\.(\d+)/.exec(path);
    if (at) found[Number(at[1])] ??= message;
  }
  return found;
}

// Results

export type Format = (n: number) => string;
/** Whole currency units. The model is nowhere near accurate to the cent. */
export const moneyFormat = (currency: string, signed = false): Format => (cents) => formatMoney(Math.round(cents / 100) * 100, currency, signed);
export const countFormat = (signed = false): Format => (n) => formatCount(Math.round(n), signed);
export const shareFormat: Format = (n) => `${Math.round(n * 100)}%`;

export const rangeText = (r: Range, format: Format) => (format(r.p10) === format(r.p90) ? `About ${format(r.p50)}` : `${format(r.p10)} to ${format(r.p90)}`);

/** Says which way it leans without hiding that it may go the other way. */
export function verdict({ p10, p90 }: Range, what: string): string {
  if (p10 === 0 && p90 === 0) return `This change makes no difference to ${what}.`;
  if (p10 >= 0) return `${what[0]!.toUpperCase()}${what.slice(1)} would likely go up.`;
  if (p90 <= 0) return `${what[0]!.toUpperCase()}${what.slice(1)} would likely go down.`;
  return `${what[0]!.toUpperCase()}${what.slice(1)} could go either way.`;
}

/** How many regulars a plan keeps, next to changing nothing. */
export function regularsText(delta: Range): string {
  const change = regularsChange(delta);
  return change ? `${change.range[0]!.toUpperCase()}${change.range.slice(1)} in 100` : 'About the same';
}

/** Sales up on fewer orders looks like a mistake unless the page says how. */
export const fewerButBigger = (sales: Range | null, orders: Range | null) => Boolean(sales && orders && sales.p50 > 0 && Math.round(orders.p50) < 0);

/** A place whose range crosses zero only probably gains or loses. */
export function effectText(effect: Result['by_location'][number]['effect'], change: Range | null) {
  if (effect === 'unchanged') return 'About the same';
  const sure = !change || change.p10 >= 0 || change.p90 <= 0;
  return effect === 'gains' ? (sure ? 'Gains' : 'Probably gains') : sure ? 'Loses' : 'Probably loses';
}

/** The model's record on the owner's own past weeks, in plain words. Null when it could not be tested. */
export function accuracyText(c: Result['calibration']): string[] {
  if (c.mape_revenue === null) return ['There weren’t enough past weeks to test the model’s weekly sales against.'];
  const lines = [`Over your last ${plural(c.holdout_weeks, 'week')}, this model was off by about ${shareFormat(c.mape_revenue)} on average.`];
  if (c.coverage_p10_p90 !== null) {
    lines.push(`Actual results fell inside the predicted range ${Math.round(c.coverage_p10_p90 * c.holdout_weeks)} out of ${plural(c.holdout_weeks, 'week')}.`);
    if (c.coverage_p10_p90 < 0.6) lines.push('That is fewer than we aim for, so treat these ranges as too narrow.');
  }
  if (c.bias !== null && Math.abs(c.bias) >= 0.05) lines.push(`It tends to guess too ${c.bias > 0 ? 'high' : 'low'}.`);
  return lines;
}

export const isGoing = (s: Pick<Scenario, 'status'>) => s.status === 'queued' || s.status === 'running';

export const isLearning = (m: Pick<ModelStatus, 'data_state' | 'missing'>) => m.data_state === 'learning' || m.missing.stops > 0 || m.missing.weeks > 0;

export function missingText({ stops, weeks }: { stops: number; weeks: number }) {
  if (stops && weeks) return `Log ${plural(stops, 'more stop')}, over at least ${plural(weeks, 'more week')}, to unlock forecasts.`;
  return stops ? `Log ${plural(stops, 'more stop')} to unlock forecasts.` : `Keep logging. Forecasts need stops from ${plural(weeks, 'more week')}.`;
}

// Rain

const RAIN = [['1', 'Any real rain'], ['5', 'A steady shower'], ['10', 'A wet day'], ['20', 'A downpour']] as const;
const rainAmount = (mm: number, inches: boolean) => (inches ? `${(mm / 25.4).toFixed(2).replace(/0$/, '')} in` : `${mm} mm`);
export function rainOptions(inches: boolean, current: string) {
  const options = RAIN.map(([value, label]) => ({ value: value as string, label: `${label}, over ${rainAmount(Number(value), inches)}` }));
  return !current || options.some((o) => o.value === current) ? options : [...options, { value: current, label: `Over ${rainAmount(Number(current), inches)}` }];
}
