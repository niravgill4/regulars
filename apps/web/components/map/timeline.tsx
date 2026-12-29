'use client';
import { Pause, Play } from 'lucide-react';
import { useRef } from 'react';
import type { Stop } from '@regulars/contracts';
import { addDays, daysBetween, formatDate } from '@/lib/dates';
import { moneyFormat } from '@/lib/scenarios';
import { salesOf } from '@/lib/stats';
import { plural } from '@/lib/words';
import { useRegulars } from '../store-provider';
import { Segments } from '../ui';
import type { Playback } from './use-playback';

type Span = { from: string; to: string };
const short = (date: string) => formatDate(date, { month: 'short', day: 'numeric' });

/** Sales week by week. Drag across it, or move an end, to choose the weeks the map counts. */
export function Timeline({ weeks, today, stops, count, span, onSpan, playback, narrow }: { weeks: string[]; today: string; stops: Stop[]; count: Stop[]; span: Span; onSpan: (span: Span) => void; playback: Playback; narrow: boolean }) {
  const { vendor, locations } = useRegulars();
  const money = moneyFormat(vendor!.currency);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ kind: 'from' } | { kind: 'to' } | { kind: 'move'; at: number; from: number; to: number } | { kind: 'new'; at: number } | null>(null);
  const totals = weeks.map((w) => salesOf(stops.filter((s) => s.date >= w && s.date <= addDays(w, 6))));
  const top = Math.max(1, ...totals), last = weeks.length - 1;
  const from = Math.max(0, weeks.indexOf(span.from)), to = Math.max(from, weeks.indexOf(span.to));
  const set = (a: number, b: number) => onSpan({ from: weeks[Math.max(0, a)]!, to: weeks[Math.min(last, b)]! });
  const at = (x: number) => { const r = box.current!.getBoundingClientRect(); return ((x - r.left) / r.width) * weeks.length; };
  const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));

  const down = (e: React.PointerEvent) => {
    const x = at(e.clientX), week = clamp(Math.floor(x), 0, last), reach = Math.min(0.5, (weeks.length * 14) / box.current!.clientWidth);
    e.currentTarget.setPointerCapture(e.pointerId);
    if (Math.abs(x - from) < reach) drag.current = { kind: 'from' };
    else if (Math.abs(x - to - 1) < reach) drag.current = { kind: 'to' };
    else if (x > from && x < to + 1 && to - from < last) drag.current = { kind: 'move', at: x, from, to };
    else { drag.current = { kind: 'new', at: week }; set(week, week); }
  };
  const moved = (e: React.PointerEvent) => {
    const d = drag.current, x = at(e.clientX);
    if (!d) return;
    if (d.kind === 'from') set(clamp(Math.round(x), 0, to), to);
    else if (d.kind === 'to') set(from, clamp(Math.round(x) - 1, from, last));
    else if (d.kind === 'new') { const week = clamp(Math.floor(x), 0, last); set(Math.min(week, d.at), Math.max(week, d.at)); }
    else { const by = clamp(Math.round(x - d.at), -d.from, last - d.to); set(d.from + by, d.to + by); }
  };

  const now = playback.date ? daysBetween(weeks[0]!, playback.date) / 7 : null;
  const recent = to === last ? to - from + 1 : null;
  const spans = [{ value: '4', label: '4 weeks' }, { value: '8', label: '8 weeks' }, ...(weeks.length > 8 ? [{ value: String(weeks.length), label: 'All' }] : [])];
  let month = '';
  return (
    <section aria-label="Timeline" className={`grid grid-cols-[44px_minmax(0,1fr)] gap-x-3.5 gap-y-2 border-t border-line px-4 py-3 md:absolute md:bottom-4 md:left-[380px] md:z-2 md:h-[140px] md:grid-rows-[auto_minmax(0,1fr)] md:rounded-panel md:border-0 md:bg-paper md:py-2.5 md:shadow-float ${narrow ? 'md:right-[368px] md:max-lg:hidden' : 'md:right-[76px]'}`}>
      <button type="button" onClick={playback.toggle} aria-label={playback.playing ? 'Pause' : 'Play your log week by week'} className="row-span-2 grid size-11 place-items-center self-center rounded-pill bg-ink text-paper hover:bg-rail-on">
        {playback.playing ? <Pause aria-hidden size={18} fill="currentColor" strokeWidth={0} /> : <Play aria-hidden size={18} fill="currentColor" strokeWidth={0} className="ml-0.5" />}
      </button>
      <header className="flex min-w-0 flex-wrap items-center gap-x-3 md:flex-nowrap">
        <b className="whitespace-nowrap">{playback.date ? formatDate(playback.date) : `${short(span.from)} to ${to === last ? 'today' : short(addDays(span.to, 6))}`}</b>
        <span className="truncate text-small text-ink-3">{playback.date
          ? playback.at && `${locations.find((l) => l.id === playback.at!.location_id)?.name}, ${money(playback.at.gross_sales_cents ?? 0)}`
          : `${money(salesOf(count))}, ${plural(count.length, 'stop')}`}</span>
        <div className="ml-auto"><Segments small label="Period" options={spans} value={recent ? String(recent) : null} onChange={(n) => set(last - Number(n) + 1, last)} /></div>
      </header>
      <div ref={box} className="relative h-20 cursor-crosshair touch-pan-y select-none md:h-auto" onPointerDown={down} onPointerMove={moved} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
        <div aria-hidden className="absolute inset-x-0 top-0 bottom-4.5 flex items-end">
          {weeks.map((w, i) => {
            const on = now === null ? i >= from && i <= to : i <= now;
            return <span key={w} className="h-full flex-1 px-px md:px-0.5"><span className={`block rounded-t-[3px] ${on ? 'bg-accent' : 'bg-[#d3d7d8]'}`} style={{ marginTop: 0, height: `${(totals[i]! / top) * 94}%`, transform: `translateY(${((1 - (totals[i]! / top) * 0.94) / Math.max(0.001, (totals[i]! / top) * 0.94)) * 100}%)` }} /></span>;
          })}
        </div>
        <div aria-hidden className="absolute inset-x-0 bottom-0 h-4 text-label leading-4 text-ink-3">
          {weeks.map((w, i) => {
            const name = formatDate(addDays(w, 6), { month: 'short' });
            if (name === month || i === last && last > 3) return null;
            month = name;
            return <span key={w} className="absolute" style={{ left: `${(i / weeks.length) * 100}%` }}>{name}</span>;
          })}
        </div>
        {now === null ? (
          <div aria-hidden className="absolute -top-1 bottom-4.5 rounded-[5px] border-[1.500px] border-ink" style={{ left: `${(from / weeks.length) * 100}%`, width: `${((to - from + 1) / weeks.length) * 100}%` }}>
            {['-left-1', '-right-1'].map((side) => <span key={side} className={`absolute top-1/2 h-5 w-1.75 -translate-y-1/2 cursor-ew-resize rounded-pill bg-ink ${side}`} />)}
          </div>
        ) : <div aria-hidden className="absolute -top-1 bottom-4.5 w-0.5 bg-ink" style={{ left: `${(now / weeks.length) * 100}%` }} />}
      </div>
    </section>
  );
}
