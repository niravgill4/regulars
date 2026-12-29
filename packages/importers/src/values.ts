// Turning the text of a cell into money, dates and times. Each returns null when it cannot.
import type { DateOrder } from '@regulars/contracts';

/** The most a single cell can hold, matching the API's limit on a stop. */
export const MAX_CENTS = 100_000_000;

/** "$1,240.50", "1.240,50 €", "-$4", "($4.00)" and "1 240" all work. */
export function parseCents(text: string): number | null {
  let s = text.replace(/[\s\u00a0\u202f'’]/g, '').replace(/\u2212/g, '-');
  let negative = false;
  const bracketed = /^\((.*)\)$/.exec(s);
  if (bracketed) { negative = true; s = bracketed[1]!; }
  // A currency sign or code may sit on either side of the number.
  s = s.replace(/^([+-]?)(?:\p{Sc}|[A-Z]{3}|[A-Z]{1,2}\$|kr|Kč|zł)/u, '$1').replace(/(?:\p{Sc}|[A-Z]{3}|kr|Kč|zł)$/u, '');
  if (s.startsWith('-') || s.endsWith('-')) negative = true;
  s = s.replace(/^[+-]|-$/g, '');
  if (!/^(\d[\d.,]*|[.,]\d{1,2})$/.test(s)) return null;
  const last = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
  // One or two digits after the last separator are cents. Three are a thousands group.
  const decimal = last >= 0 && s.length - last - 1 <= 2;
  const groups = (decimal ? s.slice(0, last) : s).split(/[.,]/);
  if (groups.slice(1).some((g) => g.length !== 3)) return null;
  const cents = Number(groups.join('')) * 100 + (decimal ? Number(s.slice(last + 1).padEnd(2, '0')) : 0);
  if (!(cents <= MAX_CENTS)) return null;
  return negative && cents ? -cents : cents;
}

/** A plain number such as a temperature, with either kind of decimal mark. */
export function parseNumber(text: string): number | null {
  const s = text.trim().replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const two = (n: number) => String(n).padStart(2, '0');

/** "14:05", "14:05:33", "2:05 PM" and "2:05pm", as HH:MM. */
export function parseTime(text: string): string | null {
  const m = /^(\d{1,2})[:h](\d{2})(?::\d{2}(?:\.\d+)?)?\s*(?:([ap])\.?m\.?)?$/i.exec(text.trim());
  if (!m) return null;
  let hour = Number(m[1]);
  const half = m[3]?.toLowerCase();
  if (half) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (half === 'p' ? 12 : 0);
  }
  return hour < 24 && Number(m[2]) < 60 ? `${two(hour)}:${m[2]}` : null;
}

/** A date cell taken apart. `first` and `second` are day and month in an order not yet known. */
export type DateParts = {
  year: number;
  /** Whatever followed the date in the same cell. */
  rest: string;
  /** Set for a timestamp that says its own timezone. */
  instant?: number;
} & ({ month: number; day: number } | { first: number; second: number });

export function splitDate(text: string): DateParts | null {
  const s = text.trim().replace(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s+/i, '');
  const after = (length: number) => s.slice(length).replace(/^(\s*(,|T|at\b))?\s*/i, '');
  const year = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));
  const month = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;

  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(s);
  if (m) {
    const rest = after(m[0].length);
    const zoned = /^\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?\s*(Z|UTC|GMT|[+-]\d{2}:?\d{2})$/i.test(rest);
    const iso = zoned ? `${m[1]}-${two(Number(m[2]))}-${two(Number(m[3]))}T${rest.replace(/\s/g, '').replace(/(UTC|GMT)$/i, 'Z').replace(/([+-]\d{2})(\d{2})$/, '$1:$2')}` : null;
    return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]), rest, ...(iso ? { instant: Date.parse(iso) } : {}) };
  }
  m = /^(\d{1,2})([-/.])(\d{1,2})\2(\d{4}|\d{2})(?!\d)/.exec(s);
  if (m) {
    const parts = { year: year(m[4]!), rest: after(m[0].length) };
    // Dots are only written day first.
    return m[2] === '.' ? { ...parts, day: Number(m[1]), month: Number(m[3]) } : { ...parts, first: Number(m[1]), second: Number(m[3]) };
  }
  m = /^(\d{1,2})[-\s]([a-z]{3,9})\.?[-\s,]+(\d{4}|\d{2})(?!\d|:)/i.exec(s);
  if (m && month(m[2]!)) return { year: year(m[3]!), month: month(m[2]!), day: Number(m[1]), rest: after(m[0].length) };
  m = /^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/i.exec(s);
  if (m && month(m[1]!)) return { year: Number(m[3]), month: month(m[1]!), day: Number(m[2]), rest: after(m[0].length) };
  return null;
}

/** YYYY-MM-DD, or null for a day that is not on the calendar. */
export function joinDate(parts: DateParts, order: DateOrder): string | null {
  const [month, day] = 'month' in parts ? [parts.month, parts.day]
    : order === 'mdy' ? [parts.first, parts.second] : [parts.second, parts.first];
  const date = new Date(Date.UTC(parts.year, month - 1, day));
  const real = date.getUTCMonth() === month - 1 && date.getUTCDate() === day && parts.year >= 2000 && parts.year <= 2100;
  return real ? `${parts.year}-${two(month)}-${two(day)}` : null;
}

export function localFromInstant(instant: number, timeZone: string): { date: string; time: string } {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  });
  const p = Object.fromEntries(format.formatToParts(instant).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
