import { describe, expect, it } from 'vitest';
import { IMPORT_MAX_CHARS } from '@regulars/contracts';
import { decode, openFile, twoWayDate } from '../lib/import-file.ts';

const bytes = (...parts: (string | number[])[]) => new Blob(parts.map((p) => (typeof p === 'string' ? p : new Uint8Array(p))));
const reason = async (blob: Blob) => { const r = await openFile(blob); return r.ok ? null : r.reason; };

describe('opening a file', () => {
  it('reads UTF-8, with or without a mark, and never shows the mark', () => {
    expect(decode(new TextEncoder().encode('\uFEFFdate,Café'))).toBe('date,Café');
    expect(decode(new TextEncoder().encode('date,Café'))).toBe('date,Café');
  });
  it('falls back to Windows text for a CSV saved from Excel', () => {
    expect(decode(new Uint8Array([0x43, 0x61, 0x66, 0xe9, 0x2c, 0x80]))).toBe('Café,€');
  });
  it('reads UTF-16 in both byte orders, with or without a mark', () => {
    expect(decode(new Uint8Array([0xff, 0xfe, 0x61, 0, 0x2c, 0]))).toBe('a,');
    expect(decode(new Uint8Array([0x61, 0, 0x2c, 0]))).toBe('a,');
    expect(decode(new Uint8Array([0xfe, 0xff, 0, 0x61, 0, 0x2c]))).toBe('a,');
  });
  it('says what to do about files that are not CSV', async () => {
    expect(await reason(bytes([0x50, 0x4b, 3, 4, 0]))).toContain('save the sheet as CSV');
    expect(await reason(bytes('%PDF-1.7'))).toContain('PDF');
    expect(await reason(bytes())).toContain('empty');
    expect(await reason(bytes('  \n'))).toContain('empty');
  });
  it('accepts the largest file and refuses one character more', async () => {
    expect(await reason(bytes('a'.repeat(IMPORT_MAX_CHARS)))).toBeNull();
    expect(await reason(bytes('a'.repeat(IMPORT_MAX_CHARS + 1)))).toContain('too big');
  });
});

describe('a date that reads two ways', () => {
  it('gives both readings', () => {
    expect(twoWayDate(['3/4/2026'])).toEqual({ text: '3/4/2026', mdy: '2026-03-04', dmy: '2026-04-03' });
    expect(twoWayDate(['05-06-26 11:30'])).toEqual({ text: '05-06-26', mdy: '2026-05-06', dmy: '2026-06-05' });
  });
  it('skips dates that settle nothing', () => {
    expect(twoWayDate(['3/3/2026', '2026-03-04', '3/25/2026', '', '7/8/2026'])?.text).toBe('7/8/2026');
    expect(twoWayDate(['2026-03-04', '3/3/2026'])).toBeNull();
  });
});
