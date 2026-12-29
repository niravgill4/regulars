'use client';
import { ChevronDown } from 'lucide-react';
import type { Range, Result } from '@regulars/contracts';
import { stroke } from '@regulars/design';
import { formatDate, todayIn } from '@/lib/dates';
import { accuracyText, barPositions, countFormat, moneyFormat, rangeText, shareFormat, verdict, type Format } from '@/lib/scenarios';
import { plural } from '@/lib/words';
import { ChangeRange } from './amount-range';
import { Notice, Skeleton } from './ui';

const NOT_AVAILABLE = 'Not available';

export function Results({ result: r, currency, timezone }: { result: Result; currency: string; timezone: string }) {
  const money = moneyFormat(currency), moneyChange = moneyFormat(currency, true), visitChange = countFormat(true);
  const { revenue_cents: sales, regular_visits: visits } = r.delta;
  const unmet = r.scenario.weekly.unmet_revenue_cents;
  const { calibration } = r;
  return (
    <div className="mt-6 space-y-12">
      {(r.stale_message || r.confidence.level === 'low') && (
        <div className="space-y-3">
          {r.stale_message && <Notice title={r.stale_message} />}
          {r.confidence.level === 'low' && <Notice title="Low confidence">{r.confidence.reasons.map((reason) => <p key={reason}>{reason}</p>)}</Notice>}
        </div>
      )}

      <section aria-labelledby="sales" className="rise">
        <h2 id="sales" className="text-lead">Weekly sales</h2>
        {sales ? (
          <>
            <p className="num mt-1 text-hero leading-none font-bold"><ChangeRange range={sales} format={moneyChange} /></p>
            <p className="mt-3 text-lead">Most likely <span className="num font-bold">{moneyChange(sales.p50)}</span> a week</p>
            <RangeBar range={sales} format={moneyChange} />
          </>
        ) : <p className="mt-2 text-ink-2">{NOT_AVAILABLE}. The model needs sales figures on your stops.</p>}

        <h2 className="mt-8 text-lead">Weekly visits</h2>
        {visits ? (
          <>
            <p className="num mt-1 text-figure leading-tight font-bold"><ChangeRange range={visits} format={visitChange} /></p>
            <p className="mt-1">Most likely <span className="num font-bold">{visitChange(visits.p50)}</span> a week</p>
            <p className="mt-1 text-small text-ink-2">Every order counts as one visit. Your records can’t tell a regular from someone new.</p>
          </>
        ) : <p className="mt-2 text-ink-2">{NOT_AVAILABLE}. The model needs order counts and at least 2 locations.</p>}
      </section>

      <section aria-labelledby="typical">
        <h2 id="typical" className="text-lead">A typical week</h2>
        <Compare label="A typical week, now and with this change" rows={[
          ['Sales', r.baseline.weekly.revenue_cents, r.scenario.weekly.revenue_cents, money],
          ['Orders', r.baseline.weekly.orders, r.scenario.weekly.orders, countFormat()],
          ['Stops', r.baseline.weekly.stops, r.scenario.weekly.stops, countFormat()],
          ...(unmet && Math.round(unmet.p90 / 100) > 0 ? [['Sales lost to selling out', r.baseline.weekly.unmet_revenue_cents, unmet, money] satisfies Row] : []),
        ]} />
        <p className="mt-2 text-small text-ink-2">Any single week swings more than the average change above.</p>
      </section>

      <section aria-labelledby="staying">
        <h2 id="staying" className="text-lead">Regulars still coming</h2>
        {r.baseline.retention['4'] || r.scenario.retention['4'] || r.baseline.retention['12'] || r.scenario.retention['12'] ? (
          <Compare label="Share of today’s regulars still coming, now and with this change" rows={[
            ['After 4 weeks', r.baseline.retention['4'], r.scenario.retention['4'], shareFormat],
            ['After 12 weeks', r.baseline.retention['12'], r.scenario.retention['12'], shareFormat],
          ]} />
        ) : <p className="mt-2 text-ink-2">{NOT_AVAILABLE}. The model needs order counts and at least 2 locations.</p>}
        {r.regulars_estimate && <p className="mt-3">You have <span className="num font-bold">{rangeText(r.regulars_estimate.estimated, countFormat()).toLowerCase()}</span> regulars. That is a rough guess: sales totals can’t show who came back.</p>}
      </section>

      <section aria-labelledby="places">
        <h2 id="places" className="text-lead">Which locations gain and lose</h2>
        {r.by_location.length ? (
          <table className="mt-2 w-full border-y border-line text-left">
            <thead className="sr-only"><tr><th scope="col">Location</th><th scope="col">Change in weekly sales</th></tr></thead>
            <tbody className="divide-y divide-line">
              {r.by_location.map((l) => {
                const change = l.delta.revenue_cents ?? l.delta.orders, format = l.delta.revenue_cents ? moneyChange : visitChange;
                return (
                  <tr key={l.location_id}>
                    <th scope="row" className="py-3 pr-4 font-normal wrap-anywhere"><span className="font-bold">{l.name}</span><span className="block text-small text-ink-2">{{ gains: 'Gains', loses: 'Loses', unchanged: 'About the same' }[l.effect]}</span></th>
                    <td className="num py-3 text-right font-bold">{change ? <>{l.effect === 'unchanged' && format(change.p10) === format(change.p90) ? 'No change' : <ChangeRange range={change} format={format} />}{!l.delta.revenue_cents && <span className="block text-small font-normal tracking-normal text-ink-2">orders</span>}</> : <span className="font-normal text-ink-2">{NOT_AVAILABLE}</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : <p className="mt-2 text-ink-2">{NOT_AVAILABLE}. You have one location, so there is nothing to compare.</p>}
      </section>

      <section aria-labelledby="trust" className="space-y-3">
        <h2 id="trust" className="text-lead">How far to trust this</h2>
        <p>{accuracyText(calibration).join(' ')}</p>
        <p className="text-ink-2">Based on {plural(calibration.data_stops_used, 'stop')} at {plural(calibration.data_locations_used, 'location')}.{r.data_state === 'basic' && ' That is enough for a basic forecast, so ranges are wide.'}</p>
        {r.limitations.length > 0 && <><h3 className="pt-2">What it can’t tell you</h3><ul className="list-disc space-y-1 pl-5 marker:text-ink-2">{r.limitations.map((l) => <li key={l.code}>{l.message}</li>)}</ul></>}
      </section>

      {r.assumptions.length > 0 && (
        <details className="group border-y border-line">
          <summary className="flex min-h-14 list-none items-center justify-between gap-4 text-lead font-bold active:bg-wash [&::-webkit-details-marker]:hidden"><h2 className="text-lead">What the model assumes</h2><ChevronDown aria-hidden strokeWidth={stroke} className="shrink-0 transition-transform duration-200 group-open:rotate-180" /></summary>
          <ul className="list-disc space-y-2 pb-5 pl-5 marker:text-ink-2">{r.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
        </details>
      )}

      <section aria-labelledby="summary" className="space-y-3">
        <h2 id="summary" className="text-lead">In short</h2>
        {r.narrative.text.split(/\n\s*\n/).filter((p) => p.trim()).map((p, i) => <p key={i}>{p.trim()}</p>)}
        <p className="text-small text-ink-2">Run on {formatDate(todayIn(timezone, new Date(r.created_at)), { month: 'long', day: 'numeric', year: 'numeric' })}. {plural(r.draws, 'simulation')} of {plural(r.weeks, 'week')}.</p>
      </section>
    </div>
  );
}

type Row = [label: string, now: Range | null, then: Range | null, format: Format];
/** Two ranges per line. On a phone the label takes its own line, so the figures never squeeze. The roles keep it a table after the grid layout. */
function Compare({ label, rows }: { label: string; rows: Row[] }) {
  const cell = (r: Range | null, format: Format) => (r ? rangeText(r, format) : <span className="font-normal text-ink-2">{NOT_AVAILABLE}</span>);
  return (
    <table role="table" aria-label={label} className="mt-2 block w-full border-y border-line text-left">
      <thead role="rowgroup" className="block"><tr role="row" className="grid grid-cols-2 gap-x-4 py-2 text-small text-ink-2 md:grid-cols-3"><th role="columnheader" scope="col" className="sr-only md:not-sr-only"><span className="sr-only">Figure</span></th><th role="columnheader" scope="col" className="font-normal">Schedule now</th><th role="columnheader" scope="col" className="font-normal">With this change</th></tr></thead>
      <tbody role="rowgroup" className="block divide-y divide-line border-t border-line">
        {rows.map(([name, now, then, format]) => (
          <tr key={name} role="row" className="grid grid-cols-2 gap-x-4 py-3 md:grid-cols-3">
            <th role="rowheader" scope="row" className="col-span-2 font-normal text-ink-2 md:col-span-1 md:text-ink">{name}</th>
            <td role="cell" className="num">{cell(now, format)}</td>
            <td role="cell" className="num font-bold">{cell(then, format)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The one chart: where the range sits against no change at all. The sentence under it says the same in words. */
function RangeBar({ range, format }: { range: Range; format: Format }) {
  const at = barPositions(range);
  const words = `In 8 out of 10 simulations, weekly sales changed by ${rangeText(range, format).toLowerCase()}. ${verdict(range, 'sales')}`;
  if (!at) return <p className="mt-5">{verdict(range, 'sales')}</p>;
  // Shifting a label by its own share of the width keeps it inside the page at both ends.
  const label = (x: number) => ({ left: `${x}%`, transform: `translateX(-${x}%)` });
  return (
    <figure className="mt-6">
      <h3 className="text-body">Would you sell more or less?</h3>
      <div aria-hidden>
        <p className="relative mt-3 h-6 text-small text-ink-2"><span className="absolute whitespace-nowrap" style={label(at.zero)}>No change</span></p>
        <div className="relative h-10">
          <div className="spread absolute inset-y-2 rounded-pill border border-ink-2 bg-range" style={{ left: `${at.p10}%`, width: `${Math.max(at.p90 - at.p10, 1)}%`, transformOrigin: `${((at.p50 - at.p10) / (at.p90 - at.p10 || 1)) * 100}% 50%` }} />
          <div className="absolute inset-y-0 w-px bg-ink-2" style={{ left: `${at.zero}%` }} />
          <div className="absolute inset-y-2 -ml-0.5 w-1 bg-ink" style={{ left: `${at.p50}%` }} />
        </div>
        <p className="relative h-6 text-small"><span className="num absolute font-bold whitespace-nowrap tracking-normal" style={label(at.p50)}>Most likely {format(range.p50)}</span></p>
      </div>
      <figcaption className="mt-4">{words}</figcaption>
    </figure>
  );
}

export const ResultsSkeleton = () => (
  <div role="status" aria-label="Loading the results">
    <Skeleton className="h-6 w-32" /><Skeleton className="mt-3 h-13 w-72 max-w-full" /><Skeleton className="mt-4 h-6 w-48" />
    <Skeleton className="mt-16 h-6 w-full rounded-pill!" /><Skeleton className="mt-10 h-6 w-32" /><Skeleton className="mt-3 h-9 w-40" />
    <div className="mt-12 space-y-6 border-y border-line py-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-6 w-full" />)}</div>
  </div>
);
