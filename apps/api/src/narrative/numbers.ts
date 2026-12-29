export type NumberToken = { kind: 'money' | 'percent' | 'time' | 'number' | 'word'; sign: '+' | '-' | ''; value: number; text: string };

// Case-insensitive literal: each ASCII letter becomes [xX]. Used so the main regex stays case-sensitive
// (the three-letter currency code must be uppercase).
const ci = (s: string): string =>
  [...s].map((c) => (/[a-z]/.test(c) ? `[${c}${c.toUpperCase()}]` : c)).join('');

const WORD_VALUES: Record<string, number> = {
  zero: 0,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  hundred: 100,
  thousand: 1000,
  million: 1000000,
  dozen: 12,
  half: 0.5,
  twice: 2,
  double: 2,
  doubled: 2,
  doubles: 2,
  triple: 3,
  tripled: 3,
  couple: 2,
};

const NOT_WORD_CHAR = String.raw`(?![\p{L}\p{N}])`;
const NOT_WORD_BEFORE = String.raw`(?<![\p{L}\p{N}])`;

// A sign: "+" or U+2212 always; hyphen-minus or en dash only when not glued to a letter or digit.
const SIGN = String.raw`(?:[+\u2212]|${NOT_WORD_BEFORE}[\u2013-])?`;
const NUM = String.raw`(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)`;
const CODE = String.raw`${NOT_WORD_BEFORE}[A-Z]{3}[ \u00a0]`;
const TIME = String.raw`(?<![\d:])(?:[01]?\d|2[0-3]):[0-5]\d(?![\d:])`;
const MONEY = String.raw`${SIGN}(?:\p{Sc}[ \u00a0]?${SIGN}${NUM}|${CODE}${NUM}|${NUM}[ \u00a0]?\p{Sc})`;
const PERCENT = String.raw`${SIGN}${NUM}[ \u00a0]?(?:%|${ci('per')}[ \u00a0]${ci('cent')}${NOT_WORD_CHAR}|${ci('percent')}${NOT_WORD_CHAR})`;
const ONE_NOUNS = ['stop', 'stops', 'order', 'orders', 'visit', 'visits', 'week', 'weeks', 'regular', 'regulars', 'customer', 'customers', 'percent', 'dollar', 'dollars'];
const ONE = String.raw`${ci('one')}(?=[ \u00a0]+(?:${ONE_NOUNS.map(ci).join('|')})${NOT_WORD_CHAR})`;
const WORD = String.raw`${NOT_WORD_BEFORE}(?:${[...Object.keys(WORD_VALUES)].map(ci).join('|')}|${ONE})${NOT_WORD_CHAR}`;
const PLAIN_NUMBER = String.raw`${SIGN}${NUM}`;

const TOKEN_RE = new RegExp(`${TIME}|${MONEY}|${PERCENT}|${WORD}|${PLAIN_NUMBER}`, 'gu');

const SIGN_CHAR = /[+\u2212\u2013-]/;
const SIGN_OF_TEXT = /^[+\u2212\u2013-]|(?<=\p{Sc}[ \u00a0]?)[+\u2212\u2013-]/u;

function signOf(text: string): NumberToken['sign'] {
  const m = SIGN_OF_TEXT.exec(text);
  if (!m || !SIGN_CHAR.test(m[0])) return '';
  return m[0] === '+' ? '+' : '-';
}

function classify(text: string): NumberToken {
  const sign = signOf(text);
  if (/^\d{1,2}:\d{2}$/.test(text)) {
    const [h, m] = text.split(':') as [string, string];
    return { kind: 'time', sign: '', value: Number(h) * 60 + Number(m), text };
  }
  const digits = /\d[\d,]*(?:\.\d+)?/.exec(text)?.[0];
  if (/\p{Sc}/u.test(text) || /^[+\u2212\u2013-]?[A-Z]{3}[ \u00a0]/.test(text)) {
    return { kind: 'money', sign, value: Number(digits!.replace(/,/g, '')), text };
  }
  if (/%|per[ \u00a0]cent|percent/i.test(text)) {
    return { kind: 'percent', sign, value: Number(digits!.replace(/,/g, '')), text };
  }
  if (/^\p{L}/u.test(text)) {
    return { kind: 'word', sign: '', value: WORD_VALUES[text.toLowerCase()] ?? 1, text };
  }
  return { kind: 'number', sign, value: Number(digits!.replace(/,/g, '')), text };
}

export function extractNumbers(text: string): NumberToken[] {
  return [...text.matchAll(TOKEN_RE)].map((m) => classify(m[0]));
}
