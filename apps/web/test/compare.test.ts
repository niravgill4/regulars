import { expect, test } from 'vitest';
import type { Range, Result, Scenario, ScenarioChange, ScheduleSlot } from '@regulars/contracts';
import { compareFrom, compareWeeks, pickPlans, spread, standing, uneven } from '../lib/compare.ts';

const r = (p10: number, p50: number, p90: number): Range => ({ p10: p10 * 100, p50: p50 * 100, p90: p90 * 100 });
const s = (id: string, status: Scenario['status'] = 'done') => ({ id, status }) as Scenario;
const five = [s('a'), s('b', 'draft'), s('c'), s('d'), s('e')];

test('without a choice, the newest three with results', () => expect(pickPlans(null, five).ids).toEqual(['a', 'c', 'd']));
test('a choice keeps its order, drops repeats and deleted plans, and stops at three', () => {
  expect(pickPlans('e,b,e,x', five)).toEqual({ ids: ['e', 'b'], gone: 1 });
  expect(pickPlans('a,b,c,d', five).ids).toEqual(['a', 'b', 'c']);
  expect(pickPlans('', five).ids).toEqual([]);
});
test('from one plan, next to the newest others', () => expect(compareFrom('d', five)).toBe('/planner/compare?with=d,a,c'));

test('says which plan leads only as strongly as the ranges allow', () => {
  const plan = (name: string, sales: Range | null) => ({ name, sales });
  expect(standing([plan('A', r(1, 2, 3))])).toBeNull();
  expect(standing([plan('A', r(1, 2, 3)), plan('B', null)])).toBeNull();
  expect(standing([plan('A', r(-50, -20, 10)), plan('B', r(-9, 0, 9))])).toMatch(/^None of these/);
  expect(standing([plan('A', r(0, 20, 50)), plan('B', r(100, 200, 300))])).toBe('“B” comes out ahead. Even the low end of its change in sales is above the high end of the other.');
  expect(standing([plan('A', r(0, 20, 150)), plan('B', r(100, 200, 300))])).toMatch(/overlaps with “A”/);
  expect(standing([plan('A', r(0, 20, 150)), plan('B', r(100, 200, 300)), plan('C', r(100, 190, 300))])).toMatch(/overlaps with the others/);
  expect(standing([plan('A', r(0, 20, 50)), plan('B', r(100, 200, 300)), plan('C', r(100, 190, 300))])).toMatch(/overlaps with “C”/);
  expect(standing([plan('A', r(0, 20, 50)), plan('B', r(5, 20, 30))])).toBe('“A” and “B” come out about even.');
});

test('runs that saw a different week now are not even', () => {
  const run = (sales: Range | null) => ({ baseline: { weekly: { revenue_cents: sales } } }) as Result;
  expect(uneven([])).toBe(false);
  expect(uneven([run(r(1, 2, 3)), run(r(1, 2, 3))])).toBe(false);
  expect(uneven([run(r(1, 2, 3)), run(r(1, 5, 9))])).toBe(true);
  expect(uneven([run(null), run(null)])).toBe(false);
});

test('only the days some plan changes, with every plan’s stops on them', () => {
  const slot = (location_id: string, weekday: ScheduleSlot['weekday']): ScheduleSlot => ({ truck_id: 't', location_id, weekday, start_time: '17:00', end_time: '21:00', share: 1 });
  const changes: ScenarioChange[][] = [
    [{ type: 'move_stop', from_location: 'brewery', to_location: 'fair', weekday: 'Thu' }],
    [{ type: 'add_stop', location_id: 'fair', weekday: 'Sun', start: '10:00', end: '14:00' }, { type: 'change_prices', percent: 5 }],
    [{ type: 'drop_stop', location_id: 'gone', weekday: 'Mon' }],
  ];
  const week = compareWeeks([slot('brewery', 'Thu'), slot('market', 'Sat')], changes.map((c) => ({ changes: c })), [{ id: 't' }]);
  expect(week.days.map((d) => d.weekday)).toEqual(['Thu', 'Sun']);
  expect(week.days[0]!.plans.map((p) => [p.cards[0]!.location, p.changed])).toEqual([['fair', true], ['brewery', false], ['brewery', false]]);
  expect(week.days[1]!.now).toEqual([]);
  expect([week.prices, week.rain]).toEqual([true, false]);
  expect(week.plans.map((p) => p.lost)).toEqual([0, 0, 1]);
});

test('labels keep their order and their distance, inside the drawing', () => {
  expect(spread([10, 50, 90], 18, 0, 100)).toEqual([10, 50, 90]);
  expect(spread([50, 52, 54], 18, 0, 200)).toEqual([50, 68, 86]);
  expect(spread([90, 92, 94], 18, 0, 100)).toEqual([64, 82, 100]);
});
