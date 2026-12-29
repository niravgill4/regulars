import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { groupStops, readExport, type Assignment, type ReadOptions } from '../src/index.ts';

const US: ReadOptions = { timezone: 'America/Chicago', currency: 'USD' };
const file = readFileSync(new URL('./fixtures/clover.csv', import.meta.url), 'utf8');
const lot = { id: '11111111-1111-4111-8111-111111111111', name: 'Library lot' };
const brew = { id: '22222222-2222-4222-8222-222222222222', name: 'Riverside Brewery' };
const two: Assignment = { locations: [lot, brew] };

describe('reading a Clover orders report', () => {
  test('is detected without giving a format', () => {
    const reading = readExport(file, US);
    expect(reading).toMatchObject({ format: 'clover', kind: 'transactions', missing: [], date_order: 'mdy', date_order_ambiguous: false });
    expect(reading.columns).toEqual({ date: 'Order Date', amount: 'Order Total', order_id: 'Order ID' });
    expect(reading.total).toBe(15);
  });

  test('leaves out voided, refunded and unpaid orders, and says why', () => {
    const reading = readExport(file, US);
    expect(reading.sales).toHaveLength(12);
    expect(reading.problems).toEqual([
      { row: 6, kind: 'skipped', reason: 'Voided order.' },
      { row: 9, kind: 'skipped', reason: 'Refunded order.' },
      { row: 12, kind: 'skipped', reason: 'Unpaid order.' },
    ]);
  });

  test('takes the time from Order Date and totals by day and place', () => {
    const { groups, problems, needs_location, left_out } = groupStops(readExport(file, US), {
      ...two, days: { '2026-03-05': lot.id, '2026-03-06': brew.id, '2026-03-07': lot.id },
    });
    expect(groups.map((g) => [g.date, g.location_id, g.gross_sales_cents, g.transactions_count, g.first_time, g.last_time])).toEqual([
      ['2026-03-05', lot.id, 7_575, 4, '09:15', '18:30'],
      ['2026-03-06', brew.id, 9_125, 4, '10:00', '17:50'],
      ['2026-03-07', lot.id, 6_350, 4, '09:45', '19:25'],
    ]);
    expect(groups.reduce((sum, g) => sum + (g.gross_sales_cents ?? 0), 0)).toBe(23_050);
    expect(groups.reduce((sum, g) => sum + (g.transactions_count ?? 0), 0)).toBe(12);
    expect({ problems, needs_location, left_out }).toEqual({ problems: [], needs_location: 0, left_out: 0 });
  });
});
