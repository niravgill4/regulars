'use client';
import { X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import type { Location } from '@regulars/contracts';
import { stroke } from '@regulars/design';
import { daysBetween, formatDate, formatHours } from '@/lib/dates';
import type { StopView } from '@/lib/records';
import { moneyFormat } from '@/lib/scenarios';
import { hasWeather, isWet, METRICS, onMap, served, WEEKDAY_ORDER, weekdayOf } from '@/lib/stats';
import { modelStatus } from '@/lib/summary';
import { LOCATION_TYPES, plural, weatherText } from '@/lib/words';
import { useSheets } from '../sheets';
import { useRegulars } from '../store-provider';
import { useTip } from '../tip';
import { Button } from '../ui';

const average = METRICS.average.of;

/** Everything the log says about one location. */
export function SpotPanel({ location: l, stops, from, today, onClose }: { location: Location; stops: StopView[]; from: string; today: string; onClose: () => void }) {
  const { vendor } = useRegulars();
  const router = useRouter();
  const sheets = useSheets();
  const tip = useTip();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [l.id]);
  const money = moneyFormat(vendor!.currency);
  const here = stops.filter((s) => s.location_id === l.id), ran = served(here).filter((s) => s.date >= from);
  const top = Math.max(1, ...ran.map((s) => s.gross_sales_cents ?? 0)), length = Math.max(1, daysBetween(from, today));
  const days = WEEKDAY_ORDER.map((d) => ({ day: d, average: average(ran.filter((s) => weekdayOf(s.date) === d)) })).filter((d) => d.average !== null);
  const best = Math.max(1, ...days.map((d) => d.average!));
  const known = ran.filter(hasWeather), wet = known.filter(isWet), dry = known.filter((s) => !isWet(s));
  const facts: [string, string][] = [
    ...(wet.length && dry.length ? [[money(average(dry)!), 'on dry days'], [money(average(wet)!), 'with rain or snow']] as [string, string][] : []),
    [String(ran.filter((s) => s.sold_out_at).length), 'sold out early'], [String(here.filter((s) => s.cancelled && s.date >= from).length), 'cancelled'],
  ];
  return (
    <section aria-label={l.name} className="order-first bg-paper px-5 pt-4 pb-5 md:absolute md:top-4 md:right-4 md:z-3 md:max-h-[calc(100%-2rem)] md:w-[336px] md:overflow-y-auto md:rounded-panel md:shadow-float" onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0"><h2 ref={heading} tabIndex={-1} className="text-title leading-tight outline-none wrap-break-word">{l.name}</h2>
          <p className="mt-0.5 text-ink-3">{LOCATION_TYPES[l.type]}{l.typical_start && l.typical_end && `, ${formatHours(l.typical_start, l.typical_end)}`}</p></div>
        <button type="button" aria-label="Close" onClick={onClose} className="-mt-2 -mr-3 grid size-11 shrink-0 place-items-center rounded-input hover:bg-wash md:size-9"><X aria-hidden size={20} strokeWidth={stroke} /></button>
      </header>
      {!onMap(l) && <div className="mt-4 rounded-card bg-wash px-4 py-3"><p>It has no address yet, so it isn’t on the map and its weather can’t fill in.</p><Button kind="text" onClick={() => sheets.location(l.id)}>Add an address</Button></div>}
      {ran.length === 0 ? <p className="mt-5 text-ink-2">No sales logged here yet.</p> : (
        <>
          <p className="figure mt-4 text-figure">{money(average(ran)!)}</p>
          <p className="text-ink-3">average over {plural(ran.length, 'stop')} since {formatDate(ran[0]!.date, { month: 'long', day: 'numeric' })}</p>
          <h3 className="mt-5 mb-2">Every stop</h3>
          <svg viewBox="0 0 296 86" className="chart" role="img" aria-label={`Sales at each of ${plural(ran.length, 'stop')}, from ${money(Math.min(...ran.map((s) => s.gross_sales_cents!)))} to ${money(top)}`}>
            <path d="M0 85.500H296" stroke="var(--line-2)" />
            {ran.map((s) => (
              <circle key={s.id} cx={5 + (daysBetween(from, s.date) / length) * 286} cy={81 - (s.gross_sales_cents! / top) * 75} r="4" fill={isWet(s) ? '#fff' : 'var(--accent)'} stroke="var(--accent)" strokeWidth="1.600"
                {...tip([formatDate(s.date), money(s.gross_sales_cents!), weatherText(s.weather, vendor!.timezone)].filter(Boolean).join('\n'))} />
            ))}
          </svg>
          {known.length > 0 && <p className="mt-1.5 flex gap-4 text-label text-ink-2"><Dot />Dry or not recorded<Dot open />Rain or snow</p>}
          <h3 className="mt-5 mb-1">By day</h3>
          <ul className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${Math.max(days.length, 3)}, minmax(0, 1fr))` }}>
            {days.map((d) => (
              <li key={d.day} className="flex h-28 flex-col justify-end text-center text-small">
                <b className="num order-1 mb-1">{money(d.average!)}</b>
                <span aria-hidden className={`order-2 rounded-t ${d.average === best ? 'bg-accent' : 'bg-accent-soft'}`} style={{ height: (d.average! / best) * 62 }} />
                <span className="order-3 border-t border-line-2 pt-1 text-label text-ink-3">{d.day}</span>
              </li>
            ))}
          </ul>
          <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-2.5">{facts.map(([value, label]) => <div key={label} className="flex flex-col"><dt className="order-2 text-small text-ink-3">{label}</dt><dd className="num text-lead font-bold">{value}</dd></div>)}</dl>
        </>
      )}
      <div className="mt-5 flex gap-2">
        {modelStatus(stops).state === 'enough' && <Button className="flex-1" onClick={() => router.push(`/planner?try=${l.id}`)}>Try another day here</Button>}
        <Button kind="quiet" className={modelStatus(stops).state === 'enough' ? '' : 'flex-1'} onClick={() => sheets.location(l.id)}>Edit<span className="sr-only"> {l.name}</span></Button>
      </div>
    </section>
  );
}

const Dot = ({ open = false }: { open?: boolean }) => <span aria-hidden className={`mt-1 -mr-2.5 size-2.5 rounded-pill border-[1.600px] border-accent ${open ? '' : 'bg-accent'}`} />;
