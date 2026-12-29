import type { Result } from '@regulars/contracts';
import { moneyFormat } from '@/lib/scenarios';
import { axis } from '@/lib/stats';

const W = 504, H = 178, BASE = 142;
type Counts = NonNullable<Result['weekly_distribution']>;

/** How often each weekly total came up in the model's runs: today's schedule in gray, the plan in orange. */
export function Curve({ counts, now, plan, currency }: { counts: Counts; now: number; plan: number; currency: string }) {
  const money = moneyFormat(currency);
  // The axis runs over the totals that came up at all often. One run in 500 would stretch it for nothing.
  const often = counts.baseline.flatMap((v, i) => (Math.max(v, counts.scenario[i] ?? 0) >= 0.002 ? [i] : []));
  const first = counts.start_cents + (often[0] ?? 0) * counts.bin_cents, end = counts.start_cents + ((often.at(-1) ?? 0) + 1) * counts.bin_cents;
  const { step } = axis(end - first), from = Math.floor(first / step) * step, top = Math.ceil(end / step) * step, x = (cents: number) => ((cents - from) / (top - from)) * W;
  // Each step is evened out with its neighbors, so chance bumps don't look like news.
  const points = (values: number[]) => values.map((v, i) => [x(counts.start_cents + (i + 0.5) * counts.bin_cents), ((values[i - 1] ?? 0) + 2 * v + (values[i + 1] ?? 0)) / 4] as const).filter(([at]) => at >= 0 && at <= W);
  const all = [points(counts.baseline), points(counts.scenario)], high = Math.max(...all.flat().map((p) => p[1])) || 1;
  const path = (points: (readonly [number, number])[]) => {
    const p = [[Math.max(0, x(first) - 1), 0], ...points, [Math.min(W, x(end) + 1), 0]].map(([a, v]) => [a!, BASE - (v! / high) * 112] as const);
    return p.slice(1).reduce((d, c, i) => {
      const a = p[i - 1] ?? p[i]!, b = p[i]!, e = p[i + 2] ?? c;
      return `${d}C${b[0] + (c[0] - a[0]) / 6} ${Math.min(BASE, b[1] + (c[1] - a[1]) / 6)} ${c[0] - (e[0] - b[0]) / 6} ${Math.min(BASE, c[1] - (e[1] - b[1]) / 6)} ${c.join(' ')}`;
    }, `M${p[0]!.join(' ')}`);
  };
  const right = plan >= now;
  const mark = (at: number, name: string, color: string, after: boolean) => (
    <><path d={`M${x(at)} 9V${BASE}`} stroke={color} strokeWidth="1.500" /><text x={x(at) + (after ? 6 : -6)} y="14" textAnchor={after ? 'start' : 'end'} style={{ fill: color, fontWeight: 650, fontSize: 13 }}>{name} {money(at)}</text></>
  );
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart mt-4" role="img" aria-label={`How likely each weekly sales total is. The middle is ${money(now)} now and ${money(plan)} with this plan.`}>
      <path d={path(all[0]!)} fill="#e4e7e7" stroke="#7b848a" strokeWidth="1.500" />
      <path d={path(all[1]!)} fill="var(--accent)" fillOpacity=".16" stroke="var(--accent)" strokeWidth="2.500" />
      <path d={`M0 ${BASE}H${W}`} stroke="var(--line-2)" />
      {mark(now, 'Now', 'var(--ink-2)', !right)}{mark(plan, 'Plan', 'var(--accent-ink)', right)}
      {Array.from({ length: Math.round((top - from) / step) + 1 }, (_, i) => from + i * step).map((v) => <text key={v} x={x(v)} y={BASE + 18} textAnchor={v === from ? 'start' : v === top ? 'end' : 'middle'}>{money(v)}</text>)}
      <text x={W} y={BASE + 34} textAnchor="end">weekly sales, taller means more likely</text>
    </svg>
  );
}
