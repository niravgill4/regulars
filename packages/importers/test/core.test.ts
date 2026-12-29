import { describe, expect, test } from 'vitest';
import { groupStops, readExport, type Assignment, type ReadOptions } from '../src/index.ts';

const US: ReadOptions = { timezone: 'America/Chicago', currency: 'USD' };
const csv = (...lines: string[]) => lines.join('\n') + '\n';
const nowhere: Assignment = { locations: [] };
const lot = { id: '11111111-1111-4111-8111-111111111111', name: 'Library lot' };
const brew = { id: '22222222-2222-4222-8222-222222222222', name: 'Riverside Brewery' };
const two: Assignment = { locations: [lot, brew] };

describe('reading a generic sales file', () => {
  test('adds up sales and counts orders by day and place', () => {
    const file = csv(
      'Date,Time,Total,Order ID,Location',
      '2026-03-02,11:40,$12.50,A1,Library lot',
      '2026-03-02,11:40,3.00,A1,Library lot',
      '2026-03-02,13:05,"$1,000.00",A2,library LOT ',
      '2026-03-03,12:00,8,A3,Riverside Brewery',
    );
    const reading = readExport(file, US);
    expect(reading).toMatchObject({ format: 'generic', kind: 'transactions', missing: [] });
    const { groups } = groupStops(reading, two);
    expect(groups.map((g) => [g.date, g.location_id, g.gross_sales_cents, g.transactions_count, g.first_time, g.last_time])).toEqual([
      ['2026-03-02', lot.id, 101_550, 2, '11:40', '13:05'],
      ['2026-03-03', brew.id, 800, 1, '12:00', '12:00'],
    ]);
  });

  test('without order ids, each row is one order', () => {
    const { groups } = groupStops(readExport(csv('Date,Amount', '2026-03-02,5', '2026-03-02,7'), US), { locations: [lot], days: { '2026-03-02': lot.id } });
    expect(groups[0]).toMatchObject({ gross_sales_cents: 1200, transactions_count: 2 });
  });

  test('a refund is subtracted and is not an order', () => {
    const file = csv('Date,Amount,Order ID', '2026-03-02,20.00,A', '2026-03-02,30.00,B', '2026-03-02,-20.00,A', '2026-03-03,-5.00,C');
    const read = readExport(file, US);
    const out = groupStops(read, { locations: [lot], days: { '2026-03-02': lot.id, '2026-03-03': lot.id } });
    expect(out.groups).toHaveLength(1);
    expect(out.groups[0]).toMatchObject({ gross_sales_cents: 3000, transactions_count: 2 });
    expect(out.problems).toEqual([{ row: 5, kind: 'skipped', reason: 'Only refunds that day, so it is not a stop.' }]);
  });

  test('a sale before 4 a.m. belongs to the night before', () => {
    const file = csv('Date,Time,Amount', '2026-03-06,23:30,10', '2026-03-07,00:45,4');
    const out = groupStops(readExport(file, US), { locations: [lot], days: { '2026-03-06': lot.id } });
    expect(out.groups).toHaveLength(1);
    expect(out.groups[0]).toMatchObject({ date: '2026-03-06', gross_sales_cents: 1400, first_time: '23:30', last_time: '00:45' });
  });

  test('a timestamp with a zone is moved to the vendor’s timezone', () => {
    const reading = readExport(csv('Timestamp,Amount', '2026-03-03T01:15:00Z,9', '"2026-03-02T12:00:00-05:00",1'), US);
    expect(reading.sales.map((s) => [s.date, s.time])).toEqual([['2026-03-02', '19:15'], ['2026-03-02', '11:00']]);
  });

  test('a timestamp ending in UTC or GMT is moved too', () => {
    const reading = readExport(csv('Timestamp,Amount', '2026-03-03 01:15:00 UTC,9', '2026-03-02 12:00 gmt,1'), US);
    expect(reading.sales.map((s) => [s.date, s.time])).toEqual([['2026-03-02', '19:15'], ['2026-03-02', '06:00']]);
  });

  test('reports every row it cannot read, with its line number', () => {
    const file = csv('Date,Time,Amount', 'soon,11:00,5', '2026-02-30,11:00,5', '2026-03-02,25:00,5', '2026-03-02,11:00,five', '2026-03-02,11:00,', '', '2026-03-02,11:00,6');
    const reading = readExport(file, US);
    expect(reading.sales).toHaveLength(1);
    expect(reading.total).toBe(6);
    expect(reading.problems.map((p) => [p.row, p.reason])).toEqual([
      [2, 'The date could not be read.'], [3, 'The date could not be read.'], [4, 'The time could not be read.'],
      [5, 'The amount could not be read.'], [6, 'There is no amount.'],
    ]);
  });

  test('handles quotes, semicolons, a byte-order mark and decimal commas', () => {
    const file = '\uFEFFDatum;Date;Amount;Note\r\nx;05.03.2026;"1.234,50 €";"a;b\nc"\r\ny;06.03.2026;7,5;\r\n';
    const reading = readExport(file, { timezone: 'Europe/Berlin', currency: 'EUR' });
    expect(reading.sales.map((s) => [s.row, s.date, s.cents])).toEqual([[2, '2026-03-05', 123_450], [3, '2026-03-06', 750]]);
  });

  test('says which columns are missing and lets the owner choose them', () => {
    const file = csv('When,Money,Spot', '2026-03-02,5,Library lot');
    expect(readExport(file, US).missing).toEqual(['date', 'amount']);
    const mapped = readExport(file, { ...US, columns: { date: 'When', amount: 'Money', location: 'Spot' } });
    expect(mapped.missing).toEqual([]);
    expect(groupStops(mapped, two).groups[0]).toMatchObject({ location_id: lot.id, gross_sales_cents: 500 });
    expect(mapped.sample).toEqual([{ When: '2026-03-02', Money: '5', Spot: 'Library lot' }]);
  });
});

describe('card digits', () => {
  const file = csv(
    'Date,Time,Total Collected,Gross Sales,Time Zone,Transaction ID,Card Brand,PAN Suffix',
    '2026-03-02,11:00,0,10.00,CST,A,Visa,1234',
    '2026-03-02,11:00,0,5.00,CST,A,Visa,1234',
    '2026-03-02,12:00,0,7.00,CST,B,MasterCard,**** 42',
    '2026-03-02,13:00,0,3.00,CST,C,,',
    '2026-03-03,00:30,0,4.00,CST,D,Visa,4111111111111234',
  );

  test('gives one card sale per order, keeping only the card type and last 4 digits', () => {
    const out = groupStops(readExport(file, US), { locations: [lot], days: { '2026-03-02': lot.id } });
    expect(out.groups[0]!.card_sales).toEqual([
      { ref: 'A', date: '2026-03-02', time: '11:00', cents: 1500, card: 'visa:1234' },
      { ref: 'B', date: '2026-03-02', time: '12:00', cents: 700, card: 'mastercard:0042' },
      { ref: 'D', date: '2026-03-03', time: '00:30', cents: 400, card: 'visa:1234' },
    ]);
  });

  test('a refunded order is not a visit', () => {
    const refunded = csv('Date,Amount,Order ID,Last 4', '2026-03-02,10,A,1111', '2026-03-02,-10,A,', '2026-03-02,4,B,2222');
    const out = groupStops(readExport(refunded, { ...US, columns: { card_digits: 'Last 4' } }), { locations: [lot], days: { '2026-03-02': lot.id } });
    expect(out.groups[0]!.card_sales.map((c) => c.ref)).toEqual(['B']);
  });
});

describe('which comes first, the day or the month', () => {
  const read = (lines: string[], options = US) => readExport(csv('Date,Amount', ...lines), options);
  const dates = (r: ReturnType<typeof read>) => r.sales.map((s) => s.date);

  test('a number over 12 settles it, whatever the currency', () => {
    const r = read(['3/4/2026,1', '13/4/2026,1']);
    expect(r).toMatchObject({ date_order: 'dmy', date_order_ambiguous: false });
    expect(dates(r)).toEqual(['2026-04-03', '2026-04-13']);
  });
  test('otherwise it follows the currency and says it is not sure', () => {
    expect(read(['3/4/26,1'])).toMatchObject({ date_order: 'mdy', date_order_ambiguous: true });
    expect(read(['3/4/26,1'], { timezone: 'Europe/London', currency: 'GBP' })).toMatchObject({ date_order: 'dmy', date_order_ambiguous: true });
  });
  test('the owner’s choice wins', () => {
    const r = readExport(csv('Date,Amount', '3/4/2026,1'), { ...US, date_order: 'dmy' });
    expect(r.date_order_ambiguous).toBe(false);
    expect(dates(r)).toEqual(['2026-04-03']);
  });
  test('written months are never ambiguous', () => {
    const r = read(['05-Mar-2026 12:34 PM CST,1', '"Mar 6, 2026",1', '7 March 2026,1']);
    expect(r.date_order_ambiguous).toBe(false);
    expect(dates(r)).toEqual(['2026-03-05', '2026-03-06', '2026-03-07']);
    expect(r.sales[0]!.time).toBe('12:34');
  });
});

describe('places the file names', () => {
  const file = csv('Date,Amount,Location', '2026-03-02,5,Main', '2026-03-02,6,iPad 2', '2026-03-03,7,Main', '2026-03-03,8,');

  test('unknown names wait for the owner', () => {
    const out = groupStops(readExport(file, US), two);
    expect(out.places).toEqual([{ tag: 'Main', rows: 2, choice: null }, { tag: 'iPad 2', rows: 1, choice: null }]);
    expect(out.days.map((d) => [d.date, d.sales_cents, d.choice])).toEqual([['2026-03-03', 800, null]]);
    expect(out).toMatchObject({ needs_location: 4, left_out: 0, groups: [] });
  });

  test('a name that is also a built-in word is just a name', () => {
    const out = groupStops(readExport(csv('Date,Amount,Location', '2026-03-02,5,constructor'), US), { ...two, places: {} });
    expect(out.places).toEqual([{ tag: 'constructor', rows: 1, choice: null }]);
  });

  test('by day, matched, and left out', () => {
    const out = groupStops(readExport(file, US), {
      ...two, places: { Main: 'by_day', 'iPad 2': 'skip' }, days: { '2026-03-02': brew.id, '2026-03-03': lot.id },
    });
    expect(out.groups.map((g) => [g.date, g.location_id, g.gross_sales_cents, g.transactions_count])).toEqual([
      ['2026-03-02', brew.id, 500, 1], ['2026-03-03', lot.id, 1500, 2],
    ]);
    expect(out).toMatchObject({ needs_location: 0, left_out: 1 });
  });

  test('two devices at the same place make one stop', () => {
    const out = groupStops(readExport(file, US), { ...two, places: { Main: lot.id, 'iPad 2': lot.id }, days: { '2026-03-03': 'skip' } });
    expect(out.groups.map((g) => [g.date, g.gross_sales_cents])).toEqual([['2026-03-02', 1100], ['2026-03-03', 700]]);
    expect(out.left_out).toBe(1);
  });

  test('a day’s identity comes from its rows, not from where they are put', () => {
    const at = (where: string) => groupStops(readExport(file, US), { ...two, places: { Main: where, 'iPad 2': where }, days: { '2026-03-03': where } }).groups.map((g) => g.fingerprint);
    expect(at(lot.id)).toEqual(at(brew.id));
    expect(new Set(at(lot.id)).size).toBe(2);
  });
});

describe('the owner’s own log', () => {
  const header = 'date,location,start_time,end_time,gross_sales,orders,sold_out_at,cancelled,cancel_reason,event_flag,event_note,notes,temp_c,precip_mm';

  test('each row is a stop', () => {
    const reading = readExport(csv(header,
      '3/2/2026,Library lot,11:30 AM,2:00 PM,$543.00,41,1:45 PM,no,,Holiday,Spring fair,busy,8.5,0',
      '3/3/2026,Library lot,,,,,,yes,Weather,,,,,',
    ), US);
    expect(reading).toMatchObject({ format: 'stops', kind: 'stops' });
    const { groups } = groupStops(reading, two);
    expect(groups[0]).toMatchObject({
      date: '2026-03-02', location_id: lot.id, start_time: '11:30', end_time: '14:00', gross_sales_cents: 54_300, transactions_count: 41,
      sold_out_at: '13:45', cancelled: false, event_flag: 'holiday', event_note: 'Spring fair', notes: 'busy', weather: { temp_c: 8.5, precip_mm: 0 },
    });
    expect(groups[1]).toMatchObject({ cancelled: true, cancel_reason: 'weather', gross_sales_cents: null, transactions_count: null, start_time: null });
  });

  test('refuses rows the app would refuse', () => {
    const reading = readExport(csv(header,
      '2026-03-02,Library lot,,,,,,no,,,,,,',
      '2026-03-02,Library lot,,,5,,,yes,,,,,,',
      '2026-03-02,Library lot,,,-5,,,no,,,,,,',
      '2026-03-02,Library lot,,,5,1.5,,no,,,,,,',
      '2026-03-02,Library lot,,,5,,,no,,party,,,,',
      '2026-03-02,Library lot,,,5,,,maybe,,,,,,',
      '2026-03-02,Library lot,,,5,,,no,,,,,900,',
    ), US);
    expect(reading.stops).toEqual([]);
    expect(reading.problems.map((p) => p.reason)).toEqual([
      'There are no sales for this stop.', 'A cancelled stop cannot have sales, orders or a sell-out time.', 'Sales cannot be below zero.',
      'The number of orders could not be read.', 'The event is not one of: none, nearby_event, holiday, school_break, other.',
      'The cancelled column needs yes or no.', 'The temperature could not be read.',
    ]);
  });

  test('a day with no location shows what was logged', () => {
    const reading = readExport(csv('date,gross_sales,orders', '2026-03-02,54,4', '2026-03-02,6,1'), US);
    expect(groupStops(reading, two).days).toMatchObject([{ date: '2026-03-02', sales_cents: 6000, orders: 5 }]);
  });

  test('a column ending in _cents holds cents', () => {
    const reading = readExport(csv('date,location_id,gross_sales_cents,transactions_count', `2026-03-02,${lot.id},54300,41`), US);
    const { groups } = groupStops(reading, two);
    expect(groups[0]).toMatchObject({ location_id: lot.id, gross_sales_cents: 54_300, transactions_count: 41 });
  });
});

test('refuses a file that is not a table', () => {
  expect(() => readExport('', US)).toThrow('The file is empty.');
  expect(() => readExport('Date,Amount\n', US)).toThrow('The file has no rows under its headings.');
  expect(() => readExport('Date,Amount\n"2026-03-02,5\n', US)).toThrow('The file could not be read as CSV.');
});
