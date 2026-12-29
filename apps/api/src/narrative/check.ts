// Every number in a summary must be one the result already states, written the same way:
// same sign, same unit. Anything else and the summary is not used.
import { extractNumbers, type NumberToken } from './numbers.ts';

const key = (t: NumberToken) =>
  `${t.kind}|${t.sign}|${t.value}|${t.kind === 'money' ? t.text.replace(/[\d.,\s+\u2212\u2013-]/g, '') : ''}`;

/** Location names may hold digits ("Pier 39"), which are not claims about the forecast. */
const withoutNames = (text: string, names: string[]) =>
  [...names].sort((a, b) => b.length - a.length).reduce((out, name) => (name ? out.split(name).join(' ') : out), text);

/** The numbers in text that the facts do not state. Empty means it passes. */
export function unknownNumbers(text: string, facts: string[], names: string[]): string[] {
  const allowed = new Set(extractNumbers(withoutNames(facts.join('\n'), names)).map(key));
  return extractNumbers(withoutNames(text, names)).filter((t) => !allowed.has(key(t))).map((t) => t.text);
}
