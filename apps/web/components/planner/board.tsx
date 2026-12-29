'use client';
import { Pencil, Plus, Undo2 } from 'lucide-react';
import { useState } from 'react';
import type { Location, Weekday } from '@regulars/contracts';
import { stroke } from '@regulars/design';
import { formatHours } from '@/lib/dates';
import { boardDays, changed, dropPlace, moved, rehoured, removeCard, restoreCard, sendTo, takesTurns, type Card, type Plan } from '@/lib/planner';
import { moneyFormat, oftenText, WEEKDAY_NAMES } from '@/lib/scenarios';
import { METRICS, served, weekdayOf } from '@/lib/stats';
import { plural } from '@/lib/words';
import { useRegulars } from '../store-provider';
import { FieldError } from '../ui';

const OFF = 'off', NOW = 'now';
const dropped = (e: React.DragEvent) => e.dataTransfer.getData('text/plain');

/** The week, a column per day worked. Change a place in its list, or drop one from the map onto a day. */
export function Board({ plan, errors, edit, openStop }: { plan: Plan; errors: Record<string, string>; edit: (plan: Plan) => void; openStop: (at: { card?: Card; place?: string }) => void }) {
  const { locations, trucks } = useRegulars();
  const [over, setOver] = useState<Weekday | 'new' | null>(null);
  const zone = (at: Weekday | 'new', drop: (place: Location) => void) => ({
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); if (over !== at) setOver(at); },
    onDragLeave: (e: React.DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); },
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setOver(null); const place = locations.find((l) => l.id === dropped(e)); if (place) drop(place); },
  });
  const days = boardDays(plan).filter((d) => d.cards.length);
  return (
    <div className="grid gap-3 md:auto-cols-fr md:grid-flow-col">
      {days.map(({ weekday, cards }) => (
        <section key={weekday} aria-label={WEEKDAY_NAMES[weekday]} {...zone(weekday, (place) => edit(dropPlace(plan, weekday, place, cards[0]?.truck ?? trucks[0]!.id)))}
          className={`min-w-0 rounded-card border-[1.500px] px-3.5 pt-3 pb-3 ${over === weekday ? 'border-ink bg-paper' : cards.some(changed) ? 'border-accent bg-paper' : 'border-transparent bg-wash'}`}>
          <h2 className="text-body tracking-normal">{WEEKDAY_NAMES[weekday]}</h2>
          <div className="divide-y divide-line [&>*+*]:mt-2 [&>*+*]:pt-2">{cards.map((card) => <StopCard key={card.key} {...{ card, plan, edit, openStop }} error={errors[card.key]} />)}</div>
        </section>
      ))}
      <button type="button" onClick={() => openStop({})} {...zone('new', (place) => openStop({ place: place.id }))}
        className={`flex min-h-14 min-w-0 items-center justify-center gap-2 rounded-card border-[1.500px] border-dashed px-3 font-bold hover:border-ink md:flex-col md:gap-1 ${over === 'new' ? 'border-ink' : 'border-line-2'}`}>
        <Plus aria-hidden size={20} strokeWidth={stroke} />Add a stop
      </button>
    </div>
  );
}

function StopCard({ card: c, plan, edit, openStop, error }: { card: Card; plan: Plan; edit: (plan: Plan) => void; openStop: (at: { card: Card }) => void; error?: string }) {
  const { vendor, locations, trucks, stops } = useRegulars();
  const name = (id: string) => locations.find((l) => l.id === id)?.name ?? 'a location you removed';
  const here = served(stops).filter((s) => s.location_id === c.location && weekdayOf(s.date) === c.weekday);
  const average = METRICS.average.of(here), money = moneyFormat(vendor!.currency);
  const main = c.was[0], turns = takesTurns(c), asNow = c.was.length > 0 && !changed(c);
  const pick = (value: string) => edit(value === OFF ? removeCard(plan, c.key) : value === NOW ? restoreCard(plan, c.key) : sendTo(plan, c.key, value));
  const others = c.was.slice(1).map((s) => name(s.location_id)).join(' or ');
  const change = c.off ? `Instead of ${turns ? 'mostly ' : ''}${name(c.location)}` : !main ? 'New stop' : moved(c) ? `Instead of ${turns ? 'mostly ' : ''}${name(main.location_id)}` : rehoured(c) ? 'New hours' : turns && c.set ? 'Every week' : null;
  return (
    <div>
      <select aria-label={`${WEEKDAY_NAMES[c.weekday]}, where to go`} value={c.off ? OFF : asNow ? NOW : c.location} onChange={(e) => pick(e.target.value)} className="quiet-select min-h-11 w-full rounded-input bg-transparent pr-6! text-lead font-bold md:min-h-8" style={{ backgroundPositionX: 'right 2px' }}>
        {main && <option value={NOW}>{name(main.location_id)}{!asNow && ' (as now)'}</option>}
        {locations.filter((l) => (l.active || l.id === c.location) && (l.id !== main?.location_id || (!turns && c.set && l.id === c.location))).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        {main && turns && <option value={main.location_id}>Always {name(main.location_id)}</option>}
        <option value={OFF}>{main ? 'Stay home' : 'Remove this stop'}</option>
      </select>
      <div className="flex min-h-11 items-center text-small text-ink-2 md:min-h-6">
        {c.off ? 'No sales this day' : (
          <button type="button" className="group flex min-h-11 items-center gap-1.5 text-left hover:text-ink md:min-h-6" onClick={() => openStop({ card: c })}>
            {[c.start && c.end ? formatHours(c.start, c.end) : 'No hours set', trucks.length > 1 && trucks.find((t) => t.id === c.truck)?.name].filter(Boolean).join(', ')}<Pencil aria-hidden size={13} strokeWidth={stroke} /><span className="sr-only">, edit {WEEKDAY_NAMES[c.weekday]} at {name(c.location)}</span>
          </button>
        )}
        {main && changed(c) && <button type="button" className="ml-auto flex min-h-11 items-center gap-1 hover:text-ink md:min-h-6" aria-label={`Undo, put ${WEEKDAY_NAMES[c.weekday]} back as it was`} onClick={() => edit(restoreCard(plan, c.key))}><Undo2 aria-hidden size={14} strokeWidth={stroke} />Undo</button>}
      </div>
      {change && <p className="text-small font-medium text-accent-ink">{change}</p>}
      {!c.off && <p className="text-small text-ink-3">{here.length ? `${money(average!)} a stop, ${plural(here.length, `${c.weekday} stop`)}` : `Never tried on a ${WEEKDAY_NAMES[c.weekday]}`}</p>}
      {asNow && (turns ? <p className="text-small text-pretty md:truncate text-ink-3" title={others}>Some weeks {others}</p> : oftenText(main!.share) && <p className="text-small text-ink-3">{oftenText(main!.share)!.replace('about', 'About')}</p>)}
      {error && <FieldError>{error}</FieldError>}
    </div>
  );
}
