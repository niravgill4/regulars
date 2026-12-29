import { expect, test } from 'vitest';
import type { ScenarioChange, ScheduleSlot } from '@regulars/contracts';
import { addCard, applyChanges, cardErrors, dropPlace, editCard, MAX_CHANGES, planLines, planName, planOf, readPercent, removeCard, restoreCard, sendTo, toChanges } from '../lib/planner.ts';

const slot = (location_id: string, weekday: ScheduleSlot['weekday'], start_time = '17:00', end_time = '21:00'): ScheduleSlot => ({ truck_id: 't1', location_id, weekday, start_time, end_time, share: 1 });
const SLOTS = [slot('brewery', 'Thu'), slot('market', 'Sat', '11:00', '15:00')];
const fair = { id: 'fair', typical_start: '10:00', typical_end: '16:00' };
const key = (weekday: string) => planOf(SLOTS).cards.find((c) => c.weekday === weekday)!.key;

test('an untouched board has no changes', () => expect(toChanges(planOf(SLOTS), false).changes).toEqual([]));

test('dropping a place on a day moves its one stop, or adds a stop on a free day', () => {
  let plan = dropPlace(planOf(SLOTS), 'Thu', fair, 't1');
  expect(toChanges(plan, false).changes).toEqual([{ type: 'move_stop', from_location: 'brewery', to_location: 'fair', weekday: 'Thu' }]);
  plan = dropPlace(plan, 'Sun', fair, 't1');
  expect(toChanges(plan, true).changes[1]).toEqual({ type: 'add_stop', location_id: 'fair', weekday: 'Sun', start: '10:00', end: '16:00', truck_id: 't1' });
  expect(dropPlace(plan, 'Sun', fair, 't1')).toBe(plan);
});

test('moving a stop and changing its hours are two changes, the second at the new place', () => {
  const plan = editCard(planOf(SLOTS), key('Thu'), { location: 'fair', start: '16:00' });
  const { changes, keys } = toChanges(plan, false);
  expect(changes.map((c) => c.type)).toEqual(['move_stop', 'change_hours']);
  expect(changes[1]).toMatchObject({ location_id: 'fair', start: '16:00', end: '21:00' });
  expect(keys).toEqual([key('Thu'), key('Thu')]);
});

test('removing takes a new card away but keeps a scheduled one, off, so it can come back', () => {
  let plan = addCard(planOf(SLOTS), 'Sun', fair, 't1');
  plan = removeCard(plan, plan.cards.at(-1)!.key);
  expect(plan.cards).toHaveLength(2);
  plan = removeCard(plan, key('Sat'));
  expect(toChanges(plan, false).changes).toEqual([{ type: 'drop_stop', location_id: 'market', weekday: 'Sat' }]);
  expect(toChanges(restoreCard(plan, key('Sat')), false).changes).toEqual([]);
});

test('a dropped stop comes before the one that takes its time', () => {
  const plan = removeCard(addCard(planOf(SLOTS), 'Sat', fair, 't1'), key('Sat'));
  expect(toChanges(plan, false).changes.map((c) => c.type)).toEqual(['drop_stop', 'add_stop']);
});

test('saved changes come back onto the board and out again the same', () => {
  const changes: ScenarioChange[] = [
    { type: 'drop_stop', location_id: 'market', weekday: 'Sat' }, { type: 'move_stop', from_location: 'brewery', to_location: 'fair', weekday: 'Thu' },
    { type: 'change_hours', location_id: 'fair', weekday: 'Thu', start: '15:00', end: '19:00' }, { type: 'add_stop', location_id: 'fair', weekday: 'Sun', start: '10:00', end: '16:00' },
    { type: 'change_prices', percent: 7.5 }, { type: 'skip_weather_days', threshold_mm: 5 },
  ];
  const { plan, lost } = applyChanges(SLOTS, changes, [{ id: 't1' }]);
  expect(lost).toBe(0);
  expect(toChanges(plan, false).changes).toEqual(changes);
  expect(changes.length).toBeLessThanOrEqual(MAX_CHANGES);
  expect(applyChanges([], changes.slice(0, 1), []).lost).toBe(1);
});

test('missing hours are caught here, and stops nobody touched never are', () => {
  const plan = planOf([{ ...slot('brewery', 'Thu'), start_time: null, end_time: null }]);
  expect(cardErrors(plan)).toEqual({});
  const edited = editCard(plan, plan.cards[0]!.key, { start: '10:00' });
  expect(Object.values(cardErrors(edited))).toEqual(['Add a start and an end time.']);
  expect(Object.values(cardErrors(editCard(edited, plan.cards[0]!.key, { end: '10:00' })))).toEqual(['The end has to be different from the start.']);
});

test('price changes are read as people write them', () => {
  expect(['10', '7,5', '−5', '-5%', '', 'ten', '101', '-51'].map(readPercent)).toEqual([10, 7.5, -5, -5, null, null, null, null]);
});

// Sundays go to the brewery most weeks and to the fair on others.
const TURNS = [...SLOTS, { ...slot('brewery', 'Sun', '16:00', '21:00'), share: 0.7 }, { ...slot('fair', 'Sun', '11:00', '17:00'), share: 0.3 }];
const NAMES = [{ id: 'brewery', name: 'Brewery' }, { id: 'market', name: 'Market' }, { id: 'fair', name: 'Fair' }];

test('places that take turns at the same hours share a card, and separate services keep their own', () => {
  const plan = planOf([...TURNS, slot('office', 'Thu', '11:00', '14:00')]);
  expect(plan.cards.filter((c) => c.weekday === 'Sun').map((c) => c.was.map((s) => s.location_id))).toEqual([['brewery', 'fair']]);
  expect(plan.cards.filter((c) => c.weekday === 'Thu')).toHaveLength(2);
  expect(toChanges(plan, false).changes).toEqual([]);
});

test('picking one place for a day that takes turns means every week there, at the hours it had', () => {
  const plan = sendTo(planOf(TURNS), key('Thu').replace('Thu', 'Sun'), 'fair');
  const { changes } = toChanges(plan, false);
  expect(changes).toEqual([
    { type: 'drop_stop', location_id: 'brewery', weekday: 'Sun' }, { type: 'drop_stop', location_id: 'fair', weekday: 'Sun' },
    { type: 'add_stop', location_id: 'fair', weekday: 'Sun', start: '11:00', end: '17:00' },
  ]);
  const back = applyChanges(TURNS, changes, [{ id: 't1' }]);
  expect(back.lost).toBe(0);
  expect(toChanges(back.plan, false).changes).toEqual(changes);
  expect(planLines(back.plan, NAMES)).toEqual(['Every Sunday at Fair, 11 AM to 5 PM']);
});

test('a plan is named after its first change', () => {
  const plan = removeCard({ ...planOf(SLOTS), percent: 5 }, key('Sat'));
  expect(planLines(plan, NAMES)).toEqual(['Saturday off, not at Market', 'Prices up 5%']);
  expect(planName(planLines(plan, NAMES))).toBe('Saturday off, not at Market and 1 more');
});
