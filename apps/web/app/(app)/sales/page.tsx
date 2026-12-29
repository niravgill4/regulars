'use client';
import { Plus, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { stroke } from '@regulars/design';
import { useSheets } from '@/components/sheets';
import { StopLine } from '@/components/stop-line';
import { useLoaded, useRegulars, useStore } from '@/components/store-provider';
import { useToast } from '@/components/toast';
import { Button, Skeleton } from '@/components/ui';
import { formatDate, todayIn } from '@/lib/dates';
import type { StopView } from '@/lib/records';

const PAGE = 50;

export default function Stops() {
  const { vendor, stops, locations } = useRegulars();
  const loaded = useLoaded();
  const sheets = useSheets();
  const store = useStore();
  const toast = useToast();
  const [place, setPlace] = useState('');
  const [month, setMonth] = useState('');
  const [shown, setShown] = useState(PAGE);

  if (loaded === 'none') return <h1 className="text-title">Stops</h1>;
  if (loaded !== 'ready' || !vendor) return <StopsSkeleton />;

  const today = todayIn(vendor.timezone);
  const months = [...new Set(stops.map((s) => s.date.slice(0, 7)))];
  const matching = stops.filter((s) => (!place || s.location_id === place) && (!month || s.date.startsWith(month)));
  const groups = new Map<string, StopView[]>();
  for (const s of matching.slice(0, shown)) {
    const key = s.date.slice(0, 7);
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  const remove = async (stop: StopView) => {
    const undo = await store?.deleteStop(stop.id);
    toast({ text: 'Stop deleted.', action: undo && { label: 'Undo', run: () => void undo() } });
  };

  return (
    <>
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-title">Stops</h1>
        <Button onClick={() => sheets.log()}><Plus aria-hidden strokeWidth={stroke} />Log a stop</Button>
      </div>
      {stops.length === 0 ? (
        <div className="mt-10 max-w-md">
          <p className="text-lead font-bold">No stops yet.</p>
          <p className="mt-1 text-ink-2">Log where you parked and what you sold. Older stops count too, as far back as you have them.</p>
        </div>
      ) : (
        <>
          <div className="mt-6 grid grid-cols-2 gap-3 md:max-w-lg">
            <label className="min-w-0 text-small text-ink-2">Location
              <select className="field mt-1 text-ellipsis" value={place} onChange={(e) => { setPlace(e.target.value); setShown(PAGE); }}>
                <option value="">All</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </label>
            <label className="min-w-0 text-small text-ink-2">Month
              <select className="field mt-1 text-ellipsis" value={month} onChange={(e) => { setMonth(e.target.value); setShown(PAGE); }}>
                <option value="">All</option>{months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
              </select>
            </label>
          </div>
          {matching.length === 0 && (
            <div className="mt-10"><p className="text-lead font-bold">No stops match.</p><Button kind="text" onClick={() => { setPlace(''); setMonth(''); }}>Show all stops</Button></div>
          )}
          {[...groups].map(([key, items]) => (
            <section key={key} className="mt-8" aria-label={monthName(key)}>
              <h2 className="border-b border-line pb-2 text-body">{monthName(key)}</h2>
              <ul className="divide-y divide-line">
                {items.map((s) => <Swipe key={s.id} onDelete={() => void remove(s)}><StopLine stop={s} today={today} onOpen={() => sheets.log({ stopId: s.id })} /></Swipe>)}
              </ul>
            </section>
          ))}
          {matching.length > shown && <Button kind="quiet" wide className="mt-6" onClick={() => setShown(shown + PAGE)}>Show more</Button>}
        </>
      )}
    </>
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

const StopsSkeleton = () => (
  <div role="status" aria-label="Loading your stops">
    <div className="flex items-center justify-between"><h1 className="text-title">Stops</h1><Skeleton className="h-13 w-36 rounded-card!" /></div>
    <div className="mt-6 grid grid-cols-2 gap-3 md:max-w-lg"><Skeleton className="h-19 rounded-input!" /><Skeleton className="h-19 rounded-input!" /></div>
    <div className="mt-8 divide-y divide-line">
      {[0, 1, 2, 3, 4].map((i) => <div key={i} className="flex h-18 items-center justify-between"><div><Skeleton className="h-5 w-40" /><Skeleton className="mt-2 h-4 w-28" /></div><Skeleton className="h-6 w-16" /></div>)}
    </div>
  </div>
);
