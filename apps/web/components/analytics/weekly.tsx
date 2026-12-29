'use client';
import type { ModelStatus, Range, Stop } from '@regulars/contracts';
import { addDays, formatDate } from '@/lib/dates';
import { rangeText, type Format } from '@/lib/scenarios';
import { axis } from '@/lib/stats';
import { useWidth } from '@/lib/use-width';
import { useTip } from '../tip';

const H = 300, LEFT = 58, BASE = H - 26, TOP = 14;
const short = (date: string) => formatDate(date, { month: 'short', day: 'numeric' });

/**
 * One figure week by week. For the whole truck's sales it goes on into the weeks ahead, and shows what the
 * model had expected in the weeks it was tested on, so its record is in plain sight.
 */
export function Weekly({ weeks, stops, label, of, format, model, open }: {
  weeks: string[]; stops: Stop[]; label: string; of: (stops: Stop[]) => number | null; format: Format; model: ModelStatus['weekly_sales'];
  /** This week still has days to come. */
  open: boolean;
}) {
  const [box, width] = useWidth<HTMLDivElement>();
  const tip = useTip();
  const values = weeks.map((w) => { const here = stops.filter((s) => s.date >= w && s.date <= addDays(w, 6)); return here.length ? of(here) : null; });
  const past = new Map(model?.past.map((p) => [p.week, p])), last = weeks.at(-1)!;
  const next = model?.next.filter((n) => n.week > last) ?? [];
  const count = weeks.length + next.length;
  const { top, step } = axis(Math.max(...values.map((v) => v ?? 0), ...[...past.values(), ...next].map((r) => r.p90)));
  const slot = (width - LEFT) / count, x = (i: number) => LEFT + (i + 0.5) * slot, y = (v: number) => BASE - (v / top) * (BASE - TOP);
  const band = (rows: { i: number; r: Range }[]) => `M${rows.map(({ i, r }) => `${x(i)} ${y(r.p90)}`).join('L')}L${[...rows].reverse().map(({ i, r }) => `${x(i)} ${y(r.p10)}`).join('L')}Z`;
  const tested = weeks.flatMap((w, i) => { const r = past.get(w); return r ? [{ i, r }] : []; }), ahead = next.map((r, i) => ({ i: weeks.length + i, r }));
  const points = values.flatMap((v, i) => (v === null ? [] : [{ i, v }]));
  // The model was tested on runs of seven days that need not start on a Monday, so its own actual figure goes beside its range.
  const tried = (r: Range & { actual_cents: number }) => `Model test: expected ${rangeText(r, format)}, got ${format(r.actual_cents)}`;
  const shifted = tested.some(({ i, r }) => values[i] !== null && format(values[i]!) !== format(r.actual_cents));
  const every = Math.ceil(64 / Math.max(1, slot)), split = LEFT + weeks.length * slot, end = next.at(-1);
  return (
    <figure>
      <div ref={box} className="mt-3 h-[300px]">
        {width > 0 && (
          <svg width={width} height={H} className="chart" role="img" aria-label={`${label} by week from ${short(weeks[0]!)}.${end ? ` The forecast for the ${next.length} weeks ahead is ${rangeText(end, format)} a week by the end.` : ''} The figures are in the table below.`}>
            {Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step).map((v) => <g key={v}><path d={`M${LEFT} ${y(v)}H${width}`} stroke={v ? '#e9ecec' : 'var(--line-2)'} /><text x="0" y={y(v) + 4}>{format(v)}</text></g>)}
            {tested.length > 1 && <path d={band(tested)} fill="var(--range)" />}
            {ahead.length > 1 && (
              <>
                <path d={band(ahead)} fill="var(--accent)" fillOpacity=".14" />
                <path d={`M${ahead.map(({ i, r }) => `${x(i)} ${y(r.p50)}`).join('L')}`} fill="none" stroke="var(--accent)" strokeWidth="2" strokeDasharray="2 5" strokeLinecap="round" />
                <path d={`M${split} 0V${BASE}`} stroke="var(--ink)" strokeDasharray="3 3" />
                <text x={split + 8} y="10" style={{ fill: 'var(--ink)', fontWeight: 650 }}>Next {next.length} weeks</text>
                {end && slot * next.length > 210 && <text x={width} y={y(Math.max(...next.map((n) => n.p90))) - 8} textAnchor="end">{rangeText(end, format)} a week</text>}
              </>
            )}
            {points.slice(1).map((p, n) => { const from = points[n]!, gap = p.i - from.i > 1; return <path key={p.i} d={`M${x(from.i)} ${y(from.v)}L${x(p.i)} ${y(p.v)}`} stroke={gap ? '#aeb5b8' : 'var(--ink)'} strokeWidth={gap ? 1.5 : 2.5} strokeDasharray={gap ? '4 4' : undefined} strokeLinecap="round" />; })}
            {points.map(({ i, v }) => { const partly = open && i === weeks.length - 1; return <circle key={i} cx={x(i)} cy={y(v)} r={partly ? 5 : slot < 12 ? 2.5 : 3.5} fill={partly ? '#fff' : 'var(--ink)'} stroke="var(--ink)" strokeWidth={slot < 12 ? 1 : 2} />; })}
            {[...weeks, ...next.map((n) => n.week)].map((w, i) => i % every === 0 && x(i) + 24 <= width && <text key={w} x={x(i)} y={H - 4} textAnchor="middle">{short(w)}</text>)}
            {weeks.map((w, i) => {
              const v = values[i]!, r = past.get(w);
              return <rect key={w} x={x(i) - slot / 2} width={slot} height={BASE} fill="transparent" {...tip([`Week of ${short(w)}: ${v === null ? 'no stops' : format(v)}${open && i === weeks.length - 1 && v !== null ? ' so far' : ''}`, r && tried(r)].filter(Boolean).join('\n'))} />;
            })}
            {ahead.map(({ i, r }, n) => <rect key={i} x={x(i) - slot / 2} width={slot} height={BASE} fill="transparent" {...tip(`Week of ${short(next[n]!.week)}\n${rangeText(r, format)}, most likely ${format(r.p50)}`)} />)}
          </svg>
        )}
      </div>
      <figcaption className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-small text-ink-2">
        <Key className="h-0.75 bg-ink">{label} each week</Key>
        {tested.length > 1 && <Key className="h-3 bg-range">What the model expected</Key>}
        {ahead.length > 1 && <Key className="h-3 bg-accent/20">Forecast range, if nothing changes</Key>}
        {shifted && <span>The model’s test weeks don’t start on a Monday, so they can differ a little from yours.</span>}
        {points.slice(1).some((p, n) => p.i - points[n]!.i > 1) && <span>Dashed gray lines skip weeks without a stop.</span>}
      </figcaption>
      <details className="mt-1">
        <summary className="flex min-h-11 w-fit items-center text-small font-bold hover:underline md:min-h-8">See the figures</summary>
        <div className="max-h-80 max-w-xl overflow-y-auto" tabIndex={0} role="region" aria-label={`${label} by week`}>
          <table className="w-full text-left"><thead className="text-small text-ink-3"><tr className="border-b border-line-2"><th scope="col" className="py-1.5 font-normal">Week of</th><th scope="col" className="text-right font-normal">{label}</th>{model && <th scope="col" className="pl-3 text-right font-normal">Model’s test</th>}</tr></thead>
            <tbody>{[...next].reverse().map((r) => <tr key={r.week} className="border-b border-line"><th scope="row" className="py-1.5 font-normal">{short(r.week)}</th><td className="text-right text-ink-3">Ahead</td><td className="num pl-3 text-right">{rangeText(r, format)}</td></tr>)}
              {weeks.map((w, i) => { const r = past.get(w), v = values[i]!; return <tr key={w} className="border-b border-line"><th scope="row" className="py-1.5 font-normal">{short(w)}</th><td className="num text-right">{v === null ? 'No stops' : format(v)}</td>{model && <td className="num pl-3 text-right">{r ? `${rangeText(r, format)}, got ${format(r.actual_cents)}` : ''}</td>}</tr>; }).reverse()}</tbody></table>
        </div>
      </details>
    </figure>
  );
}

const Key = ({ className, children }: { className: string; children: React.ReactNode }) => <span className="flex items-center gap-2"><span aria-hidden className={`w-4.5 rounded-xs ${className}`} />{children}</span>;
