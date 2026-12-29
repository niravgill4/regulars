'use client';
import { Plus } from 'lucide-react';
import { useEffect } from 'react';
import type { Location, Stop } from '@regulars/contracts';
import { addDays, formatDate, formatHours } from '@/lib/dates';
import { moneyFormat } from '@/lib/scenarios';
import { onMap, salesOf, served, type WeekDay } from '@/lib/stats';
import { gapToAsk, modelStatus, weekSummary } from '@/lib/summary';
import { LOCATION_TYPES } from '@/lib/words';
import { Learning } from '../model-status';
import { useSheets } from '../sheets';
import { useRegulars, useStore } from '../store-provider';
import { SyncNotice } from '../sync-notice';
import { Button, Notice } from '../ui';

/** This week at a glance, the way to log a stop, and every location ranked by what the map shows. */
export function WeekPanel({ week, today, active, values, show, ran, selected, onPick }: {
  week: WeekDay[]; today: string; active: Location[]; values: Record<string, number | null>; show: (value: number | null) => string; ran: Stop[]; selected: string | null; onPick: (id: string) => void;
}) {
  const { vendor, stops, meta, locations } = useRegulars();
  const store = useStore();
  const sheets = useSheets();
  const money = moneyFormat(vendor!.currency), change = moneyFormat(vendor!.currency, true);
  const { now, before } = weekSummary(stops, today);
  const difference = now.revenue - before.revenue;
  const status = modelStatus(stops);
  const gap = gapToAsk(stops, today, meta.askedGap);
  const firstAsk = gap && meta.askedGap?.after !== gap;
  useEffect(() => { if (firstAsk) void store?.setMeta({ askedGap: { after: gap, on: today, done: false } }); }, [firstAsk, gap, today, store]);
  const name = (id: string) => locations.find((l) => l.id === id)?.name ?? 'Unknown location';
  const loggedToday = stops.some((s) => s.date === today);
  const ranked = [...active].sort((a, b) => (values[b.id] ?? -1) - (values[a.id] ?? -1) || a.name.localeCompare(b.name));
  const roomy = week.length <= 4;

  return (
    <section aria-label="This week" className="flex flex-col gap-4 bg-paper px-2 pt-4 pb-2 md:absolute md:top-4 md:left-4 md:z-3 md:max-h-[calc(100%-2rem)] md:w-[348px] md:overflow-y-auto md:rounded-panel md:shadow-float">
      <div className="space-y-4 px-3 empty:hidden not-has-[section]:hidden">
        <SyncNotice />
        {gap && gap !== addDays(today, -1) && (
          <Notice title={`Nothing logged since ${formatDate(gap, { weekday: 'long', month: 'short', day: 'numeric' })}.`} actions={<>
            <Button kind="quiet" onClick={() => sheets.log({ date: addDays(today, -1) })}>Log a past stop</Button>
            <Button kind="text" onClick={() => void store?.setMeta({ askedGap: { after: gap, on: today, done: true } })}>I didn’t go out</Button>
          </>}>Missing a day is fine. We won’t ask again.</Notice>
        )}
      </div>
      <div className="px-3">
        <h2 className="text-body font-normal tracking-normal text-ink-3">This week so far</h2>
        <p className="figure mt-0.5 text-hero">{money(now.revenue)}</p>
        <p className="mt-1">{now.stops === 0 ? <span className="text-ink-3">No sales logged yet this week</span>
          : before.stops === 0 ? <span className="text-ink-3">Nothing on these days last week to compare with</span>
          : difference === 0 ? 'The same as these days last week'
            : <><b className={difference > 0 ? 'text-gain' : 'text-loss'}>{change(difference)}</b> against the same days last week</>}</p>
      </div>
      <ul className="grid gap-1 px-3" style={{ gridTemplateColumns: `repeat(${Math.max(week.length, 3)}, minmax(0, 1fr))` }}>
        {week.map((d) => <li key={d.date} className="min-w-0"><Day day={d} roomy={roomy} money={money} name={name} onLog={() => (d.stops.length === 1 ? sheets.log({ stopId: d.stops[0]!.id }) : sheets.log({ date: d.date }))} /></li>)}
      </ul>
      <div className="px-3"><Button wide onClick={() => sheets.log()}><Plus aria-hidden size={18} strokeWidth={2} />{loggedToday ? 'Log another stop' : 'Log today’s sales'}</Button></div>

      <div>
        {ranked.map((l) => (
          <button key={l.id} type="button" data-spot={l.id} aria-pressed={l.id === selected} onClick={() => onPick(l.id)} className="grid w-full grid-cols-[minmax(0,1fr)_72px_auto] items-center gap-2.5 rounded-input px-3 py-2 text-left hover:bg-wash aria-pressed:bg-tint">
            <span className="min-w-0"><b className="block truncate">{l.name}</b>
              <span className="block truncate text-label text-ink-3">{onMap(l) ? <>{LOCATION_TYPES[l.type]}{l.typical_start && l.typical_end && `, ${formatHours(l.typical_start, l.typical_end)}`}</> : 'Not on the map yet'}</span></span>
            <Spark stops={ran.filter((s) => s.location_id === l.id)} />
            <b className={`num min-w-13 text-right ${values[l.id] == null ? 'text-small font-normal text-ink-3' : 'text-lead'}`}>{show(values[l.id] ?? null)}</b>
          </button>
        ))}
        {active.length === 0 && <div className="px-3 pb-2"><p className="text-ink-2">Add the places you park and they show on the map.</p><Button kind="quiet" className="mt-3" onClick={() => sheets.location()}>Add a location</Button></div>}
      </div>
      {status.state === 'learning' && <div className="mx-3 border-t border-line pt-4 pb-3"><Learning missing={{ stops: status.stopsLeft, weeks: status.weeksLeft }} /></div>}
    </section>
  );
}

/** As many whole words as fit under a day. */
const shortName = (name: string) => name.split(' ').reduce((all, word) => (`${all} ${word}`.length <= 10 ? `${all} ${word}` : all || word), '').trim();

function Day({ day, roomy, money, name, onLog }: { day: WeekDay; roomy: boolean; money: (n: number) => string; name: (id: string) => string; onLog: () => void }) {
  const done = served(day.stops), cancelled = day.stops.length > 0 && !day.stops.some((s) => !s.cancelled);
  const bar = day.state === 'done' ? 'border-ink' : day.state === 'today' ? 'border-accent' : 'border-line-2';
  const label = day.state === 'today' ? 'Today' : day.weekday;
  const figure = cancelled ? 'Off' : done.length ? (roomy ? money(salesOf(done)) : money(salesOf(done)).replace(/^(\D*)(\d+)[.,\s](\d)\d\d$/, '$1$2.$3k')) : day.state === 'ahead' ? '' : 'Add';
  const place = day.stops.length > 1 ? `${day.stops.length} stops` : day.stops[0] ? name(day.stops[0].location_id) : day.state === 'missing' ? 'Not logged' : '';
  const words = day.state === 'ahead' ? '' : `${formatDate(day.date, { weekday: 'long', month: 'short', day: 'numeric' })}, ${cancelled ? 'cancelled' : done.length ? `${money(salesOf(done))}, ${place}` : 'not logged'}. ${day.stops.length === 1 ? 'Edit' : 'Log sales'}`;
  const content = (
    <span className={`block h-full border-t-3 pt-1.5 text-label leading-snug text-ink-3 ${bar}`}>
      {label}<b className="num block truncate text-body text-ink">{figure || ' '}</b>{roomy && <span className="block truncate">{shortName(place) || ' '}</span>}
      {words && <span className="sr-only"> {words}</span>}
    </span>
  );
  if (day.state === 'ahead') return content;
  return <button type="button" onClick={onLog} className="block min-h-11 w-full text-left hover:[&_b]:underline">{content}</button>;
}

/** The last ten stops at a place, against the best stop there. */
function Spark({ stops }: { stops: Stop[] }) {
  const last = stops.slice(-10), top = Math.max(1, ...last.map((s) => s.gross_sales_cents ?? 0));
  return (
    <svg viewBox="0 0 72 26" aria-hidden className="h-6.5 w-18">
      {last.map((s, i) => { const h = Math.max(1, ((s.gross_sales_cents ?? 0) / top) * 26); return <rect key={s.id} x={(10 - last.length + i) * 7.3} y={26 - h} width="5" height={h} rx="1.200" fill={i === last.length - 1 ? 'var(--accent)' : '#c5cacc'} />; })}
    </svg>
  );
}
