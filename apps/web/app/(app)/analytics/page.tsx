'use client';
import { useMemo, useState } from 'react';
import type { Location, Range, Stop } from '@regulars/contracts';
import { Block, Calendar, Grid, Months, Weather, weatherWords } from '@/components/analytics/patterns';
import { Weekly } from '@/components/analytics/weekly';
import { ModelStatusBlock } from '@/components/model-status';
import { Page } from '@/components/page';
import { ALL, PlaceFilter } from '@/components/place-filter';
import { useScenarios } from '@/components/scenario-provider';
import { useSheets } from '@/components/sheets';
import { useLoaded, useRegulars } from '@/components/store-provider';
import { Button, Skeleton } from '@/components/ui';
import { addDays, todayIn } from '@/lib/dates';
import { formatCount, formatMoney } from '@/lib/money';
import { countFormat, moneyFormat, rangeText, shareFormat } from '@/lib/scenarios';
import { averageOrder, ordersOf, percentChange, salesOf, served, weeksOf, workedDays } from '@/lib/stats';
import { DISCLAIMER, plural } from '@/lib/words';

type Figure = 'sales' | 'orders' | 'order';
const counted = (stops: Stop[]) => (stops.some((s) => s.transactions_count !== null) ? ordersOf(stops) : null);

export default function Analytics() {
  const { vendor, stops } = useRegulars();
  const loaded = useLoaded();
  const sheets = useSheets();
  if (loaded === 'none') return <Page title="Analytics" />;
  if (loaded !== 'ready' || !vendor) return <AnalyticsSkeleton />;
  if (!served(stops).length) {
    return <Page title="Analytics"><div className="max-w-md pt-3"><p className="text-lead font-bold">No sales to show yet.</p><p className="mt-1 text-ink-2">Log a few stops and this page shows which places, days and weather work best.</p><Button className="mt-4" onClick={() => sheets.log()}>Log sales</Button></div></Page>;
  }
  return <Charts />;
}

function Charts() {
  const { vendor: known, stops, locations } = useRegulars();
  const vendor = known!, today = todayIn(vendor.timezone);
  const { model } = useScenarios();
  const [place, setPlace] = useState(ALL);
  const [figure, setFigure] = useState<Figure>('sales');
  const ran = useMemo(() => served(stops), [stops]);
  const used = useMemo(() => locations.filter((l) => stops.some((s) => s.location_id === l.id)), [locations, stops]);
  const weeks = useMemo(() => weeksOf(ran, today), [ran, today]);
  const days = useMemo(() => workedDays(stops), [stops]);
  const all = place === ALL, base = all ? ran : ran.filter((s) => s.location_id === place);
  const money = moneyFormat(vendor.currency), name = (id: string) => locations.find((l: Location) => l.id === id)?.name ?? 'Unknown location';
  const from = weeks.at(-8)!, recent = base.filter((s) => s.date >= from), before = base.filter((s) => s.date >= addDays(from, -56) && s.date < from);
  const FIGURES = {
    sales: { label: 'Sales', of: salesOf as (s: Stop[]) => number | null, format: money },
    orders: { label: 'Orders', of: counted, format: countFormat() },
    order: { label: 'Average order', of: averageOrder, format: (n: number) => formatMoney(Math.round(n), vendor.currency) },
  };
  const shown = FIGURES[figure], whole = all && figure === 'sales';
  const sold = recent.filter((s) => s.sold_out_at).length;

  return (
    <Page title="Analytics" controls={used.length > 1 && <PlaceFilter all="Whole truck" locations={used} value={place} onChange={setPlace} />}>
      <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 md:flex md:flex-wrap md:gap-x-10">
        {(Object.entries(FIGURES) as [Figure, (typeof FIGURES)[Figure]][]).map(([key, f]) => {
          const value = recent.length ? f.of(recent) : null, change = percentChange(value, before.length ? f.of(before) : null);
          return (
            <button key={key} type="button" aria-pressed={key === figure} onClick={() => setFigure(key)} className="border-b-3 border-transparent pb-2 text-left hover:border-line-2 aria-pressed:border-accent">
              <span className="block text-ink-2">{f.label}</span><b className="figure block text-figure">{value === null ? 'None' : f.format(value)}</b>
              <span className="block text-small text-ink-3">{change === null ? 'last 8 weeks' : <><span className={change > 0 ? 'text-gain' : change < 0 ? 'text-loss' : ''}>{formatCount(change, true)}%</span> on the 8 weeks before</>}</span>
            </button>
          );
        })}
        <Tile label="Sold out early" note={`of ${plural(recent.length, 'stop')} in 8 weeks`}>{sold}</Tile>
        {all && <Regulars />}
      </div>

      <Weekly weeks={weeks} stops={base} label={shown.label} of={shown.of} format={shown.format} model={whole ? model?.weekly_sales ?? null : null} open={today < addDays(weeks.at(-1)!, 6)} />
      {!whole && figure === 'sales' && model?.weekly_sales && <p className="text-small text-ink-3">The forecast covers the whole truck, so it’s hidden for a single location.</p>}

      <div className="mt-9 grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <Block title="Every day you worked" note="Darker means more sales. A line through a day means it was cancelled."><Calendar weeks={weeks} days={days} stops={stops.filter((s) => s.cancelled || s.gross_sales_cents !== null)} quiet={(s) => !all && s.location_id !== place} name={name} money={money} timezone={vendor.timezone} /></Block>
        <Block title="Where and when it works" note="Average sales per stop, over everything you’ve logged"><Grid locations={used} days={days} stops={ran} only={all ? null : place} money={money} /></Block>
        <Block title="Temperature and rain" note={weatherWords(base, money)}><Weather stops={base} name={name} money={money} timezone={vendor.timezone} /></Block>
        <Block title="Sales per stop by month" note={all ? 'All locations' : name(place)}><Months stops={base} money={money} /></Block>
      </div>

      <div className="mt-10 grid gap-x-12 gap-y-8 border-t border-line pt-6 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <div className="max-w-2xl"><ModelStatusBlock /></div>
        <RegularsInDetail />
      </div>
      {(model?.weekly_sales || model?.regulars_estimate || model?.card_regulars) && <p className="mt-8 max-w-3xl text-small text-ink-3">{DISCLAIMER}</p>}
    </Page>
  );
}

const Tile = ({ label, note, children }: { label: string; note: string; children: React.ReactNode }) => <p className="pb-2"><span className="block text-ink-2">{label}</span><b className="figure block text-figure">{children}</b><span className="block text-small text-ink-3">{note}</span></p>;

/** Measured from card codes when there are enough of them, otherwise one wide guess. Never both. */
function Regulars() {
  const { model } = useScenarios();
  const cards = model?.card_regulars, count = (r: Range) => rangeText(r, countFormat());
  if (cards?.status === 'ok') return <Tile label="Regulars" note={cards.all_customers ? 'came 3 or more days in 8 weeks' : 'among people who pay by card'}>{count(cards.all_customers ?? cards.paying_by_card)}</Tile>;
  return model?.regulars_estimate ? <Tile label="Regulars" note="rough guess from sales totals">{count(model.regulars_estimate.estimated)}</Tile> : null;
}

function RegularsInDetail() {
  const { model } = useScenarios();
  const cards = model?.card_regulars;
  if (!cards) return null;
  if (cards.status === 'not_enough') return <section aria-label="Repeat visits"><h2 className="text-lead">Repeat visits</h2><p className="mt-1 text-ink-2">{cards.reason}</p></section>;
  const lines: [string, string][] = [
    ['Regulars paying by card', rangeText(cards.paying_by_card, countFormat())],
    ['Card visits by someone who had come before', rangeText(cards.repeat_visit_share, shareFormat)],
    ...(cards.visits_per_4_weeks ? [['Visits per regular in 4 weeks', rangeText(cards.visits_per_4_weeks, (n) => n.toFixed(1))] as [string, string]] : []),
    ...(cards.change ? [['Against the 8 weeks before', rangeText(cards.change, (n) => `${formatCount(Math.round(n * 100), true)}%`)] as [string, string]] : []),
  ];
  return (
    <section aria-label="Repeat visits">
      <h2 className="text-lead">Repeat visits</h2>
      <p className="mt-0.5 text-ink-3">From card codes on {formatCount(cards.card_sales)} sales at {plural(cards.stops_with_cards, 'stop')}</p>
      <dl className="mt-2 divide-y divide-line border-y border-line">{lines.map(([label, value]) => <div key={label} className="flex justify-between gap-4 py-2"><dt>{label}</dt><dd className="num shrink-0 font-bold">{value}</dd></div>)}</dl>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-small text-ink-3">{cards.assumptions.map((a) => <li key={a}>{a}</li>)}</ul>
    </section>
  );
}

const AnalyticsSkeleton = () => (
  <div role="status" aria-label="Loading your analytics" className="px-4 pt-4 md:px-7">
    <h1 className="text-title leading-tight">Analytics</h1>
    <div className="mt-6 flex gap-10">{[0, 1, 2].map((i) => <div key={i}><Skeleton className="h-4 w-20" /><Skeleton className="mt-2 h-8 w-28" /></div>)}</div><Skeleton className="mt-8 h-72 w-full" />
  </div>
);
