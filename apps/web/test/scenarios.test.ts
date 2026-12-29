import { describe, expect, test } from 'vitest';
import type { CalibrationSummary, ScenarioChange, ScheduleSlot, Truck } from '@regulars/contracts';
import { accuracyText, barPositions, countFormat, effectText, errorsByChange, localTimes, missingText, moneyFormat, newDraft, oftenText, rainOptions, rangeText, slotKey, sortSlots, suggestName, summaryLine, toChange, toDraft, verdict } from '../lib/scenarios.ts';

const slot = (weekday: ScheduleSlot['weekday'], location_id: string, truck_id = 't1'): ScheduleSlot => ({ truck_id, location_id, weekday, start_time: '11:30', end_time: '14:00', share: 1 });
const slots = [slot('Thu', 'a'), slot('Tue', 'b'), slot('Tue', 'b', 't2')];
const trucks = [{ id: 't1', name: 'One' }, { id: 't2', name: 'Two' }] as Truck[];

describe('what the owner fills in', () => {
  const all: ScenarioChange[] = [
    { type: 'move_stop', from_location: 'a', to_location: 'b', weekday: 'Thu' },
    { type: 'add_stop', location_id: 'b', weekday: 'Fri', start: '11:00', end: '14:00' },
    { type: 'drop_stop', location_id: 'a', weekday: 'Thu' },
    { type: 'change_hours', location_id: 'a', weekday: 'Thu', start: '12:00', end: '15:00' },
    { type: 'change_prices', percent: -7.5 },
    { type: 'skip_weather_days', threshold_mm: 5 },
  ];
  test.each(all)('$type survives being opened for editing', (change) => {
    expect(toChange(toDraft(change, slots, [trucks[0]!]), slots, false)).toEqual({ change });
  });
  test('with two trucks the change says which one', () => {
    const draft = { ...newDraft('drop_stop', trucks), slot: slotKey(slots[2]!) };
    expect(toChange(draft, slots, true)).toEqual({ change: { type: 'drop_stop', location_id: 'b', weekday: 'Tue', truck_id: 't2' } });
    expect(toChange({ ...newDraft('add_stop', trucks), location: 'a', weekday: 'Mon', start: '10:00', end: '12:00' }, slots, true)).toEqual({ errors: { whole: 'Pick which truck goes there.' } });
  });
  test.each([['', 'up'], ['0', 'up'], ['101', 'up'], ['51', 'down'], ['ten', 'up'], ['-5', 'up']] as const)('refuses %s%% %s', (percent, direction) => {
    expect(toChange({ ...newDraft('change_prices'), percent, direction }, [], false)).toHaveProperty('errors.percent');
  });
  test('a stop that left the schedule has to be picked again', () => {
    expect(toChange(toDraft(all[2]!, [], []), [], false)).toEqual({ errors: { slot: 'Pick a stop.' } });
  });
  test('names, order and server errors', () => {
    const places = [{ id: 'b', name: 'Office Park' }];
    expect(suggestName([all[0]!], places)).toBe('Move Thursday to Office Park');
    expect(suggestName([all[4]!, all[5]!], places)).toBe('Prices down 7.5% and 1 more');
    expect(suggestName([all[0]!, all[4]!], [{ id: 'b', name: 'x'.repeat(200) }])).toHaveLength(120);
    expect(sortSlots(slots).map((s) => s.weekday)).toEqual(['Tue', 'Tue', 'Thu']);
    expect(errorsByChange({ 'changes.1': 'No stop there.', 'changes.0.percent': 'Too much.', name: 'x' })).toEqual({ 0: 'Too much.', 1: 'No stop there.' });
    expect(summaryLine(['Drop Monday.', 'Raise prices by 5%.'])).toBe('Drop Monday, and 1 more change');
  });
  test('a stop that is not made every week says so', () => {
    expect([oftenText(1), oftenText(0.48), oftenText(0.02)]).toEqual([null, 'about 5 in 10 weeks', 'about 1 in 10 weeks']);
  });
  test('times read the way the device shows them', () => {
    expect(localTimes('Move it, 16:00 to 21:30, up 8%').replaceAll('\u202f', ' ')).toBe('Move it, 4:00 PM to 9:30 PM, up 8%');
  });
  test('rain in the owner’s unit, keeping an unusual saved amount', () => {
    expect(rainOptions(false, '')[1]!.label).toBe('A steady shower, over 5 mm');
    expect(rainOptions(true, '7').at(-1)).toEqual({ value: '7', label: 'Over 0.28 in' });
  });
});

describe('results', () => {
  const change = moneyFormat('USD', true);
  test('a range shows both ends, or one figure when they round to the same', () => {
    expect(rangeText({ p10: -18040, p50: -4000, p90: 6000 }, change)).toBe('−$180 to +$60');
    expect(rangeText({ p10: 2.6, p50: 3, p90: 3.4 }, countFormat())).toBe('About 3');
    expect(countFormat(true)(-0.3)).toBe('0');
  });
  test('the bar keeps its order and always has room for "no change"', () => {
    for (const r of [{ p10: -180, p50: -40, p90: 60 }, { p10: 20, p50: 40, p90: 90 }, { p10: -90, p50: -40, p90: -10 }]) {
      const at = barPositions(r)!;
      expect(at.p10).toBeLessThan(at.p50); expect(at.p50).toBeLessThan(at.p90);
      for (const x of Object.values(at)) { expect(x).toBeGreaterThanOrEqual(6); expect(x).toBeLessThanOrEqual(94); }
    }
    expect(barPositions({ p10: 0, p50: 0, p90: 0 })).toBeNull();
  });
  test('says which way it leans', () => {
    expect(verdict({ p10: -1, p50: 0, p90: 1 }, 'sales')).toBe('Sales could go either way.');
    expect(verdict({ p10: 1, p50: 2, p90: 3 }, 'sales')).toBe('Sales would likely go up.');
    expect(verdict({ p10: 0, p50: 0, p90: 0 }, 'sales')).toBe('This change makes no difference to sales.');
  });
  test('a place whose range crosses zero is only probably a gain', () => {
    expect(effectText('gains', { p10: -4, p50: 59, p90: 105 })).toBe('Probably gains');
    expect(effectText('loses', { p10: -40, p50: -20, p90: -1 })).toBe('Loses');
  });
  test('accuracy in plain words', () => {
    const c = { holdout_weeks: 8, mape_revenue: 0.12, coverage_p10_p90: 0.875, bias: 0.01 } as CalibrationSummary;
    expect(accuracyText(c)).toEqual(['Over your last 8 weeks, this model was off by about 12% on average.', 'Actual results fell inside the predicted range 7 out of 8 weeks.']);
    expect(accuracyText({ ...c, coverage_p10_p90: 0.5, bias: 0.2 })).toHaveLength(4);
    expect(accuracyText({ ...c, mape_revenue: null })).toHaveLength(1);
  });
  test('what is still missing', () => {
    expect(missingText({ stops: 6, weeks: 0 })).toBe('Log 6 more stops to unlock forecasts.');
    expect(missingText({ stops: 0, weeks: 1 })).toBe('Keep logging. Forecasts need stops from 1 more week.');
  });
});
