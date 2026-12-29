// Plans side by side: which ones to show, what differs between their weeks, and what can honestly be said. No UI here.
import type { Range, Result, Scenario, ScheduleSlot, Weekday } from '@regulars/contracts';
import { applyChanges, boardDays, changed, planOf, type Card, type Plan } from './planner.ts';

export const MOST = 3;

/** The plans named in the address, in that order. Without any, the newest ones with results. `gone` counts deleted ones. */
export function pickPlans(asked: string | null, scenarios: Scenario[]): { ids: string[]; gone: number } {
  if (asked === null) return { ids: scenarios.filter((s) => s.status === 'done').slice(0, MOST).map((s) => s.id), gone: 0 };
  const named = [...new Set(asked.split(',').filter(Boolean))];
  const ids = named.filter((id) => scenarios.some((s) => s.id === id));
  return { ids: ids.slice(0, MOST), gone: named.length - ids.length };
}
export const compareLink = (ids: string[]) => `/planner/compare?with=${ids.join(',')}`;
/** One plan next to the newest other ones with results. */
export const compareFrom = (id: string, scenarios: Scenario[]) =>
  compareLink([id, ...scenarios.filter((s) => s.id !== id && s.status === 'done').map((s) => s.id)].slice(0, MOST));

const dollars = (cents: number) => Math.round(cents / 100);

/** What the plans' sales say about each other. The ranges come from separate runs, so an overlap is never called a win. */
export function standing(plans: { name: string; sales: Range | null }[]): string | null {
  const known = plans.flatMap((p) => (p.sales ? [{ name: `“${p.name}”`, sales: p.sales }] : [])).sort((a, b) => b.sales.p50 - a.sales.p50);
  const [first, second, ...rest] = known;
  if (!first || !second) return null;
  if (dollars(first.sales.p50) <= 0) return 'None of these is likely to beat the week you have now.';
  if (dollars(first.sales.p50) === dollars(second.sales.p50)) return `${first.name} and ${second.name} come out about even.`;
  if (first.sales.p10 > Math.max(second.sales.p90, ...rest.map((p) => p.sales.p90))) return `${first.name} comes out ahead. Even the low end of its change in sales is above the high end of the other${rest.length ? 's' : ''}.`;
  const close = [second, ...rest].filter((p) => p.sales.p90 >= first.sales.p10);
  return `${first.name} has the highest most likely sales, but its range overlaps with ${close.length > 1 ? 'the others' : close[0]!.name}, so it could still come out behind.`;
}

const same = (a: Range | null, b: Range | null) => (!a || !b ? a === b : (['p10', 'p50', 'p90'] as const).every((k) => dollars(a[k]) === dollars(b[k])));
/** Every run also simulates today's week. When those differ, the runs knew different things and can't be compared evenly. */
export const uneven = (results: Result[]) => results.some((r) => !same(r.baseline.weekly.revenue_cents, results[0]!.baseline.weekly.revenue_cents));

export type WeekCompared = {
  plans: { plan: Plan; lost: number }[];
  /** Only the days that at least one plan changes. */
  days: { weekday: Weekday; now: Card[]; plans: { cards: Card[]; changed: boolean }[] }[];
  prices: boolean;
  rain: boolean;
};
export function compareWeeks(slots: ScheduleSlot[], scenarios: Pick<Scenario, 'changes'>[], trucks: { id: string }[]): WeekCompared {
  const plans = scenarios.map((s) => applyChanges(slots, s.changes, trucks));
  const now = boardDays(planOf(slots)), boards = plans.map((p) => boardDays(p.plan));
  return {
    plans,
    days: now.map(({ weekday, cards }, i) => ({ weekday, now: cards, plans: boards.map((b) => ({ cards: b[i]!.cards, changed: b[i]!.cards.some(changed) })) })).filter((d) => d.plans.some((p) => p.changed)),
    prices: plans.some((p) => p.plan.percent !== 0),
    rain: plans.some((p) => p.plan.rain !== null),
  };
}

/** Moves labels apart that would cover each other, keeping their order. Positions grow downward. */
export function spread(at: number[], gap: number, low: number, high: number): number[] {
  const out = [...at];
  for (let i = 1; i < out.length; i++) out[i] = Math.max(out[i]!, out[i - 1]! + gap);
  const over = out.at(-1)! - high;
  if (over > 0) for (let i = out.length - 1, limit = high; i >= 0; i--, limit -= gap) out[i] = Math.min(out[i]!, limit);
  return out.map((v) => Math.max(low, v));
}
