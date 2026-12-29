// The week board: today's schedule with the owner's changes on it, and the way from there to the changes
// the forecast service understands. No UI here.
import type { Location, ScenarioChange, ScheduleSlot, Weekday } from '@regulars/contracts';
import { formatHours } from './dates.ts';
import { slotKey, WEEKDAY_NAMES } from './scenarios.ts';
import { WEEKDAY_ORDER } from './stats.ts';

/**
 * One stop on the board. `was` holds what it is in today's schedule, most frequent first: often one place, or
 * several that take turns at the same hours. It is empty for a new stop.
 */
export type Card = { key: string; was: ScheduleSlot[]; weekday: Weekday; truck: string; location: string; start: string; end: string; off: boolean; set: boolean };
export type Plan = { cards: Card[]; percent: number; rain: number | null };
export const MAX_CHANGES = 40;

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
/** A truck can't be in two places at once, so stops at the same hours of a weekday must be taking turns. */
function overlap(a: ScheduleSlot, b: ScheduleSlot) {
  if (!a.start_time || !a.end_time || !b.start_time || !b.end_time) return true;
  const span = (s: ScheduleSlot) => { const from = minutes(s.start_time!), to = minutes(s.end_time!); return [from, to > from ? to : to + 1440] as const; };
  const [x, y] = [span(a), span(b)];
  return x[0] < y[1] && y[0] < x[1];
}

const cardOf = (was: ScheduleSlot[]): Card => {
  const [main] = was as [ScheduleSlot];
  return { key: slotKey(main), was, weekday: main.weekday, truck: main.truck_id, location: main.location_id, start: main.start_time ?? '', end: main.end_time ?? '', off: false, set: false };
};
export function planOf(slots: ScheduleSlot[]): Plan {
  const groups: ScheduleSlot[][] = [], seen = new Set<string>();
  for (const s of [...slots].sort((a, b) => b.share - a.share)) {
    if (seen.has(slotKey(s))) continue;
    seen.add(slotKey(s));
    const group = groups.find(([main]) => main!.weekday === s.weekday && main!.truck_id === s.truck_id && overlap(main!, s));
    if (group) group.push(s); else groups.push([s]);
  }
  return { cards: groups.map(cardOf), percent: 0, rain: null };
}

const main = (c: Card) => c.was[0];
export const moved = (c: Card) => c.set && main(c) !== undefined && c.location !== main(c)!.location_id;
export const rehoured = (c: Card) => c.set && main(c) !== undefined && (c.start !== (main(c)!.start_time ?? '') || c.end !== (main(c)!.end_time ?? ''));
export const takesTurns = (c: Card) => c.was.length > 1;
/** With turns, picking the usual place is a change too: it means every week. */
export const changed = (c: Card) => !c.was.length || c.off || moved(c) || rehoured(c) || (c.set && takesTurns(c));

type Hours = Pick<Location, 'id' | 'typical_start' | 'typical_end'>;
const newCard = (weekday: Weekday, location: string, truck: string, start: string, end: string): Card => ({ key: crypto.randomUUID(), was: [], weekday, truck, location, start, end, off: false, set: true });
/** A new stop, at the place's usual hours or a common lunch service. */
export const addCard = (plan: Plan, weekday: Weekday, location: Hours, truck: string): Plan =>
  ({ ...plan, cards: [...plan.cards, newCard(weekday, location.id, truck, location.typical_start ?? '11:00', location.typical_end ?? '14:00')] });

const swap = (plan: Plan, key: string, next: (c: Card) => Card[]): Plan => ({ ...plan, cards: plan.cards.flatMap((c) => (c.key === key ? next(c) : [c])) });
export const editCard = (plan: Plan, key: string, part: Partial<Pick<Card, 'location' | 'start' | 'end' | 'truck'>>): Plan => swap(plan, key, (c) => [{ ...c, ...part, off: false, set: true }]);
export const removeCard = (plan: Plan, key: string): Plan => swap(plan, key, (c) => (c.was.length ? [{ ...cardOf(c.was), off: true }] : []));
export const restoreCard = (plan: Plan, key: string): Plan => swap(plan, key, (c) => [c.was.length ? cardOf(c.was) : c]);

/** Sends a stop to another place. Hours follow the place only where this truck has kept them there on that day before. */
export function sendTo(plan: Plan, key: string, location: string): Plan {
  return swap(plan, key, (c) => {
    const before = c.was.find((s) => s.location_id === location);
    return [{ ...c, location, off: false, set: true, ...(before && takesTurns(c) ? { start: before.start_time ?? '', end: before.end_time ?? '' } : {}) }];
  });
}
/** A place dropped on a day takes over the only stop there, or becomes an extra stop when there are none or several. */
export function dropPlace(plan: Plan, weekday: Weekday, location: Hours, truck: string): Plan {
  const there = plan.cards.filter((c) => c.weekday === weekday);
  if (there.some((c) => c.location === location.id && !c.off && (c.set || !takesTurns(c)))) return plan;
  return there.length === 1 ? sendTo(plan, there[0]!.key, location.id) : addCard(plan, weekday, location, truck);
}

/** The changes in the order they are applied, and which card each belongs to (null for prices and rain). */
export function toChanges(plan: Plan, manyTrucks: boolean): { changes: ScenarioChange[]; keys: (string | null)[] } {
  const changes: ScenarioChange[] = [], keys: (string | null)[] = [];
  const put = (key: string | null, change: ScenarioChange) => { changes.push(change); keys.push(key); };
  const on = (c: Card) => ({ weekday: c.weekday, ...(manyTrucks ? { truck_id: c.truck } : {}) });
  const replaced = (c: Card) => c.set && takesTurns(c);
  // Freed days first, so a stop that takes their place doesn't clash with them.
  for (const c of plan.cards) if (c.off || replaced(c)) for (const s of c.was) put(c.key, { type: 'drop_stop', location_id: s.location_id, ...on(c) });
  for (const c of plan.cards) {
    if (c.off || replaced(c) || !c.was.length) continue;
    if (moved(c)) put(c.key, { type: 'move_stop', from_location: main(c)!.location_id, to_location: c.location, ...on(c) });
    if (rehoured(c)) put(c.key, { type: 'change_hours', location_id: c.location, start: c.start, end: c.end, ...on(c) });
  }
  for (const c of plan.cards) if (!c.off && (replaced(c) || !c.was.length)) put(c.key, { type: 'add_stop', location_id: c.location, start: c.start, end: c.end, ...on(c) });
  if (plan.percent) put(null, { type: 'change_prices', percent: plan.percent });
  if (plan.rain !== null) put(null, { type: 'skip_weather_days', threshold_mm: plan.rain });
  return { changes, keys };
}

/** Puts a saved plan back on the board. `lost` counts changes to stops that are no longer on the schedule. */
export function applyChanges(slots: ScheduleSlot[], changes: ScenarioChange[], trucks: { id: string }[]): { plan: Plan; lost: number } {
  let plan = planOf(slots), lost = 0;
  const same = (c: Card, weekday: Weekday, truck?: string) => c.weekday === weekday && (!truck || c.truck === truck);
  const dropped = new Map<string, Set<string>>();
  for (const c of changes) {
    if (c.type !== 'drop_stop') continue;
    const card = plan.cards.find((x) => same(x, c.weekday, c.truck_id) && x.was.some((s) => s.location_id === c.location_id));
    if (card) dropped.set(card.key, (dropped.get(card.key) ?? new Set()).add(c.location_id)); else lost++;
  }
  for (const [key, places] of dropped) {
    const card = plan.cards.find((c) => c.key === key)!;
    // Dropping only some of the places that take turns has no card of its own.
    if (places.size === card.was.length) plan = removeCard(plan, key); else lost += places.size;
  }
  for (const c of changes) {
    if (c.type === 'change_prices') plan = { ...plan, percent: c.percent };
    else if (c.type === 'skip_weather_days') plan = { ...plan, rain: c.threshold_mm };
    else if (c.type === 'add_stop') {
      const replaces = plan.cards.find((x) => x.off && takesTurns(x) && same(x, c.weekday, c.truck_id));
      if (replaces) plan = editCard(plan, replaces.key, { location: c.location_id, start: c.start, end: c.end });
      else plan = { ...plan, cards: [...plan.cards, newCard(c.weekday, c.location_id, c.truck_id ?? trucks[0]?.id ?? '', c.start, c.end)] };
    } else if (c.type !== 'drop_stop') {
      const from = c.type === 'move_stop' ? c.from_location : c.location_id;
      const card = plan.cards.find((x) => !x.off && x.was.length === 1 && x.location === from && same(x, c.weekday, c.truck_id));
      if (!card) lost++;
      else plan = editCard(plan, card.key, c.type === 'move_stop' ? { location: c.to_location } : { start: c.start, end: c.end });
    }
  }
  return { plan, lost };
}

/** The plan in words, a line per change the owner made. The first one also names it. */
export function planLines(plan: Plan, locations: Pick<Location, 'id' | 'name'>[]): string[] {
  const place = (id: string) => locations.find((l) => l.id === id)?.name ?? 'another place';
  const days = plan.cards.filter(changed).sort((a, b) => WEEKDAY_ORDER.indexOf(a.weekday) - WEEKDAY_ORDER.indexOf(b.weekday)).map((c) => {
    const day = WEEKDAY_NAMES[c.weekday], hours = c.start && c.end ? `, ${formatHours(c.start, c.end)}` : '';
    if (c.off) return `${day} off, not at ${place(c.location)}`;
    if (!c.was.length) return `Extra stop on ${day} at ${place(c.location)}${hours}`;
    if (c.location === main(c)!.location_id) return rehoured(c) ? `${day} at ${place(c.location)}${hours}` : `Every ${day} at ${place(c.location)}`;
    return `${takesTurns(c) ? 'Every ' : ''}${day} at ${place(c.location)}${rehoured(c) ? hours : ''}`;
  });
  return [...days, ...(plan.percent ? [`Prices ${plan.percent > 0 ? 'up' : 'down'} ${Math.abs(plan.percent)}%`] : []), ...(plan.rain === null ? [] : ['Stay home on rainy days'])];
}
export function planName(lines: string[]): string {
  const more = lines.length > 1 ? ` and ${lines.length - 1} more` : '';
  return (lines[0] ?? 'Plan').slice(0, 120 - more.length) + more;
}

/** What the owner has to fix before the service is asked, per card. */
export function cardErrors(plan: Plan): Record<string, string> {
  return Object.fromEntries(plan.cards.flatMap((c) => {
    const sendsHours = !c.off && changed(c) && (c.was.length !== 1 || rehoured(c));
    if (!sendsHours) return [];
    if (!c.start || !c.end) return [[c.key, 'Add a start and an end time.']];
    return c.start === c.end ? [[c.key, 'The end has to be different from the start.']] : [];
  }));
}

/** Price changes the service accepts. Null when it isn't a number it can test. */
export function readPercent(text: string): number | null {
  const n = Number(text.trim().replace(',', '.').replace('−', '-').replace(/%$/, ''));
  return text.trim() && Number.isFinite(n) && n >= -50 && n <= 100 ? Math.round(n * 10) / 10 : null;
}

export const boardDays = (plan: Plan) => WEEKDAY_ORDER.map((weekday) => ({ weekday, cards: plan.cards.filter((c) => c.weekday === weekday).sort((a, b) => a.start.localeCompare(b.start)) }));
