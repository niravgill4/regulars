// What-ifs: the rules behind the builder and the words and positions behind the results. No UI here.
import type { Location, ModelStatus, Range, Result, Scenario, ScenarioChange, ScheduleSlot, Truck, Weekday } from '@regulars/contracts';
import { formatTime } from './dates.ts';
import { formatCount, formatMoney } from './money.ts';
import { plural } from './words.ts';

export type ChangeType = ScenarioChange['type'];
export const WEEKDAY_NAMES: Record<Weekday, string> = {
  Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday',
};
const DAYS = Object.keys(WEEKDAY_NAMES) as Weekday[];

/** One change while it is being filled in. Empty fields are fine until the owner presses Next. */
export type Draft = {
  key: string;
  type: ChangeType;
  /** The stop in today's schedule it applies to, as slotKey() gives it. */
  slot: string;
  location: string;
  weekday: Weekday | null;
  truck: string;
  start: string;
  end: string;
  direction: 'up' | 'down';
  percent: string;
  rain: string;
};
export type DraftErrors = Partial<Record<'slot' | 'location' | 'weekday' | 'start' | 'end' | 'percent' | 'rain' | 'whole', string>>;

/** Prices and rain apply to every stop, so there is only ever one of each. */
export const ONCE: ChangeType[] = ['change_prices', 'skip_weather_days'];
/** These change a stop that is already on the schedule. */
export const NEEDS_SLOT: ChangeType[] = ['move_stop', 'drop_stop', 'change_hours'];

export const newDraft = (type: ChangeType, trucks: Truck[] = []): Draft => ({
  key: crypto.randomUUID(), type, slot: '', location: '', weekday: null, truck: trucks.length === 1 ? trucks[0]!.id : '', start: '', end: '', direction: 'up', percent: '', rain: '',
});

export const slotKey = (s: Pick<ScheduleSlot, 'truck_id' | 'location_id' | 'weekday'>) => [s.truck_id, s.location_id, s.weekday].join('|');
export const sortSlots = (slots: ScheduleSlot[]) =>
  [...slots].sort((a, b) => DAYS.indexOf(a.weekday) - DAYS.indexOf(b.weekday) || (a.start_time ?? '').localeCompare(b.start_time ?? ''));

export const hoursText = (start: string | null, end: string | null) => (start && end ? `${formatTime(start)} to ${formatTime(end)}` : null);

/** How often a stop really happens, when it is not every week. */
export const oftenText = (share: number) => (share >= 0.85 ? null : `about ${Math.max(1, Math.round(share * 10))} in 10 weeks`);

/** The server writes times as 16:00. Shows them the way the owner's device does. */
export const localTimes = (text: string) => text.replace(/\b([01]\d|2[0-3]):[0-5]\d\b/g, (time) => formatTime(time));

/** Reads what the owner filled in. Gives either a change to send or what to fix. */
export function toChange(d: Draft, slots: ScheduleSlot[], manyTrucks: boolean): { change: ScenarioChange } | { errors: DraftErrors } {
  const errors: DraftErrors = {};
  const slot = slots.find((s) => slotKey(s) === d.slot);
  if (NEEDS_SLOT.includes(d.type) && !slot) errors.slot = 'Pick a stop.';
  if ((d.type === 'move_stop' || d.type === 'add_stop') && !d.location) errors.location = 'Pick a location.';
  if (d.type === 'add_stop' && !d.weekday) errors.weekday = 'Pick a day.';
  if (d.type === 'add_stop' && manyTrucks && !d.truck) errors.whole = 'Pick which truck goes there.';
  if (d.type === 'add_stop' || d.type === 'change_hours') {
    if (!d.start) errors.start = 'Add a start time.';
    if (!d.end) errors.end = 'Add an end time.';
    if (d.start && d.start === d.end) errors.end = 'The end has to be different from the start.';
  }
  const percent = /^\d{1,3}([.,]\d)?$/.test(d.percent.trim()) ? Number(d.percent.trim().replace(',', '.')) : NaN;
  if (d.type === 'change_prices') {
    if (!(percent > 0)) errors.percent = 'Enter a number like 10.';
    else if (percent > (d.direction === 'up' ? 100 : 50)) errors.percent = d.direction === 'up' ? 'Up to 100% can be tested.' : 'Up to 50% off can be tested.';
  }
  if (d.type === 'skip_weather_days' && !d.rain) errors.rain = 'Pick how much rain keeps you home.';
  if (Object.keys(errors).length) return { errors };

  const { weekday } = slot ?? { weekday: d.weekday! };
  const truck = manyTrucks ? { truck_id: slot?.truck_id ?? d.truck } : {};
  switch (d.type) {
    case 'move_stop': return { change: { type: d.type, from_location: slot!.location_id, to_location: d.location, weekday, ...truck } };
    case 'add_stop': return { change: { type: d.type, location_id: d.location, weekday, start: d.start, end: d.end, ...truck } };
    case 'drop_stop': return { change: { type: d.type, location_id: slot!.location_id, weekday, ...truck } };
    case 'change_hours': return { change: { type: d.type, location_id: slot!.location_id, weekday, start: d.start, end: d.end, ...truck } };
    case 'change_prices': return { change: { type: d.type, percent: d.direction === 'up' ? percent : -percent } };
    case 'skip_weather_days': return { change: { type: d.type, threshold_mm: Number(d.rain) } };
  }
}

/** The other way round, to edit a saved scenario. A stop that left the schedule since comes back empty. */
export function toDraft(c: ScenarioChange, slots: ScheduleSlot[], trucks: Truck[]): Draft {
  const draft = newDraft(c.type, trucks);
  const find = (location: string, weekday: Weekday, truck?: string) => {
    const slot = slots.find((s) => s.location_id === location && s.weekday === weekday && (!truck || s.truck_id === truck));
    return slot ? slotKey(slot) : '';
  };
  switch (c.type) {
    case 'move_stop': return { ...draft, slot: find(c.from_location, c.weekday, c.truck_id), location: c.to_location };
    case 'add_stop': return { ...draft, location: c.location_id, weekday: c.weekday, start: c.start, end: c.end, truck: c.truck_id ?? draft.truck };
    case 'drop_stop': return { ...draft, slot: find(c.location_id, c.weekday, c.truck_id) };
    case 'change_hours': return { ...draft, slot: find(c.location_id, c.weekday, c.truck_id), start: c.start, end: c.end };
    case 'change_prices': return { ...draft, direction: c.percent < 0 ? 'down' : 'up', percent: String(Math.abs(c.percent)) };
    case 'skip_weather_days': return { ...draft, rain: String(c.threshold_mm) };
  }
}

/** A short name the owner can recognize in the list. They can change it. */
export function suggestName(changes: ScenarioChange[], locations: Pick<Location, 'id' | 'name'>[]): string {
  const place = (id: string) => locations.find((l) => l.id === id)?.name ?? 'another place';
  const one = (c: ScenarioChange) => {
    switch (c.type) {
      case 'move_stop': return `Move ${WEEKDAY_NAMES[c.weekday]} to ${place(c.to_location)}`;
      case 'add_stop': return `Add ${WEEKDAY_NAMES[c.weekday]} at ${place(c.location_id)}`;
      case 'drop_stop': return `Drop ${WEEKDAY_NAMES[c.weekday]} at ${place(c.location_id)}`;
      case 'change_hours': return `New ${WEEKDAY_NAMES[c.weekday]} hours at ${place(c.location_id)}`;
      case 'change_prices': return `Prices ${c.percent > 0 ? 'up' : 'down'} ${Math.abs(c.percent)}%`;
      case 'skip_weather_days': return 'Skip rainy days';
    }
  };
  const first = changes[0] ? one(changes[0]) : 'What if';
  const more = changes.length > 1 ? ` and ${changes.length - 1} more` : '';
  return first.slice(0, 120 - more.length) + more;
}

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

/** Where the range, the most likely value and "no change" sit on the bar, in percent of its width. */
export function barPositions({ p10, p50, p90 }: Range) {
  const low = Math.min(0, p10), high = Math.max(0, p90);
  const span = high - low;
  if (!span) return null;
  // Room at both ends, so no mark touches the edge.
  const at = (n: number) => 6 + ((n - low) / span) * 88;
  return { p10: at(p10), p50: at(p50), p90: at(p90), zero: at(0) };
}

/** Says which way it leans without hiding that it may go the other way. */
export function verdict({ p10, p90 }: Range, what: string): string {
  if (p10 === 0 && p90 === 0) return `This change makes no difference to ${what}.`;
  if (p10 >= 0) return `${what[0]!.toUpperCase()}${what.slice(1)} would likely go up.`;
  if (p90 <= 0) return `${what[0]!.toUpperCase()}${what.slice(1)} would likely go down.`;
  return `${what[0]!.toUpperCase()}${what.slice(1)} could go either way.`;
}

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

/** "Move Thursday from A to B. Raise prices by 10%." with the rest counted, for one line in the list. */
export function summaryLine(summary: string[]): string {
  const [first = '', ...rest] = summary.map(localTimes);
  return rest.length ? `${first.replace(/\.$/, '')}, and ${plural(rest.length, 'more change')}` : first.replace(/\.$/, '');
}

export const isLearning = (m: Pick<ModelStatus, 'data_state' | 'missing'>) => m.data_state === 'learning' || m.missing.stops > 0 || m.missing.weeks > 0;

export function missingText({ stops, weeks }: { stops: number; weeks: number }) {
  if (stops && weeks) return `Log ${plural(stops, 'more stop')}, over at least ${plural(weeks, 'more week')}, to unlock forecasts.`;
  return stops ? `Log ${plural(stops, 'more stop')} to unlock forecasts.` : `Keep logging. Forecasts need stops from ${plural(weeks, 'more week')}.`;
}

// Rain

const RAIN = [['1', 'Any real rain'], ['5', 'A steady shower'], ['10', 'A wet day'], ['20', 'A downpour']] as const;
export const rainAmount = (mm: number, inches: boolean) => (inches ? `${(mm / 25.4).toFixed(2).replace(/0$/, '')} in` : `${mm} mm`);
export function rainOptions(inches: boolean, current: string) {
  const options = RAIN.map(([value, label]) => ({ value: value as string, label: `${label}, over ${rainAmount(Number(value), inches)}` }));
  return !current || options.some((o) => o.value === current) ? options : [...options, { value: current, label: `Over ${rainAmount(Number(current), inches)}` }];
}
