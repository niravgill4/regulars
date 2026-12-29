import type { Range, WeeklyDistribution } from '@regulars/contracts';
import { spread } from '@/lib/compare';
import { evened, oftenSpan, smooth } from '@/lib/curve';
import { axis } from '@/lib/stats';
import type { Format } from '@/lib/scenarios';

export const TALL = 268;
const TOP = 12, BASE = TALL - 12;

export type Side = { range: Range; shares: number[] | null; bins: Pick<WeeklyDistribution, 'start_cents' | 'bin_cents'> | null };
/** One scale of weekly sales for every column, so the same height is the same money. */
export function scaleOf(sides: Side[], spans: WeeklyDistribution[]) {
  const ends = [...spans.flatMap(oftenSpan), ...sides.flatMap(({ range }) => [range.p10, range.p90])];
  const least = Math.min(...ends), most = Math.max(...ends);
  const { step } = axis(Math.max(most - least, 100), 5), from = Math.max(0, Math.floor(least / step) * step), to = Math.ceil(most / step) * step;
  const y = (cents: number) => BASE - ((cents - from) / (to - from || 1)) * (BASE - TOP);
  return { y, ticks: Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step) };
}
export type Scale = ReturnType<typeof scaleOf>;
export const tallest = (sides: Side[]) => Math.max(...sides.flatMap(({ shares, bins }) => (shares && bins ? evened(shares, bins).map((p) => p[1]) : [])), 0) || 1;

/** The likelihood curve turned on its side: higher is more sales, wider is more likely. The darker part is the forecast range. */
export function ColumnCurve({ side, scale, high, now, plan, money }: { side: Side; scale: Scale; high: number; now: number; plan: boolean; money: Format }) {
  const { y, ticks } = scale, { range, shares, bins } = side;
  const color = plan ? 'var(--accent)' : '#7b848a';
  const [top, bottom] = [y(range.p90), y(range.p10)], clip = `range-${Math.round(top * 10)}-${Math.round(bottom * 10)}-${plan ? 'p' : 'n'}`;
  let path: string | null = null;
  if (shares && bins) {
    const points = evened(shares, bins).filter(([, v]) => v > high * 0.004).map(([cents, v]) => [(v / high) * 100, y(cents)] as const);
    const [first, last] = [points[0], points.at(-1)];
    if (first && last) path = smooth([[0, Math.min(BASE, first[1] + 4)], ...points, [0, Math.max(TOP, last[1] - 4)]], ([x, at]) => [Math.max(0, x), Math.min(BASE, Math.max(TOP, at))]);
  }
  const labels = spread([y(range.p90), y(range.p50), y(range.p10)], 19, TOP - 4, BASE + 2);
  return (
    <div className="relative" style={{ height: TALL }}>
      <svg viewBox={`0 0 160 ${TALL}`} preserveAspectRatio="none" aria-hidden className="absolute inset-0 size-full">
        {ticks.map((v) => <path key={v} d={`M0 ${y(v)}H160`} stroke="#e9ecec" vectorEffect="non-scaling-stroke" />)}
        <clipPath id={clip}><rect x="0" y={top} width="160" height={Math.max(1, bottom - top)} /></clipPath>
        {path ? (
          <>
            <path d={path} fill={color} fillOpacity=".12" />
            <path d={path} fill={color} fillOpacity=".26" clipPath={`url(#${clip})`} />
            <path d={path} fill="none" stroke={color} strokeWidth={plan ? 2.5 : 1.5} vectorEffect="non-scaling-stroke" />
          </>
        ) : <rect x="0" y={top} width="22" height={Math.max(2, bottom - top)} fill={color} fillOpacity=".38" />}
        <path d={`M0 ${y(now)}H160`} stroke="var(--ink-2)" strokeWidth="1.5" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
        {plan && <path d={`M0 ${y(range.p50)}H104`} stroke="var(--accent)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />}
      </svg>
      {[range.p90, range.p50, range.p10].map((v, i) => (
        <span key={i} aria-hidden className={`num absolute left-[67%] -translate-y-1/2 rounded-sm bg-paper px-1 leading-none whitespace-nowrap ${i === 1 ? `text-lead font-bold ${plan ? 'text-accent-ink' : ''}` : 'text-small text-ink-3'}`} style={{ top: labels[i] }}>{money(v)}</span>
      ))}
    </div>
  );
}
