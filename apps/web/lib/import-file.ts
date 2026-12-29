// Opening the owner's file on this phone, before anything is sent.
import { IMPORT_MAX_CHARS } from '@regulars/contracts';

const megabytes = (n: number) => `${Math.ceil(n / 1_000_000)} MB`;
const tooBig = (size: string) => `This file is too big. We can read about ${megabytes(IMPORT_MAX_CHARS)}, and this one is ${size}. Export a shorter range of dates, like six months, and import each part.`;

const starts = (bytes: Uint8Array, ...head: number[]) => head.every((b, i) => bytes[i] === b);

/** Spreadsheet programs save CSV in several encodings. Anything that is not Unicode is read as Windows text, which Excel writes. */
export function decode(bytes: Uint8Array): string {
  if (starts(bytes, 0xff, 0xfe) || (bytes[0] && bytes[1] === 0)) return new TextDecoder('utf-16le').decode(bytes);
  if (starts(bytes, 0xfe, 0xff) || (bytes[0] === 0 && bytes[1])) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

export type Opened = { ok: true; content: string } | { ok: false; reason: string };

/** The text of a file, or why it cannot be used, in the owner's words. */
export async function openFile(file: Blob): Promise<Opened> {
  const no = (reason: string) => ({ ok: false as const, reason });
  if (!file.size) return no('This file is empty.');
  // No encoding takes more than four bytes a character, so a bigger file cannot fit. The rest is checked once it is read.
  if (file.size > IMPORT_MAX_CHARS * 4) return no(tooBig(megabytes(file.size)));
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    return no('This device couldn’t open the file. Save it to the device first, then choose it again.');
  }
  if (starts(bytes, 0x50, 0x4b, 3, 4) || starts(bytes, 0xd0, 0xcf, 0x11, 0xe0)) return no('This is a spreadsheet or zip file. Open it, save the sheet as CSV, then choose that file.');
  if (starts(bytes, 0x25, 0x50, 0x44, 0x46)) return no('This is a PDF. Export your sales as a CSV file instead.');
  const content = decode(bytes);
  if (content.length > IMPORT_MAX_CHARS) return no(tooBig(megabytes(content.length)));
  return content.trim() ? { ok: true, content } : no('This file is empty.');
}

/** A date from the file that reads two ways, such as 3/4/2026, with both readings as YYYY-MM-DD. */
export function twoWayDate(cells: string[]): { text: string; mdy: string; dmy: string } | null {
  for (const cell of cells) {
    const m = /(?<!\d)(\d{1,2})[-/](\d{1,2})[-/](\d{4}|\d{2})(?!\d)/.exec(cell);
    if (!m) continue;
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === b || a < 1 || b < 1 || a > 12 || b > 12) continue;
    const year = m[3]!.length === 2 ? `20${m[3]}` : m[3];
    const iso = (month: number, day: number) => `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return { text: m[0], mdy: iso(a, b), dmy: iso(b, a) };
  }
  return null;
}
