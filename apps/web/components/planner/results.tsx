'use client';
import { ChevronDown } from 'lucide-react';
import type { LocationEffect, Range, Result } from '@regulars/contracts';
import { stroke } from '@regulars/design';
import { formatDate, todayIn } from '@/lib/dates';
import { accuracyText, countFormat, effectText, fewerButBigger, localTimes, moneyFormat, rangeText, regularsText, verdict, type Format } from '@/lib/scenarios';
import { plural } from '@/lib/words';
import { ChangeRange } from '../amount-range';
import { useRegulars } from '../store-provider';
import { Notice, Skeleton } from '../ui';
import { Curve } from './curve';

/** One color for the whole range, and only when all of it is on one side of zero. */
export const lean = ({ p10, p90 }: Range) => (Math.round(p10 / 100) >= 0 && p90 > 0 ? 'text-gain' : Math.round(p90 / 100) <= 0 && p10 < 0 ? 'text-loss' : '');

export const beats = (share: number) => (share >= 0.98 ? <>in <b>nearly every</b> model run</> : share <= 0.02 ? <>in <b>almost no</b> model run</> : <>in <b>{Math.round(share * 100)} of 100</b> model runs</>);

/** What the model expects from a plan. Always ranges, with its record and what it can't know. */
export function Results({ result: r }: { result: Result }) {
  const { vendor } = useRegulars();
  const money = moneyFormat(vendor!.currency), moneyChange = moneyFormat(vendor!.currency, true), countChange = countFormat(true);
  const { revenue_cents: sales, orders } = r.delta;
  const now = r.baseline.weekly.revenue_cents, then = r.scenario.weekly.revenue_cents, lost = r.scenario.weekly.unmet_revenue_cents;
  const regulars = r.delta.retention['12'];
  const same = sales && money(sales.p10) === money(0) && money(sales.p90) === money(0);
  const places = r.by_location.filter((l) => l.effect !== 'unchanged');
  return (
    <div className="space-y-6">
      {(r.stale_message || r.confidence.level === 'low') && (
        <div className="space-y-2.5">
          {r.stale_message && <Notice title={r.stale_message} />}
          {r.confidence.level === 'low' && <Notice title="Low confidence">{r.confidence.reasons.map((reason) => <p key={reason}>{reason}</p>)}</Notice>}
        </div>
      )}
      <section aria-labelledby="change">
        <h2 id="change" className="text-body font-normal tracking-normal text-ink-3">Change in weekly sales</h2>
        {sales ? (
          <>
            <p className={`figure mt-0.5 text-hero ${lean(sales)}`}>{same ? 'No change' : rangeText(sales, moneyChange)}</p>
            <p className="mt-1.5">Most likely <b>{moneyChange(sales.p50)}</b>. {r.better_share != null && !same ? <>It beat your current week {beats(r.better_share)}.</> : verdict(sales, 'sales')}</p>
            {r.weekly_distribution && now && then && <Curve counts={r.weekly_distribution} now={now.p50} plan={then.p50} currency={vendor!.currency} />}
          </>
        ) : <p className="mt-2 text-ink-2">Not available. The model needs sales figures on your stops.</p>}
      </section>

      {places.length > 0 && <Impact places={places} money={moneyChange} count={countChange} />}

      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-t border-line pt-4 lg:grid-cols-3">
        {now && then && <Fact label={`in sales a week, was ${rangeText(now, money)}`}>{rangeText(then, money)}</Fact>}
        {orders && <Fact label="change in orders a week">{countChange(orders.p10) === countChange(orders.p90) && !Math.round(orders.p50) ? 'No change' : rangeText(orders, countChange)}</Fact>}
        {regulars && <Fact label="regulars still coming after 12 weeks, compared with changing nothing">{regularsText(regulars)}</Fact>}
        {lost && Math.round(lost.p90 / 100) > 0 && <Fact label="lost to selling out each week">{rangeText(lost, money)}</Fact>}
      </dl>
      {!orders && <p className="text-small text-ink-3">Orders and regulars are not available. The model needs order counts and at least 2 locations.</p>}
      {fewerButBigger(sales, orders) && <p className="text-small text-ink-3">Sales can go up while orders go down, because each order would bring in more.</p>}

      <section aria-labelledby="short">
        <h2 id="short" className="text-lead">In short</h2>
        <div className="mt-1 space-y-2">{r.narrative.text.split(/\n\s*\n/).filter((p) => p.trim()).map((p) => <p key={p}>{localTimes(p.trim())}</p>)}</div>
      </section>

      <section aria-labelledby="trust">
        <h2 id="trust" className="text-lead">How far to trust this</h2>
        <p className="mt-1">{accuracyText(r.calibration).join(' ')}</p>
        <p className="mt-1 text-ink-3">Based on {plural(r.calibration.data_stops_used, 'stop')} at {plural(r.calibration.data_locations_used, 'location')}{r.data_state === 'basic' && '. That is enough for a basic forecast, so ranges are wide'}. Run on {formatDate(todayIn(vendor!.timezone, new Date(r.created_at)), { month: 'long', day: 'numeric' })}, {plural(r.draws, 'time')} over {plural(r.weeks, 'week')}.</p>
        {r.regulars_estimate && <p className="mt-1 text-ink-3">How many regulars you have is only a rough guess: {rangeText(r.regulars_estimate.estimated, countFormat()).toLowerCase()} people. Sales totals can’t show who came back, so don’t plan around that number.</p>}
        <Lines title="What it assumes" lines={r.assumptions} />
        <Lines title="What it can’t tell you" lines={r.limitations.map((l) => l.message)} />
      </section>
      <p className="text-small text-ink-3">{r.disclaimer}</p>
    </div>
  );
}

const Fact = ({ label, children }: { label: string; children: React.ReactNode }) => <div className="flex flex-col"><dt className="order-2 text-small text-ink-3">{label}</dt><dd className="num text-lead leading-snug font-bold">{children}</dd></div>;

const Lines = ({ title, lines }: { title: string; lines: string[] }) => lines.length > 0 && (
  <details className="group mt-1">
    <summary className="flex min-h-11 w-fit list-none items-center gap-1.5 font-bold hover:underline md:min-h-8 [&::-webkit-details-marker]:hidden"><ChevronDown aria-hidden size={16} strokeWidth={2} className="-rotate-90 transition-transform group-open:rotate-0" />{title}</summary>
    <ul className="mb-2 list-disc space-y-1 pl-9 text-ink-2">{lines.map((line) => <li key={line}>{line}</li>)}</ul>
  </details>
);

/** Which places gain and lose: the range as a bar, the most likely value as a tick, no change in the middle. */
function Impact({ places, money, count }: { places: LocationEffect[]; money: Format; count: Format }) {
  const rows = places.flatMap((l) => { const range = l.delta.revenue_cents ?? l.delta.orders; return range ? [{ l, range, format: l.delta.revenue_cents ? money : count }] : []; });
  const most = Math.max(1, ...rows.flatMap(({ range }) => [Math.abs(range.p10), Math.abs(range.p90)])) * 1.04, at = (v: number) => 50 + (v / most) * 50;
  return (
    <section aria-labelledby="places">
      <h2 id="places" className="text-lead">Where the change comes from</h2>
      <table className="mt-1 w-full border-separate border-spacing-y-1.5 text-left">
        <thead className="sr-only"><tr><th scope="col">Location</th><td aria-hidden /><th scope="col">Change in weekly {rows[0]?.l.delta.revenue_cents ? 'sales' : 'orders'}</th></tr></thead>
        <tbody>
          {rows.map(({ l, range, format }) => (
            <tr key={l.location_id}>
              <th scope="row" className="w-[36%] pr-3 leading-tight font-normal wrap-break-word">{l.name}<span className="sr-only">. {effectText(l.effect, range)}</span></th>
              <td aria-hidden className="h-6 w-[36%]"><span className="relative block h-5"><span className="absolute inset-y-0 left-1/2 w-px bg-line-2" />
                <span className={`absolute top-1.25 h-2.5 rounded-[3px] ${range.p50 < 0 ? 'bg-ink-3' : 'bg-accent'}`} style={{ left: `${at(range.p10)}%`, width: `${Math.max(1, at(range.p90) - at(range.p10))}%` }} />
                <span className="absolute top-0.5 -ml-0.5 h-4 w-0.75 rounded-xs bg-ink ring-[1.500px] ring-paper" style={{ left: `${at(range.p50)}%` }} /></span></td>
              <td className="num w-0 pl-3 text-right whitespace-nowrap"><ChangeRange range={range} format={format} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export const ResultsSkeleton = () => (
  <div role="status" aria-label="Loading the results"><Skeleton className="h-4 w-36" /><Skeleton className="mt-2.5 h-10 w-72 max-w-full" /><Skeleton className="mt-3 h-4 w-64" /><Skeleton className="mt-6 h-36 w-full" />
    <Skeleton className="mt-8 h-5 w-52" />{[0, 1, 2].map((i) => <Skeleton key={i} className="mt-3 h-5 w-full" />)}</div>
);
