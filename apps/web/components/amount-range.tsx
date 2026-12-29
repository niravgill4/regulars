import type { Range } from '@regulars/contracts';
import type { Format } from '@/lib/scenarios';

const tone = (n: number, text: string) => (/\d*[1-9]/.test(text) ? (n < 0 ? 'text-loss' : 'text-gain') : '');

/** A change as "−$180 to +$60". Each end has its sign and its color. Breaks only between the two. */
export function ChangeRange({ range, format }: { range: Range; format: Format }) {
  const [low, high] = [format(range.p10), format(range.p90)];
  if (low === high) return <span className={`whitespace-nowrap ${tone(range.p50, low)}`}>{tone(range.p50, low) ? low : 'No change'}</span>;
  return <><span className={`whitespace-nowrap ${tone(range.p10, low)}`}>{low}</span> to <span className={`whitespace-nowrap ${tone(range.p90, high)}`}>{high}</span></>;
}
