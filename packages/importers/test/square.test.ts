import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { detect, groupStops, readExport, type Assignment, type ReadOptions } from '../src/index.ts';

const US: ReadOptions = { timezone: 'America/Chicago', currency: 'USD' };
const csv = (...lines: string[]) => lines.join('\n') + '\n';
const lot = { id: '11111111-1111-4111-8111-111111111111', name: 'Library lot' };
const brew = { id: '22222222-2222-4222-8222-222222222222', name: 'Riverside Brewery' };
const both: Assignment = { locations: [lot, brew] };
const fixture = readFileSync(new URL('./fixtures/square.csv', import.meta.url), 'utf8');

describe('reading a Square transactions export', () => {
  test('is recognised from its headings without a format', () => {
    const reading = readExport(fixture, US);
    expect(reading).toMatchObject({ format: 'square', kind: 'transactions', missing: [], problems: [], total: 15 });
    expect(detect(reading.headers).format).toBe('square');
    expect(reading.columns).toEqual({ date: 'Date', time: 'Time', amount: 'Gross Sales', order_id: 'Transaction ID', location: 'Location', card_digits: 'PAN Suffix', card_brand: 'Card Brand' });
  });

  test('reads US dates, the refund and its sign', () => {
    const reading = readExport(fixture, US);
    expect(reading).toMatchObject({ date_order: 'mdy', date_order_ambiguous: false });
    expect(reading.sales).toHaveLength(15);
    expect(reading.sales.filter((s) => s.refund).map((s) => [s.row, s.date, s.cents, s.order])).toEqual([[5, '2026-03-02', -500, 'TX-1002']]);
  });

  test('groups into one stop per place and day, with totals and order counts', () => {
    const out = groupStops(readExport(fixture, US), both);
    expect(out.groups.map((g) => [g.date, g.location_id, g.gross_sales_cents, g.transactions_count, g.first_time, g.last_time, g.row])).toEqual([
      ['2026-03-02', lot.id, 5950, 5, '11:40', '14:22', 2],
      ['2026-03-03', brew.id, 10_310, 5, '17:20', '20:05', 8],
      ['2026-03-14', lot.id, 4700, 4, '11:55', '13:50', 13],
    ]);
    expect(out.groups.reduce((sum, g) => sum + (g.gross_sales_cents ?? 0), 0)).toBe(20_960);
    expect(out.groups.reduce((sum, g) => sum + (g.transactions_count ?? 0), 0)).toBe(14);
    expect(out).toMatchObject({ needs_location: 0, left_out: 0, problems: [] });
    expect(out.places).toEqual([
      { tag: 'Library lot', rows: 10, choice: lot.id },
      { tag: 'Riverside Brewery', rows: 5, choice: brew.id },
    ]);
  });

  test('without a transaction id, rows of one payment id count as one order', () => {
    const file = csv('Date,Time,Gross Sales,Payment ID,Location', '3/2/2026,11:00,$5.00,PY-9,Library lot', '3/2/2026,11:00,$7.00,PY-9,Library lot');
    const out = groupStops(readExport(file, { ...US, format: 'square' }), both);
    expect(out.groups[0]).toMatchObject({ location_id: lot.id, gross_sales_cents: 1200, transactions_count: 1 });
  });
});
