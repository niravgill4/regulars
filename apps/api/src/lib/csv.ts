// CSV for a spreadsheet (RFC 4180).

export type Cell = string | number | boolean | null | undefined;

/** A spreadsheet runs a cell starting with one of these as a formula. A signed number or time offset is fine. */
const FORMULA = /^[=+\-@\t\r]/;
const PLAIN = /^[+-]?\d+(\.\d+)?$|^[+-]\d\d:\d\d$/;

function cell(value: Cell): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  let text = String(value);
  if (typeof value === 'string' && FORMULA.test(text) && !PLAIN.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** One row per record, with the columns as given. The mark at the start tells Excel the file is UTF-8. */
export function toCsv<C extends string>(columns: readonly C[], rows: Partial<Record<C, Cell>>[]): string {
  return `\uFEFF${[columns, ...rows.map((row) => columns.map((c) => row[c]))].map((line) => line.map(cell).join(',')).join('\r\n')}\r\n`;
}
