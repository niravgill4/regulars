// Every number in a summary must be one the result already states, written the same way:
// same sign, same unit. Anything else and the summary is not used.
import { extractNumbers, type NumberToken } from './numbers.ts';

const key = (t: NumberToken) =>
  `${t.kind}|${t.sign}|${t.value}|${t.kind === 'money' ? t.text.replace(/[\d.,\s+\u2212\u2013-]/g, '') : ''}`;

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Location names may hold digits ("Pier 39"), which are not claims about the forecast. */
const withoutNames = (text: string, names: string[]) =>
  [...names].filter((name) => /\p{L}/u.test(name)).sort((a, b) => b.length - a.length).reduce(
    (out, name) => out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escaped(name)}(?![\\p{L}\\p{N}])`, 'gu'), ' '), text);

/** Words for an amount that carry no figure to check. */
const VAGUE = /\b(hundreds|thousands|millions|billions?|trillions?|dozens|halv\w*|quarters?|thirds?|quadrupl\w*|\w+fold)\b/giu;
/** Written after a number, these change what it says. */
const MAGNITUDE = /^(\p{L}|[ \u00a0-](k|m|bn|mn|billion|trillion|grand|times)(?![\p{L}\p{N}]))/iu;
/** A plus or minus in front of a number, possibly with a currency word between them. */
const SIGN = /(?<![\p{L}\p{N}])[+\u2212\u2013-](?=[^\s\d]{0,4}[ \u00a0]?\d)/gu;

/** The numbers in text that the facts do not state. Empty means it passes. */
export function unknownNumbers(text: string, facts: string[], names: string[]): string[] {
  const known = withoutNames(facts.join('\n'), names);
  const allowed = new Set(extractNumbers(known).map(key));
  const said = withoutNames(text, names);
  const unknown: string[] = [];
  const spans: [number, number][] = [];
  let from = 0;
  for (const token of extractNumbers(said)) {
    const start = said.indexOf(token.text, from);
    from = start + token.text.length;
    spans.push([start, from]);
    const after = said.slice(from).match(MAGNITUDE)?.[0];
    if (!allowed.has(key(token))) unknown.push(token.text);
    else if (after) unknown.push(token.text + after);
  }
  // A sign that no number took with it would not have been checked at all.
  for (const sign of said.matchAll(SIGN)) {
    if (!spans.some(([a, b]) => sign.index >= a && sign.index < b)) unknown.push(said.slice(sign.index, sign.index + 8));
  }
  for (const [word] of said.matchAll(VAGUE)) {
    if (!known.toLowerCase().includes(word.toLowerCase())) unknown.push(word);
  }
  return unknown;
}
