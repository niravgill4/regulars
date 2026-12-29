import { expect, test } from 'vitest';
import type { Stop } from '@regulars/contracts';
import { averageOrder, axis, eightWeekPair, heat, isWet, METRICS, percentChange, served, thisWeek, usualDays, weekdayOf, weeksOf } from '../lib/stats.ts';
import { addDays } from '../lib/dates.ts';

const TODAY = '2026-12-27'; // a Sunday
const stop = (date: string, part: Partial<Stop> = {}) => ({
  id: `${date}${part.location_id ?? 'a'}`, date, location_id: 'a', cancelled: false, gross_sales_cents: 10000, transactions_count: 10, start_time: '17:00',
  weather: { temp_c: null, precip_mm: null, wind_kph: null, condition: null, source: null }, ...part,
}) as Stop;

test('weekdays and weeks start on Monday, and a new log still gets eight weeks', () => {
  expect(weekdayOf(TODAY)).toBe('Sun');
  expect(weeksOf([], TODAY)).toHaveLength(8);
  expect(weeksOf([stop('2026-06-30')], TODAY)[0]).toBe('2026-06-29');
  expect(weeksOf([stop('2026-06-30')], TODAY)).toHaveLength(26);
  expect(weeksOf([stop('2024-01-01')], TODAY)).toHaveLength(52);
});

test('figures leave out what was never logged instead of counting it as zero', () => {
  const stops = [stop('2026-12-20'), stop('2026-12-21', { transactions_count: null, gross_sales_cents: 30000 })];
  expect(METRICS.average.of([])).toBeNull();
  expect(METRICS.orders.of(stops)).toBe(10);
  expect(averageOrder(stops)).toBe(1000);
  expect(averageOrder([stops[1]!])).toBeNull();
  expect(served([stop('2026-12-20', { cancelled: true }), stop('2026-12-21', { gross_sales_cents: null })])).toEqual([]);
  expect(percentChange(110, 100)).toBe(10);
  expect(percentChange(110, 0)).toBeNull();
});

test('the week shows usual days, days with a stop and today', () => {
  const stops = Array.from({ length: 6 }, (_, w) => [stop(addDays('2026-12-18', -7 * w)), stop(addDays('2026-12-19', -7 * w), { location_id: 'b' })]).flat();
  stops.push(stop('2026-12-25'), stop('2026-12-09'));
  expect(usualDays(stops, TODAY)).toEqual(['Fri', 'Sat']);
  expect(thisWeek(stops, TODAY).map((d) => [d.weekday, d.state])).toEqual([['Fri', 'done'], ['Sat', 'missing'], ['Sun', 'today']]);
});

test('rain counts by the sky or by the amount', () => {
  const weather = { temp_c: 10, precip_mm: null, wind_kph: null, condition: null, source: null } as Stop['weather'];
  expect(isWet({ weather: { ...weather, condition: 'snow' } })).toBe(true);
  expect(isWet({ weather: { ...weather, precip_mm: 4 } })).toBe(true);
  expect(isWet({ weather: { ...weather, condition: 'cloudy', precip_mm: 0.2 } })).toBe(false);
});

test('axis steps are round and cover the highest value', () => {
  for (const max of [0, 3, 87, 1450, 514200]) {
    const { top, step } = axis(max);
    expect(top).toBeGreaterThanOrEqual(max);
    expect(top / step).toBeLessThanOrEqual(5);
  }
  expect(axis(5900)).toEqual({ top: 6000, step: 2000 });
});

test('steady sales read as no change while this week is still running', () => {
  // A stop every Friday and Saturday for 16 weeks, logged up to this week's Friday.
  const stops = Array.from({ length: 16 }, (_, w) => [stop(addDays('2026-12-25', -7 * w)), stop(addDays('2026-12-26', -7 * w))]).flat()
    .filter((s) => s.date <= '2026-12-25');
  const { recent, before } = eightWeekPair(stops, weeksOf(stops, TODAY).at(-8)!, '2026-12-25');
  expect([recent.length, before.length]).toEqual([15, 15]);
  expect(percentChange(METRICS.total.of(recent), METRICS.total.of(before))).toBe(0);
});

test('every step of the orange scale can be read, and it only gets darker', () => {
  const light = (color: string) => {
    const [r, g, b] = (color === '#fff' ? [255, 255, 255] : color === 'var(--ink)' ? [0x15, 0x19, 0x1d] : color.match(/\d+/g)!.map(Number)).map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  let before = 1;
  for (let i = 0; i <= 200; i++) {
    const { background, color } = heat(i / 200), [a, b] = [light(background), light(color)];
    expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), `${i / 200}`).toBeGreaterThanOrEqual(4.5);
    expect(a).toBeLessThanOrEqual(before);
    before = a;
  }
});
