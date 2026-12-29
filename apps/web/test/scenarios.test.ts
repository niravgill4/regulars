import { describe, expect, test } from 'vitest';
import type { CalibrationSummary } from '@regulars/contracts';
import { accuracyText, countFormat, effectText, errorsByChange, fewerButBigger, localTimes, missingText, moneyFormat, oftenText, rainOptions, rangeText, regularsText, verdict } from '../lib/scenarios.ts';

describe('words', () => {
  test('server errors land on the change they are about', () => {
    expect(errorsByChange({ 'changes.1': 'No stop there.', 'changes.0.percent': 'Too much.', name: 'x' })).toEqual({ 0: 'Too much.', 1: 'No stop there.' });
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
  test('says which way it leans', () => {
    expect(verdict({ p10: -1, p50: 0, p90: 1 }, 'sales')).toBe('Sales could go either way.');
    expect(verdict({ p10: 1, p50: 2, p90: 3 }, 'sales')).toBe('Sales would likely go up.');
    expect(verdict({ p10: 0, p50: 0, p90: 0 }, 'sales')).toBe('This change makes no difference to sales.');
  });
  test('regulars are counted next to changing nothing', () => {
    const say = (p10: number, p90: number) => regularsText({ p10, p50: (p10 + p90) / 2, p90 });
    expect([say(-0.1, 0), say(0.001, 0.019), say(-0.03, 0.02), say(-0.051, -0.049), say(-0.004, 0.001)])
      .toEqual(['0 to 10 fewer in 100', '0 to 2 more in 100', '3 fewer to 2 more in 100', 'About 5 fewer in 100', 'About the same']);
  });
  test('knows when sales rise on fewer orders', () => {
    const up = { p10: -2457, p50: 20624, p90: 32350 }, down = { p10: -25, p50: -11, p90: -3 };
    expect([fewerButBigger(up, down), fewerButBigger(down, down), fewerButBigger(up, up), fewerButBigger(up, null)]).toEqual([true, false, false, false]);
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
