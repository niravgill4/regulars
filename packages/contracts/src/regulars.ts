// The words for how many regulars a change keeps. The results page, the compare page and the written summary share them.
import type { Range } from './scenarios.ts';

const each = (n: number) => (n < 0 ? 'fewer' : 'more');

/**
 * `delta.retention` in words, out of every 100 regulars. The share by itself sits near 100% with or without the
 * change, which reads as a promise; the difference is what the change does. Null when it rounds to nothing.
 */
export function regularsChange(delta: Range): { range: string; likely: string } | null {
  const [low, likely, high] = [delta.p10, delta.p50, delta.p90].map((v) => Math.round(v * 100) || 0) as [number, number, number];
  if (!low && !high) return null;
  const size = Math.abs;
  const range = low === high ? `about ${size(low)} ${each(low)}`
    : low < 0 && high > 0 ? `${size(low)} fewer to ${high} more`
      : high <= 0 ? `${size(high)} to ${size(low)} fewer` : `${low} to ${high} more`;
  return { range, likely: likely ? `${size(likely)} ${each(likely)}` : 'no difference' };
}
