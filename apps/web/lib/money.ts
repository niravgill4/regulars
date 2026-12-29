// Money is whole cents everywhere, as in the data model.
export function formatMoney(cents: number, currency: string, signed = false) {
  const text = new Intl.NumberFormat(undefined, {
    style: 'currency', currency, currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: cents % 100 ? 2 : 0,
  }).format(Math.abs(cents) / 100);
  return sign(cents, signed) + text;
}
const sign = (n: number, signed: boolean) => (n < 0 ? '\u2212' : signed && n > 0 ? '+' : '');
export const formatCount = (n: number, signed = false) => sign(n, signed) + new Intl.NumberFormat().format(Math.abs(n));

export const currencySymbol = (currency: string) =>
  new Intl.NumberFormat(undefined, { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }).formatToParts(0).find((p) => p.type === 'currency')!.value;

/** Reads "1,240.50", "1240,50", "1.240,50" and "1 240". Returns null when it is not an amount. */
export function parseMoney(text: string): number | null {
  const s = text.replace(/[\s\u00a0'’]/g, '').replace(/^\p{Sc}|\p{Sc}$/gu, '');
  if (!/^\d[\d.,]*$/.test(s)) return null;
  const last = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
  const tail = last < 0 ? '' : s.slice(last + 1);
  // One or two digits after the last separator are cents. Three are a thousands group.
  const isDecimal = last >= 0 && tail.length <= 2;
  const whole = (isDecimal ? s.slice(0, last) : s).replace(/[.,]/g, '');
  const groups = (isDecimal ? s.slice(0, last) : s).split(/[.,]/);
  if (groups.slice(1).some((g) => g.length !== 3)) return null;
  const cents = Number(whole) * 100 + (isDecimal ? Number(tail.padEnd(2, '0')) : 0);
  return cents <= 100_000_000 ? cents : null;
}
