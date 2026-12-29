// Reading an export into sales or logged stops. Nothing here knows about locations or the database.
import { parse } from 'csv-parse/sync';
import {
  CANCEL_REASONS, EVENT_FLAGS, IMPORT_FIELDS, WEATHER_CONDITIONS,
  type DateOrder, type ImportField, type ImportFormat, type ImportKind, type ImportProblem,
} from '@regulars/contracts';
import { detect, PRESETS } from './presets/index.ts';
import type { Preset } from './presets/types.ts';
import { joinDate, localFromInstant, MAX_CENTS, parseCents, parseNumber, parseTime, splitDate, type DateParts } from './values.ts';

export const MAX_ROWS = 200_000;

export class UnreadableFile extends Error {}

export type ReadOptions = {
  timezone: string;
  currency: string;
  format?: ImportFormat;
  kind?: ImportKind;
  columns?: Partial<Record<ImportField, string | null>>;
  date_order?: DateOrder;
};

type Source = { row: number; date: string; tag: string | null; /** Every cell, so a row can be told from another. */ raw: string };
/** One line of a sales file. */
export type Sale = Source & {
  time: string | null; cents: number; order: string | null; refund: boolean;
  /** Card type and last 4 digits, like "visa:1234". Never more of the number than that. */
  card: string | null;
};
/** One line of the owner's own log. */
export type LoggedStop = Source & {
  start_time: string | null; end_time: string | null;
  gross_sales_cents: number | null; transactions_count: number | null;
  sold_out_at: string | null; cancelled: boolean; cancel_reason: (typeof CANCEL_REASONS)[number] | null;
  event_flag: (typeof EVENT_FLAGS)[number]; event_note: string | null; notes: string | null;
  weather: { temp_c?: number; precip_mm?: number; wind_kph?: number; condition?: (typeof WEATHER_CONDITIONS)[number] };
};

export type Reading = {
  format: ImportFormat;
  kind: ImportKind;
  headers: string[];
  columns: Partial<Record<ImportField, string>>;
  missing: ImportField[];
  date_order: DateOrder;
  date_order_ambiguous: boolean;
  sample: Record<string, string>[];
  total: number;
  problems: ImportProblem[];
  sales: Sale[];
  stops: LoggedStop[];
};

/** The separator that appears most in the heading line, outside quotes. */
function delimiter(text: string): string {
  const line = text.slice(0, text.search(/[\r\n]|$/)).replace(/"[^"]*"/g, '');
  return [',', ';', '\t'].map((d) => [d, line.split(d).length] as const).sort((a, b) => b[1] - a[1])[0]![0];
}

function table(content: string) {
  const text = content.replace(/^\uFEFF/, '');
  if (!text.trim()) throw new UnreadableFile('The file is empty.');
  let records: { record: string[]; info: { records: number; empty_lines: number } }[];
  try {
    records = parse(text, {
      delimiter: delimiter(text), info: true, relax_column_count: true, skip_empty_lines: true, to: MAX_ROWS + 2,
    }) as unknown as typeof records;
  } catch {
    throw new UnreadableFile('The file could not be read as CSV.');
  }
  const [head, ...rows] = records;
  if (!head || !rows.length) throw new UnreadableFile('The file has no rows under its headings.');
  if (rows.length > MAX_ROWS) throw new UnreadableFile('That file has too many rows. Export a shorter date range.');
  return {
    headers: head.record.map((h) => h.trim()),
    // The row number a spreadsheet would show: the headings are row 1.
    rows: rows.map((r) => ({ row: r.info.records + r.info.empty_lines, cells: r.record.map((c) => c.trim()) })),
  };
}

function chooseColumns(headers: string[], preset: Preset, chosen: ReadOptions['columns'] = {}) {
  const lower = headers.map((h) => h.toLowerCase());
  const columns: Partial<Record<ImportField, string>> = {};
  for (const field of IMPORT_FIELDS) {
    const picked = chosen[field];
    if (picked === null) continue;
    const at = picked === undefined
      ? (preset.columns[field] ?? []).map((name) => lower.indexOf(name)).find((i) => i >= 0)
      : headers.indexOf(picked);
    if (at !== undefined && at >= 0) columns[field] = headers[at]!;
  }
  return columns;
}

function chooseOrder(dates: (DateParts | null)[], preset: Preset, options: ReadOptions) {
  const open = dates.filter((d) => d !== null && 'first' in d) as { first: number; second: number }[];
  const guess = preset.dateOrder ?? (options.currency === 'USD' ? 'mdy' : 'dmy');
  if (options.date_order) return { date_order: options.date_order, date_order_ambiguous: false };
  const dayFirst = open.some((d) => d.first > 12);
  const monthFirst = open.some((d) => d.second > 12);
  if (dayFirst !== monthFirst) return { date_order: dayFirst ? 'dmy' as const : 'mdy' as const, date_order_ambiguous: false };
  return { date_order: guess, date_order_ambiguous: open.length > 0 };
}

export function readExport(content: string, options: ReadOptions): Reading {
  const { headers, rows: read } = table(content);
  const preset = options.format ? PRESETS[options.format] : detect(headers);
  const kind = options.kind ?? preset.kind;
  // Our own download puts a ' before text a spreadsheet would run as a formula. It comes off again.
  const rows = kind === 'stops' ? read.map(({ row, cells }) => ({ row, cells: cells.map((c) => c.replace(/^'(?=[=+\-@])/, '')) })) : read;
  const columns = chooseColumns(headers, preset, options.columns);
  const missing = (['date', 'amount'] as const).filter((f) => !columns[f]);

  const index = (heading: string | undefined) => (heading === undefined ? -1 : headers.indexOf(heading));
  const at = Object.fromEntries(IMPORT_FIELDS.map((f) => [f, index(columns[f])])) as Record<ImportField, number>;
  const cell = (cells: string[], field: ImportField) => cells[at[field]] ?? '';
  const inCents = columns.amount?.toLowerCase().endsWith('_cents') ?? false;
  const money = (text: string) => {
    if (!inCents) return parseCents(text);
    return /^-?\d+$/.test(text) && Math.abs(Number(text)) <= MAX_CENTS ? Number(text) : null;
  };

  const dates = rows.map((r) => (at.date < 0 ? null : splitDate(cell(r.cells, 'date'))));
  const order = chooseOrder(dates, preset, options);

  const lower = headers.map((h) => h.toLowerCase());
  const matches = (cells: string[], rule: { headings: string[]; values: string[] }) =>
    rule.headings.some((h) => rule.values.includes((cells[lower.indexOf(h)] ?? '').toLowerCase()));

  const reading: Reading = {
    format: preset.format, kind, headers, columns, missing, ...order,
    sample: rows.slice(0, 5).map((r) => Object.fromEntries(headers.map((h, i) => [h, r.cells[i] ?? '']))),
    total: rows.length, problems: [], sales: [], stops: [],
  };
  if (missing.length) return reading;

  rows.forEach(({ row, cells }, i) => {
    const bad = (reason: string) => { reading.problems.push({ row, kind: 'bad', reason }); };
    const skip = preset.skip?.find((rule) => matches(cells, rule));
    if (skip) { reading.problems.push({ row, kind: 'skipped', reason: skip.reason }); return; }

    const parts = dates[i];
    if (!parts) return bad('The date could not be read.');
    let date = joinDate(parts, order.date_order);
    // A time in its own column wins over one inside the date cell.
    const timeText = cell(cells, 'time') || parts.rest.replace(/\s+([A-Z]{2,5}|[+-]\d{2}:?\d{2})$/, (zone) => (/[ap]\.?m/i.test(zone) ? zone : ''));
    let time = timeText ? parseTime(timeText) : null;
    if (parts.instant !== undefined && !cell(cells, 'time')) {
      if (Number.isNaN(parts.instant)) return bad('The time could not be read.');
      ({ date, time } = localFromInstant(parts.instant, options.timezone));
    }
    if (!date) return bad('The date could not be read.');
    if (timeText && !time) return bad('The time could not be read.');

    const source = { row, date, tag: cell(cells, 'location') || null, raw: JSON.stringify(cells) };

    if (kind === 'transactions') {
      const text = cell(cells, 'amount');
      if (!text) return bad('There is no amount.');
      const amount = money(text);
      if (amount === null) return bad('The amount could not be read.');
      const refund = amount < 0 || (preset.refunds ? matches(cells, preset.refunds) : false);
      reading.sales.push({ ...source, time, cents: refund ? -Math.abs(amount) : amount, order: cell(cells, 'order_id') || null, refund, card: card(cells) });
      return;
    }

    const stop = loggedStop(cells, time, source);
    if (typeof stop === 'string') return bad(stop);
    reading.stops.push(stop);
  });
  return reading;

  function card(cells: string[]): string | null {
    const digits = cell(cells, 'card_digits').replace(/\D/g, '').slice(-4);
    const brand = cell(cells, 'card_brand').toLowerCase().replace(/[^a-z]/g, '');
    return digits ? `${brand}:${digits.padStart(4, '0')}` : null;
  }

  /** A row of the owner's log, or why it was refused. */
  function loggedStop(cells: string[], start: string | null, source: Source): LoggedStop | string {
    const flag = cell(cells, 'cancelled').toLowerCase();
    if (!['', 'yes', 'no', 'true', 'false', 'y', 'n', '1', '0'].includes(flag)) return 'The cancelled column needs yes or no.';
    const cancelled = ['yes', 'true', 'y', '1'].includes(flag);

    const optionalTime = (field: ImportField) => (cell(cells, field) ? parseTime(cell(cells, field)) : null);
    const end_time = optionalTime('end_time');
    if (cell(cells, 'end_time') && !end_time) return 'The end time could not be read.';
    const sold_out_at = optionalTime('sold_out_at');
    if (cell(cells, 'sold_out_at') && !sold_out_at) return 'The sold-out time could not be read.';

    const amount = cell(cells, 'amount') ? money(cell(cells, 'amount')) : null;
    if (cell(cells, 'amount') && amount === null) return 'The amount could not be read.';
    if (amount !== null && amount < 0) return 'Sales cannot be below zero.';
    const count = cell(cells, 'orders');
    if (count && !(/^\d+$/.test(count) && Number(count) <= 100_000)) return 'The number of orders could not be read.';
    const orders = count ? Number(count) : null;
    if (cancelled && (amount || orders || sold_out_at)) return 'A cancelled stop cannot have sales, orders or a sell-out time.';
    if (!cancelled && amount === null) return 'There are no sales for this stop.';

    const choice = <T extends string>(field: ImportField, values: readonly T[]) => {
      const text = cell(cells, field).toLowerCase().replace(/[\s-]+/g, '_');
      return { text, value: values.find((v) => v === text) ?? null };
    };
    const reason = choice('cancel_reason', CANCEL_REASONS);
    if (reason.text && !reason.value) return `The cancel reason is not one of: ${CANCEL_REASONS.join(', ')}.`;
    if (reason.text && !cancelled) return 'Only a cancelled stop has a reason.';
    const event = choice('event_flag', EVENT_FLAGS);
    if (event.text && !event.value) return `The event is not one of: ${EVENT_FLAGS.join(', ')}.`;
    const condition = choice('condition', WEATHER_CONDITIONS);
    if (condition.text && !condition.value) return `The weather condition is not one of: ${WEATHER_CONDITIONS.join(', ')}.`;

    const weather: LoggedStop['weather'] = condition.value ? { condition: condition.value } : {};
    for (const [field, name, min, max] of [['temp_c', 'temperature', -90, 60], ['precip_mm', 'rainfall', 0, 2000], ['wind_kph', 'wind speed', 0, 500]] as const) {
      if (!cell(cells, field)) continue;
      const value = parseNumber(cell(cells, field));
      if (value === null || value < min || value > max) return `The ${name} could not be read.`;
      weather[field] = value;
    }

    const eventNote = cell(cells, 'event_note') || null;
    const notes = cell(cells, 'notes') || null;
    if ((eventNote?.length ?? 0) > 2000 || (notes?.length ?? 0) > 2000) return 'A note is longer than 2,000 characters.';
    return {
      ...source, start_time: start, end_time, gross_sales_cents: cancelled ? null : amount, transactions_count: cancelled ? null : orders,
      sold_out_at, cancelled, cancel_reason: reason.value, event_flag: event.value ?? 'none', event_note: eventNote, notes, weather,
    };
  }
}
