'use client';
import { Plus } from 'lucide-react';
import { useEffect } from 'react';
import { stroke } from '@regulars/design';
import { ModelStatusBlock } from '@/components/model-status';
import { useSheets } from '@/components/sheets';
import { StopLine } from '@/components/stop-line';
import { useLoaded, useRegulars, useStore } from '@/components/store-provider';
import { Button, Notice, Skeleton } from '@/components/ui';
import { addDays, formatDate, todayIn } from '@/lib/dates';
import { formatCount, formatMoney } from '@/lib/money';
import { gapToAsk, modelStatus, weekSummary } from '@/lib/summary';

export default function Home() {
  const { vendor, stops, meta } = useRegulars();
  const store = useStore();
  const sheets = useSheets();
  const loaded = useLoaded();
  const loading = loaded !== 'ready' || !vendor;
  const today = vendor ? todayIn(vendor.timezone) : null;
  const gap = !loading && today ? gapToAsk(stops, today, meta.askedGap) : null;
  const firstAsk = gap && meta.askedGap?.after !== gap;
  useEffect(() => { if (firstAsk && today) void store?.setMeta({ askedGap: { after: gap, on: today, done: false } }); }, [firstAsk, gap, today, store]);

  if (loaded === 'none') return <h1 className="sr-only">Home</h1>;
  if (loading || !today) return <HomeSkeleton />;

  const todays = stops.filter((s) => s.date === today);
  const { now, before } = weekSummary(stops, today);
  const comparable = before.stops > 0;
  const status = modelStatus(stops);
  const row = (label: string, value: string, change: number | null) => (
    <div className="flex min-h-14 items-baseline justify-between gap-4 py-3">
      <dt>{label}</dt>
      <dd className="num text-lead font-bold">{value}{change !== null && <span className="ml-3 inline-block min-w-12 text-right text-body"><Change n={change} text={formatCount(change, true)} /></span>}</dd>
    </div>
  );

  return (
    <div className="space-y-10">
      <section>
        <h1 className="text-title leading-tight">{formatDate(today, { weekday: 'long' })}<span className="block font-normal text-ink-2">{formatDate(today, { month: 'long', day: 'numeric' })}</span></h1>
        {todays.length > 0 && <ul className="mt-5 divide-y divide-line border-y border-line">{todays.map((s) => <li key={s.id}><StopLine stop={s} today={today} onOpen={() => sheets.log({ stopId: s.id })} /></li>)}</ul>}
        <Button wide className="mt-5 min-h-18 text-lead md:max-w-md" onClick={() => sheets.log()}><Plus aria-hidden strokeWidth={stroke} />{todays.length ? 'Log another stop today' : 'Log today’s stop'}</Button>
      </section>

      {gap && gap !== addDays(today, -1) && (
        <Notice title={`Nothing logged since ${formatDate(gap, { weekday: 'long', month: 'short', day: 'numeric' })}.`} actions={<>
          <Button kind="quiet" onClick={() => sheets.log({ date: addDays(today, -1) })}>Log a past stop</Button>
          <Button kind="text" onClick={() => void store?.setMeta({ askedGap: { after: gap, on: today, done: true } })}>I didn’t go out</Button>
        </>}>Missing a day is fine. We won’t ask again.</Notice>
      )}

      <div className="grid gap-10 md:grid-cols-[3fr_2fr] md:gap-16">
        <section aria-labelledby="week">
          <h2 id="week" className="text-lead">This week</h2>
          <p className="num mt-1 text-hero leading-none font-bold"><span className="sr-only">Sales </span>{formatMoney(Math.round(now.revenue / 100) * 100, vendor.currency)}</p>
          <p className="mt-3 text-ink-2">
            {comparable
              ? now.revenue === before.revenue ? 'Same sales as these days last week'
                : <><span className="num text-lead font-bold"><Change n={now.revenue - before.revenue} text={formatMoney(Math.round((now.revenue - before.revenue) / 100) * 100, vendor.currency, true)} /></span> against the same days last week</>
              : 'No stops on these days last week to compare with'}
          </p>
          <dl className="mt-5 divide-y divide-line border-y border-line">
            {row('Stops', formatCount(now.stops), comparable ? now.stops - before.stops : null)}
            {row('Orders', formatCount(now.orders), comparable && !now.stopsWithoutOrders && !before.stopsWithoutOrders ? now.orders - before.orders : null)}
            <div className="flex min-h-14 items-baseline justify-between gap-4 py-3"><dt>Regular visits, estimated</dt><dd className="text-right text-ink-2">{status.state === 'learning' ? 'Still learning' : 'Not ready yet'}</dd></div>
          </dl>
          {now.stopsWithoutOrders > 0 && <p className="mt-2 text-small text-ink-2">{now.stopsWithoutOrders === 1 ? 'One stop has' : `${now.stopsWithoutOrders} stops have`} no order count, so orders are higher than shown.</p>}
        </section>
        <ModelStatusBlock />
      </div>
    </div>
  );
}

/** Green when up, red when down, always with the sign. */
const Change = ({ n, text }: { n: number; text: string }) => <span className={n > 0 ? 'text-gain' : n < 0 ? 'text-loss' : 'text-ink-2'}>{n === 0 ? 'Same' : text}</span>;

const HomeSkeleton = () => (
  <div role="status" aria-label="Loading your week" className="space-y-10">
    <div><h1 className="sr-only">Home</h1><Skeleton className="h-7 w-40" /><Skeleton className="mt-2 h-7 w-52" /><Skeleton className="mt-5 h-18 w-full rounded-card! md:max-w-md" /></div>
    <div><Skeleton className="h-6 w-24" /><Skeleton className="mt-3 h-13 w-48" /><Skeleton className="mt-4 h-6 w-64" />
      <div className="mt-5 space-y-8 border-t border-line pt-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-6 w-full" />)}</div></div>
  </div>
);
