// The likelihood curve behind a forecast: how often each weekly total came up in the model's runs.
import type { WeeklyDistribution } from '@regulars/contracts';

/** One run in 500 would stretch an axis for nothing, so totals rarer than this are left out. */
const RARE = 0.002;

/** The totals that came up at all often in either set of runs, in cents. */
export function oftenSpan({ baseline, scenario, start_cents, bin_cents }: WeeklyDistribution): [number, number] {
  const often = baseline.flatMap((v, i) => (Math.max(v, scenario[i] ?? 0) >= RARE ? [i] : []));
  return [start_cents + (often[0] ?? 0) * bin_cents, start_cents + ((often.at(-1) ?? 0) + 1) * bin_cents];
}

/** Each step as [middle in cents, share], evened out with its neighbors, so chance bumps don't look like news. */
export const evened = (values: number[], { start_cents, bin_cents }: Pick<WeeklyDistribution, 'start_cents' | 'bin_cents'>) =>
  values.map((v, i) => [start_cents + (i + 0.5) * bin_cents, ((values[i - 1] ?? 0) + 2 * v + (values[i + 1] ?? 0)) / 4] as const);

type Point = readonly [number, number];
/** A smooth line through points. `keep` holds the bends inside the drawing. */
export const smooth = (p: Point[], keep: (at: Point) => Point = (at) => at) => p.slice(1).reduce((d, c, i) => {
  const a = p[i - 1] ?? p[i]!, b = p[i]!, e = p[i + 2] ?? c;
  return `${d}C${[keep([b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6]), keep([c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6]), c].map((x) => x.join(' ')).join(' ')}`;
}, `M${p[0]!.join(' ')}`);
