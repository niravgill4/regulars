'use client';
import type { Range, Result } from '@regulars/contracts';
import { formatHours } from '@/lib/dates';
import { changed, takesTurns, type Card } from '@/lib/planner';
import { countFormat, moneyFormat, rainOptions, rangeText, shareFormat, WEEKDAY_NAMES, type Format } from '@/lib/scenarios';
import { usesFahrenheit } from '@/lib/words';
import { ChangeRange } from '../amount-range';
import { beats, lean } from '../planner/results';
import { useRegulars } from '../store-provider';
import { ColumnCurve, scaleOf, TALL, tallest, type Scale, type Side } from './column-curve';
import type { Comparison } from './use-compare';

/** One question, answered for today's week and for each plan. `flush` rows have no line above; `wide` ones touch their neighbors. */
export type Row = { key: string; label: React.ReactNode; now: React.ReactNode; plans: React.ReactNode[]; flush?: boolean; wide?: boolean; narrow?: { label: string; content: React.ReactNode } };
export type Group = { key: string; title: string | null; rows: Row[] };

const quiet = (text: string) => <span className="text-ink-3">{text}</span>;

/** All the rows of the comparison, for the table and for the phone's blocks alike. */
export function useRows({ columns, newest, week }: Comparison): Group[] {
  const { vendor, locations } = useRegulars();
  if (!vendor || !columns.length) return [];
  const money = moneyFormat(vendor.currency), moneyChange = moneyFormat(vendor.currency, true), countChange = countFormat(true);
  const results = columns.map(({ result }) => (result && typeof result === 'object' ? result : null));
  const each = (cell: (r: Result, i: number) => React.ReactNode) => results.map((r, i) => (r ? cell(r, i) : null));
  const any = (has: (r: Result) => unknown) => results.some((r) => r && has(r));
  const groups: Group[] = [];

  if (any((r) => r.delta.revenue_cents)) {
    const now = newest?.baseline.weekly.revenue_cents ?? null;
    const rows: Row[] = [{
      key: 'change', label: <>Change in weekly sales</>, flush: true, now: null,
      plans: each((r) => (r.delta.revenue_cents ? <Change range={r.delta.revenue_cents} format={moneyChange} /> : quiet('Not available'))),
    }];
    if (now) rows.push(chart(results, newest!, now, money, columns.map((x) => x.scenario.name)));
    if (any((r) => r.better_share !== null)) {
      rows.push({
        key: 'beats', label: 'Beats your week now', now: null,
        plans: each((r) => (r.better_share === null ? quiet('Not available') : (
          <><p>{beats(r.better_share)}</p><span aria-hidden className="mt-2 block h-1.5 overflow-hidden rounded-pill bg-line"><span className="block h-full rounded-pill bg-accent" style={{ width: `${r.better_share * 100}%` }} /></span></>
        ))),
      });
    }
    groups.push({ key: 'sales', title: null, rows });
  } else if (newest) groups.push({ key: 'sales', title: null, rows: [{ key: 'change', label: 'Change in weekly sales', flush: true, now: null, plans: each(() => quiet('Not available. The model needs sales figures on your stops.')) }] });

  if (week && (week.days.length || week.prices || week.rain)) {
    const place = (id: string) => locations.find((l) => l.id === id)?.name ?? 'A location you removed';
    const day = (cards: Card[], plan: boolean) => (cards.length ? <div className="space-y-2">{cards.map((c) => <Stop key={c.key} card={c} name={place(c.location)} plan={plan} />)}</div> : quiet('No stop'));
    const inches = usesFahrenheit(vendor.timezone);
    groups.push({
      key: 'week', title: 'What’s different in the week',
      rows: [
        ...week.days.map((d): Row => ({ key: d.weekday, label: WEEKDAY_NAMES[d.weekday], now: day(d.now, false), plans: d.plans.map((p) => (p.changed ? day(p.cards, true) : quiet('Same as now'))) })),
        ...(week.prices ? [{ key: 'prices', label: 'Prices', now: 'As they are', plans: week.plans.map(({ plan }) => (plan.percent ? <Different>{plan.percent > 0 ? 'Up' : 'Down'} {Math.abs(plan.percent)}%</Different> : quiet('Same as now'))) }] : []),
        ...(week.rain ? [{ key: 'rain', label: 'Rainy days', now: 'Go out', plans: week.plans.map(({ plan }) => (plan.rain === null ? quiet('Same as now') : <Different>Stay home<span className="block text-small font-normal text-ink-2">{rainOptions(inches, String(plan.rain)).find((o) => o.value === String(plan.rain))!.label}</span></Different>)) }] : []),
      ],
    });
  }

  const places = new Map(results.flatMap((r) => r?.by_location.filter((l) => l.effect !== 'unchanged').map((l) => [l.location_id, l.name] as const) ?? []));
  if (places.size) {
    const effect = (r: Result | null, id: string) => r?.by_location.find((l) => l.location_id === id);
    const most = Math.max(1, ...results.flatMap((r) => [...places.keys()].flatMap((id) => { const d = effect(r, id)?.delta.revenue_cents; return d ? [Math.abs(d.p10), Math.abs(d.p90)] : []; }))) * 1.04;
    groups.push({
      key: 'places', title: 'Where the change comes from',
      rows: [...places].map(([id, name]) => {
        const now = effect(newest, id)?.baseline.revenue_cents;
        return {
          key: id, label: name, now: now ? (now.p90 > 0 ? `${rangeText(now, money)} a week` : quiet('No stop')) : null,
          plans: each((r) => {
            const l = effect(r, id), range = l?.delta.revenue_cents ?? l?.delta.orders;
            if (!l || !range || l.effect === 'unchanged') return quiet('About the same');
            return <>{l.delta.revenue_cents && <Bar range={range} most={most} />}<p className="num mt-1"><ChangeRange range={range} format={l.delta.revenue_cents ? moneyChange : countChange} />{!l.delta.revenue_cents && ' orders'}</p></>;
          }),
        };
      }),
    });
  }

  const share = (range: Range | null) => (range ? <span className="num">{rangeText(range, shareFormat)}</span> : quiet('Not available'));
  const rows: Row[] = [];
  const fact = (key: string, label: string, of: (r: Result, side: 'baseline' | 'scenario') => Range | null, format: Format) => {
    if (!any((r) => of(r, 'scenario'))) return;
    const show = (range: Range | null) => (range ? <span className="num">{rangeText(range, format)}</span> : quiet('Not available'));
    rows.push({ key, label, now: newest && show(of(newest, 'baseline')), plans: each((r) => show(of(r, 'scenario'))) });
  };
  fact('stops', 'Stops a week', (r, side) => r[side].weekly.stops, countFormat());
  fact('orders', 'Orders a week', (r, side) => r[side].weekly.orders, countFormat());
  fact('unmet', 'Lost to selling out each week', (r, side) => r[side].weekly.unmet_revenue_cents, money);
  for (const weeks of ['4', '12'] as const) {
    if (any((r) => r.scenario.retention[weeks])) rows.push({ key: `stay-${weeks}`, label: `Today’s regulars still coming after ${weeks} weeks`, now: newest && share(newest.baseline.retention[weeks]), plans: each((r) => share(r.scenario.retention[weeks])) });
  }
  if (newest) {
    rows.push({
      key: 'sure', label: 'Confidence', now: null,
      plans: each((r) => (r.confidence.level === 'low' ? <><p className="font-bold">Low</p>{r.confidence.reasons.map((reason) => <p key={reason} className="mt-0.5 text-small text-ink-2">{reason}</p>)}</> : 'Normal')),
    });
    groups.push({ key: 'rest', title: 'Stops, orders and regulars', rows });
  }
  return groups;
}

function Change({ range, format }: { range: Range; format: Format }) {
  const same = format(range.p10) === format(range.p90) && format(range.p10) === format(0);
  return <><p className={`figure pt-1 text-[1.3125rem] leading-tight! ${lean(range)}`}>{same ? 'No change' : rangeText(range, format)}</p><p className="mt-1 pb-2">Most likely <b className="num">{format(range.p50)}</b></p></>;
}

const Different = ({ children }: { children: React.ReactNode }) => <div className="-my-1 -ml-2.5 rounded-input bg-tint px-2.5 py-1 font-bold">{children}</div>;
function Stop({ card: c, name, plan }: { card: Card; name: string; plan: boolean }) {
  const text = <><span className="block wrap-break-word">{c.off ? 'Stay home' : takesTurns(c) && !changed(c) ? `Mostly ${name}` : name}</span>{!c.off && c.start && c.end && <span className="block text-small font-normal text-ink-2">{formatHours(c.start, c.end)}</span>}</>;
  return plan && changed(c) ? <Different>{text}</Different> : <div>{text}</div>;
}

/** The range as a bar and the most likely value as a tick. No change is the line in the middle. */
function Bar({ range, most }: { range: Range; most: number }) {
  const at = (v: number) => 50 + (v / most) * 50;
  return (
    <span aria-hidden className="relative block h-5"><span className="absolute inset-y-0 left-1/2 w-px bg-line-2" />
      <span className={`absolute top-1.25 h-2.5 rounded-[3px] ${range.p50 < 0 ? 'bg-ink-3' : 'bg-accent'}`} style={{ left: `${at(range.p10)}%`, width: `${Math.max(1, at(range.p90) - at(range.p10))}%` }} />
      <span className="absolute top-0.5 -ml-0.5 h-4 w-0.75 rounded-xs bg-ink ring-[1.500px] ring-paper" style={{ left: `${at(range.p50)}%` }} /></span>
  );
}

/** The row with the curves: every column on one scale, with the middle of today's week drawn through all of them. */
function chart(results: (Result | null)[], newest: Result, now: Range, money: Format, names: string[]): Row {
  const base: Side = { range: now, shares: newest.weekly_distribution?.baseline ?? null, bins: newest.weekly_distribution };
  const plans = results.map((r): Side | null => (r?.scenario.weekly.revenue_cents ? { range: r.scenario.weekly.revenue_cents, shares: r.weekly_distribution?.scenario ?? null, bins: r.weekly_distribution } : null));
  const sides = [base, ...plans.filter((p) => p !== null)];
  const scale = scaleOf(sides, results.flatMap((r) => (r?.weekly_distribution ? [r.weekly_distribution] : [])));
  const high = tallest(sides);
  const cell = (side: Side | null, plan: boolean) => side && <><p className="sr-only">{rangeText(side.range, money)}, most likely {money(side.range.p50)}</p><ColumnCurve {...{ side, scale, high, plan, money }} now={now.p50} /></>;
  return {
    key: 'sales', flush: true, wide: true,
    label: <Axis scale={scale} money={money} />,
    now: cell(base, false), plans: plans.map((p) => cell(p, true)),
    narrow: { label: 'Weekly sales', content: <Strips rows={[{ name: 'Your week now', side: base }, ...plans.flatMap((side, i) => (side ? [{ name: names[i]!, side }] : []))]} now={now.p50} money={money} /> },
  };
}

const Axis = ({ scale, money }: { scale: Scale; money: Format }) => (
  <span className="relative block" style={{ minHeight: TALL }}>
    <span className="block max-w-22 pt-5 xl:max-w-28">Weekly sales<span className="mt-1 block text-small text-ink-3">Wider means more likely. Dashed is your week now.</span></span>
    {scale.ticks.map((v) => <span key={v} aria-hidden className="num absolute right-2 -translate-y-1/2 text-small text-ink-3" style={{ top: scale.y(v) }}>{money(v)}</span>)}
  </span>
);

/** The same figures on a phone, where a column has no room: a bar per plan, all on one scale. */
function Strips({ rows, now, money }: { rows: { name: string; side: Side }[]; now: number; money: Format }) {
  const low = Math.min(...rows.map((r) => r.side.range.p10)), high = Math.max(...rows.map((r) => r.side.range.p90)), pad = (high - low) * 0.06 || 1;
  const at = (v: number) => ((v - low + pad) / (high - low + 2 * pad)) * 100;
  return (
    <ul className="mt-2 space-y-3.5">
      {rows.map(({ name, side: { range } }, i) => (
        <li key={i}>
          <p className="line-clamp-2 text-small wrap-break-word text-ink-3">{name}</p>
          <p className="num">{rangeText(range, money)}, most likely <b>{money(range.p50)}</b></p>
          <span aria-hidden className="relative mt-1 block h-5 bg-wash"><span className={`absolute top-1.25 h-2.5 rounded-[3px] ${i ? 'bg-accent' : 'bg-ink-3'}`} style={{ left: `${at(range.p10)}%`, width: `${at(range.p90) - at(range.p10)}%` }} />
            <span className="absolute inset-y-0 border-l-[1.500px] border-dashed border-ink-2" style={{ left: `${at(now)}%` }} />
            <span className="absolute top-0.5 -ml-0.5 h-4 w-0.75 rounded-xs bg-ink ring-[1.500px] ring-paper" style={{ left: `${at(range.p50)}%` }} /></span>
        </li>
      ))}
    </ul>
  );
}
