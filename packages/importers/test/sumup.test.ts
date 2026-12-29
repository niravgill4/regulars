import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { detect, groupStops, PRESETS, readExport, type Assignment, type ReadOptions } from '../src/index.ts';

const EU: ReadOptions = { timezone: 'Europe/Berlin', currency: 'EUR' };
const file = readFileSync(new URL('./fixtures/sumup.csv', import.meta.url), 'utf8');
const kiosk = { id: '33333333-3333-4333-8333-333333333333', name: 'Harbour kiosk' };
const stall = { id: '44444444-4444-4444-8444-444444444444', name: 'Market stall' };
const byDay: Assignment = {
  locations: [kiosk, stall],
  days: { '2026-03-12': kiosk.id, '2026-03-13': stall.id, '2026-03-14': kiosk.id },
};

describe('reading a SumUp export', () => {
  test('is detected from its headings, without naming the format', () => {
    const reading = readExport(file, EU);
    expect(detect(reading.headers)).toBe(PRESETS.sumup);
    expect(reading).toMatchObject({
      format: 'sumup', kind: 'transactions', missing: [], date_order: 'dmy', date_order_ambiguous: false, total: 16,
    });
    expect(reading.columns).toEqual({ date: 'Date', time: 'Time', amount: 'Price (Gross)', order_id: 'Transaction ID' });
  });

  test('reads semicolon rows, decimal commas and day-first dates', () => {
    const { sales } = readExport(file, EU);
    expect(sales).toHaveLength(15);
    expect(sales.slice(0, 3).map((s) => [s.date, s.time, s.cents, s.order])).toEqual([
      ['2026-03-12', '11:40', 450, 'T1001'],
      ['2026-03-12', '11:40', 700, 'T1001'],
      ['2026-03-12', '12:15', 1290, 'T1002'],
    ]);
  });

  test('a refund is negative, and a failed payment is skipped with its reason', () => {
    const reading = readExport(file, EU);
    expect(reading.sales.filter((s) => s.refund).map((s) => [s.row, s.cents])).toEqual([[6, -450]]);
    expect(reading.problems).toEqual([{ row: 7, kind: 'skipped', reason: 'Payment did not go through.' }]);
  });

  test('groups into one stop per day, with the refund taken off and not counted as an order', () => {
    const { groups, needs_location, left_out } = groupStops(readExport(file, EU), byDay);
    expect(groups.map((g) => [g.date, g.location_id, g.gross_sales_cents, g.transactions_count, g.first_time, g.last_time])).toEqual([
      ['2026-03-12', kiosk.id, 2310, 3, '11:40', '13:05'],
      ['2026-03-13', stall.id, 2180, 4, '09:50', '15:30'],
      ['2026-03-14', kiosk.id, 3020, 4, '11:00', '17:30'],
    ]);
    expect(groups.reduce((sum, g) => sum + (g.gross_sales_cents ?? 0), 0)).toBe(7_510);
    expect(groups.reduce((sum, g) => sum + (g.transactions_count ?? 0), 0)).toBe(11);
    expect(needs_location).toBe(0);
    expect(left_out).toBe(0);
  });
});
