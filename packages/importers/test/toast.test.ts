import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { detect, groupStops, readExport, type Assignment, type ReadOptions } from '../src/index.ts';

const US: ReadOptions = { timezone: 'America/Chicago', currency: 'USD' };
const file = readFileSync(new URL('./fixtures/toast.csv', import.meta.url), 'utf8');
const market = { id: '33333333-3333-4333-8333-333333333333', name: 'Market Stall' };
const harbor = { id: '44444444-4444-4444-8444-444444444444', name: 'Harbor Kiosk' };
const two: Assignment = { locations: [market, harbor] };

describe('reading a Toast order export', () => {
  test('is detected without a format being given', () => {
    const headers = file.split(/\r?\n/)[0]!.split(',');
    expect(detect(headers).format).toBe('toast');
    expect(readExport(file, US)).toMatchObject({ format: 'toast', kind: 'transactions', missing: [], total: 15 });
  });

  test('maps Opened, Amount, Order Id and Location, and reads dates month first', () => {
    const reading = readExport(file, US);
    expect(reading.columns).toEqual({ date: 'Opened', amount: 'Amount', order_id: 'Order Id', location: 'Location' });
    expect(reading.date_order).toBe('mdy');
    expect(reading.date_order_ambiguous).toBe(false);
    expect(reading.sales).toHaveLength(14);
    expect(reading.sales[0]).toMatchObject({ date: '2026-03-13', time: '11:40', cents: 2450, order: 'ORD-1001', tag: 'Market Stall' });
  });

  test('a voided order is skipped with its reason and is not counted', () => {
    const reading = readExport(file, US);
    expect(reading.problems).toEqual([{ row: 10, kind: 'skipped', reason: 'Voided order.' }]);
    expect(reading.sales.some((s) => s.order === 'ORD-1009')).toBe(false);
  });

  test('sales are added up by day and place, before tips, with orders counted', () => {
    const { groups, places, needs_location, left_out } = groupStops(readExport(file, US), two);
    expect(groups.map((g) => [g.date, g.location_id, g.gross_sales_cents, g.transactions_count, g.first_time, g.last_time])).toEqual([
      ['2026-03-13', market.id, 4625, 3, '11:40', '12:31'],
      ['2026-03-13', harbor.id, 5525, 2, '13:10', '13:48'],
      ['2026-03-14', market.id, 8709, 3, '11:15', '12:40'],
      ['2026-03-14', harbor.id, 3050, 2, '11:30', '13:02'],
      ['2026-03-15', market.id, 5125, 2, '11:05', '12:20'],
      ['2026-03-15', harbor.id, 3175, 2, '11:58', '12:44'],
    ]);
    expect(groups.reduce((sum, g) => sum + (g.gross_sales_cents ?? 0), 0)).toBe(30_209);
    expect(groups.reduce((sum, g) => sum + (g.transactions_count ?? 0), 0)).toBe(14);
    expect(places).toEqual([
      { tag: 'Market Stall', rows: 8, choice: market.id },
      { tag: 'Harbor Kiosk', rows: 6, choice: harbor.id },
    ]);
    expect({ needs_location, left_out }).toEqual({ needs_location: 0, left_out: 0 });
  });
});
