'use client';
import { Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { stroke } from '@regulars/design';
import { Page } from '@/components/page';
import { ALL, PlaceFilter } from '@/components/place-filter';
import { SalesTable } from '@/components/sales-table';
import { useSheets } from '@/components/sheets';
import { StopLine } from '@/components/stop-line';
import { useLoaded, useRegulars, useStore } from '@/components/store-provider';
import { useToast } from '@/components/toast';
import { Button, Skeleton } from '@/components/ui';
import { formatDate, todayIn, weekStart } from '@/lib/dates';
import { formatMoney } from '@/lib/money';
import type { StopView } from '@/lib/records';
import { salesOf, served } from '@/lib/stats';
import { useWide } from '@/lib/use-wide';

const PAGE = 60;

export default function Sales() {
  const { vendor, stops, locations } = useRegulars();
  const loaded = useLoaded();
  const sheets = useSheets();
  const store = useStore();
  const toast = useToast();
  const router = useRouter();
  const [place, setPlace] = useState(ALL);
  const [month, setMonth] = useState('');
  const [shown, setShown] = useState(PAGE);

  const wide = useWide();
  if (loaded === 'none') return <Page title="Sales" />;
  if (loaded !== 'ready' || !vendor) return <SalesSkeleton />;

  const today = todayIn(vendor.timezone);
  const used = locations.filter((l) => stops.some((s) => s.location_id === l.id));
  const months = [...new Set(stops.map((s) => s.date.slice(0, 7)))];
  const matching = stops.filter((s) => (place === ALL || s.location_id === place) && (!month || s.date.startsWith(month)));
  const weeks = new Map<string, StopView[]>();
  for (const s of matching.slice(0, shown)) weeks.set(weekStart(s.date), [...(weeks.get(weekStart(s.date)) ?? []), s]);
  // A week cut off by "Show more" still totals all of its stops.
  const totals = (week: string) => served(matching.filter((s) => weekStart(s.date) === week));
  const title = (week: string) => (week === weekStart(today) ? 'This week' : `Week of ${formatDate(week, { month: 'short', day: 'numeric', ...(week.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }) })}`);
  const remove = async (stop: StopView) => {
    const undo = await store?.deleteStop(stop.id);
    toast({ text: 'Stop deleted.', action: undo && { label: 'Undo', run: () => void undo() } });
  };
  const filters = stops.length > 0 && (
    <div className="flex gap-2 max-md:order-last max-md:w-full max-md:[&>*]:min-w-0 max-md:[&>*]:flex-1">
      {used.length > 1 && <PlaceFilter all="All" locations={used} value={place} onChange={(id) => { setPlace(id); setShown(PAGE); }} />}
      {months.length > 1 && <select aria-label="Month" className="field md:w-44!" value={month} onChange={(e) => { setMonth(e.target.value); setShown(PAGE); }}><option value="">All months</option>{months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}</select>}
    </div>
  );

  return (
    <Page title="Sales" controls={<>{filters}<Button kind="quiet" onClick={() => router.push('/import')}>Import</Button><Button onClick={() => sheets.log()}>Log sales</Button></>}>
      {stops.length === 0 ? (
        <div className="mt-4 max-w-md"><p className="text-lead font-bold">No stops yet.</p><p className="mt-1 text-ink-2">Log where you parked and what you sold. Older stops count too, as far back as you have them.</p></div>
      ) : matching.length === 0 ? (
        <div className="mt-6"><p className="text-lead font-bold">No stops match.</p><Button kind="text" onClick={() => { setPlace(ALL); setMonth(''); }}>Show all stops</Button></div>
      ) : wide ? (
        <SalesTable weeks={[...weeks].map(([week, items]) => ({ week, title: title(week), items, totals: totals(week) }))} />
      ) : (
        [...weeks].map(([week, items]) => (
          <section key={week} className="mt-7" aria-label={title(week)}>
            <h2 className="flex justify-between border-b border-line-2 pb-2 text-body">{title(week)}<span className="num">{formatMoney(salesOf(totals(week)), vendor.currency)}</span></h2>
            <ul className="divide-y divide-line">{items.map((s) => <Swipe key={s.id} onDelete={() => void remove(s)}><StopLine stop={s} today={today} onOpen={() => sheets.log({ stopId: s.id })} /></Swipe>)}</ul>
          </section>
        ))
      )}
      {matching.length > shown && <Button kind="quiet" className="mt-6 max-md:w-full" onClick={() => setShown(shown + PAGE)}>Show older stops</Button>}
    </Page>
  );
}

const monthName = (month: string) => formatDate(`${month}-01`, { month: 'long', year: 'numeric' });

/** Swipe left to delete. The same action is a button in the edit sheet, for keyboards and screen readers. */
function Swipe({ onDelete, children }: { onDelete: () => void; children: React.ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; width: number; dx: number; moved: boolean } | null>(null);
  const swallow = useRef(false);
  const place = (dx: number, animate = false) => {
    row.current!.style.transition = animate ? 'transform 200ms ease-out' : 'none';
    row.current!.style.transform = dx ? `translateX(${dx}px)` : '';
  };
  const end = (cancelled: boolean) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.moved) return;
    if (!cancelled && -d.dx > d.width * 0.4) { place(-d.width, true); onDelete(); } else place(0, true);
  };
  return (
    <li className="relative overflow-hidden">
      <span aria-hidden className="absolute inset-0 flex items-center justify-end gap-2 bg-range px-5 font-bold"><Trash2 size={20} strokeWidth={stroke} />Delete</span>
      <div ref={row} className="relative touch-pan-y"
        onPointerDown={(e) => { swallow.current = false; if (e.pointerType !== 'mouse') drag.current = { x: e.clientX, width: e.currentTarget.clientWidth, dx: 0, moved: false }; }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          d.dx = Math.min(0, e.clientX - d.x);
          if (!d.moved && d.dx < -10) { d.moved = true; swallow.current = true; e.currentTarget.setPointerCapture(e.pointerId); }
          if (d.moved) place(d.dx);
        }}
        onPointerUp={() => end(false)} onPointerCancel={() => end(true)}
        onClickCapture={(e) => { if (swallow.current) { e.stopPropagation(); e.preventDefault(); swallow.current = false; } }}>
        {children}
      </div>
    </li>
  );
}

const SalesSkeleton = () => (
  <div role="status" aria-label="Loading your stops" className="px-4 pt-4 md:px-7">
    <h1 className="text-title leading-tight">Sales</h1>
    <div className="mt-8 divide-y divide-line">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="flex h-14 items-center justify-between"><Skeleton className="h-5 w-52" /><Skeleton className="h-5 w-16" /></div>)}</div>
  </div>
);
