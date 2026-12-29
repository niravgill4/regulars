import { describe, expect, test } from 'vitest';
import type { Location, Stop } from '@regulars/contracts';
import { addDays, formatHours, weekStart, todayIn } from '../lib/dates.ts';
import { formatMoney, parseMoney } from '../lib/money.ts';
import { stopFromCreate } from '../lib/records.ts';
import { gapToAsk, modelStatus, recentLocations, weekSummary } from '../lib/summary.ts';

const stop = (date: string, sales: number | null, orders: number | null = 10, more = {}): Stop => ({
  ...stopFromCreate({ id: `${date}-${sales}`, truck_id: 't', location_id: 'l', date, gross_sales_cents: sales, transactions_count: orders }, 'v', ''), ...more,
});

describe('money', () => {
  test.each([
    ['1240', 124000], ['1,240.50', 124050], ['1240,5', 124050], ['1.240,50', 124050], ['1 240', 124000], ['$86', 8600],
    ['1,240', 124000], ['0', 0], ['12.345', 1234500], ['', null], ['abc', null], ['-5', null], ['1,24,0', null], ['9999999', null],
  ])('parses %s', (text, cents) => expect(parseMoney(text)).toBe(cents));
  test('shows the sign in words a screen can print', () => {
    expect(formatMoney(-18000, 'USD', true)).toBe('−$180');
    expect(formatMoney(6000, 'USD', true)).toBe('+$60');
    expect(formatMoney(0, 'USD', true)).toBe('$0');
    expect(formatMoney(1250, 'USD')).toBe('$12.50');
  });
});

test('weeks start on Monday and cross years and month ends', () => {
  expect(weekStart('2026-12-29')).toBe('2026-12-28');
  expect(weekStart('2027-01-03')).toBe('2026-12-28');
  expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
  expect(todayIn('Pacific/Auckland', new Date('2026-12-29T12:00Z'))).toBe('2026-12-30');
});

test('this week is compared with the same days of last week', () => {
  const stops = [stop('2026-12-29', 50000), stop('2026-12-28', 30000, null), stop('2026-12-26', 99900), stop('2026-12-22', 40000), stop('2026-12-21', 0, null, { cancelled: true })];
  const { now, before } = weekSummary(stops, '2026-12-29');
  expect(now).toEqual({ revenue: 80000, stops: 2, orders: 10, stopsWithoutOrders: 1 });
  expect(before).toEqual({ revenue: 40000, stops: 1, orders: 10, stopsWithoutOrders: 0 });
});

test('a day without its sales yet is left out of the comparison', () => {
  const { before } = weekSummary([stop('2026-12-28', 30000), stop('2026-12-22', 40000), stop('2026-12-21', 25000)], '2026-12-29');
  expect(before.revenue).toBe(25000);
});

test('hours in a few words', () => {
  const plain = (a: string, b: string) => formatHours(a, b).replaceAll('\u202f', ' ');
  expect([plain('17:00', '21:00'), plain('11:00', '17:30'), plain('11:30', '14:00')]).toEqual(['5 to 9 PM', '11 AM to 5:30 PM', '11:30 AM to 2 PM']);
});

test('learning ends at 20 stops over 8 weeks, and cancelled stops do not count', () => {
  const many = Array.from({ length: 20 }, (_, i) => stop(addDays('2026-01-05', i * 3), 100));
  expect(modelStatus(many)).toEqual({ state: 'enough' });
  expect(modelStatus(many.slice(1))).toMatchObject({ state: 'learning', stopsLeft: 1 });
  const packed = Array.from({ length: 25 }, (_, i) => stop(addDays('2026-01-05', i), 100));
  expect(modelStatus(packed)).toMatchObject({ state: 'learning', stopsLeft: 0, weeksLeft: 4 });
  expect(modelStatus([stop('2026-01-05', null, null, { cancelled: true })])).toMatchObject({ stops: 0, stopsLeft: 20 });
});

test('a missed day is asked about once', () => {
  const stops = [stop('2026-12-26', 1)];
  expect(gapToAsk(stops, '2026-12-27', null)).toBeNull();
  expect(gapToAsk(stops, '2026-12-28', null)).toBe('2026-12-26');
  expect(gapToAsk(stops, '2026-12-28', { after: '2026-12-26', on: '2026-12-28', done: false })).toBe('2026-12-26');
  expect(gapToAsk(stops, '2026-12-28', { after: '2026-12-26', on: '2026-12-28', done: true })).toBeNull();
  expect(gapToAsk(stops, '2026-12-29', { after: '2026-12-26', on: '2026-12-28', done: false })).toBeNull();
  expect(gapToAsk([], '2026-12-29', null)).toBeNull();
});

test('recent locations come first and archived ones are left out', () => {
  const place = (id: string, active = true) => ({ id, name: id, active }) as Location;
  const stops = [stop('2026-12-29', 1, 1, { location_id: 'c' }), stop('2026-12-28', 1, 1, { location_id: 'b' }), stop('2026-12-27', 1, 1, { location_id: 'c' })];
  expect(recentLocations([place('a'), place('b'), place('c'), place('d', false)], stops).map((l) => l.id)).toEqual(['c', 'b', 'a']);
});
