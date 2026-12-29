'use client';
import { useState } from 'react';
import type { Weekday } from '@regulars/contracts';
import { addCard, editCard, removeCard, type Card, type Plan } from '@/lib/planner';
import { WEEKDAY_NAMES } from '@/lib/scenarios';
import { WEEKDAY_ORDER } from '@/lib/stats';
import { Sheet, SheetBody, SheetFooter } from '../sheet';
import { useRegulars } from '../store-provider';
import { Button, Chips, Field } from '../ui';

/** One stop of the plan in full: day, place, hours and truck. Does with a keyboard what dragging does with a mouse. */
export function StopSheet({ plan, card, place, day, onSave, onClose }: { plan: Plan; card?: Card; place?: string; day?: Weekday; onSave: (plan: Plan) => void; onClose: () => void }) {
  const { locations, trucks } = useRegulars();
  const active = locations.filter((l) => l.active || l.id === card?.location);
  const [form, setForm] = useState(() => {
    const at = active.find((l) => l.id === (card?.location ?? place));
    return { weekday: card?.weekday ?? day ?? null, location: at?.id ?? '', truck: card?.truck ?? trucks[0]?.id ?? '', start: card?.start ?? at?.typical_start ?? '', end: card?.end ?? at?.typical_end ?? '' };
  });
  const [tried, setTried] = useState(false);
  const errors = !tried ? {} : {
    weekday: form.weekday ? undefined : 'Pick a day.', location: form.location ? undefined : 'Pick a location.', start: form.start ? undefined : 'Add a start time.',
    end: !form.end ? 'Add an end time.' : form.end === form.start ? 'The end has to be different from the start.' : undefined,
  };
  const pick = (id: string) => { const l = locations.find((x) => x.id === id); setForm({ ...form, location: id, ...(card?.was.length ? {} : { start: l?.typical_start ?? form.start, end: l?.typical_end ?? form.end }) }); };
  const save = () => {
    setTried(true);
    if (!form.weekday || !form.location || !form.start || !form.end || form.start === form.end) return;
    const hours = { location: form.location, truck: form.truck, start: form.start, end: form.end };
    if (card) onSave(editCard(plan, card.key, hours));
    else { const next = addCard(plan, form.weekday, locations.find((l) => l.id === form.location)!, form.truck); onSave(editCard(next, next.cards.at(-1)!.key, hours)); }
    onClose();
  };
  return (
    <Sheet title={card ? WEEKDAY_NAMES[card.weekday] : 'Add a stop'} onClose={onClose}>
      <SheetBody>
        {!card && <Chips legend="Day" options={WEEKDAY_ORDER.map((d) => ({ value: d, label: d }))} value={form.weekday} onChange={(weekday) => setForm({ ...form, weekday })} error={errors.weekday} />}
        <Field label="Location" error={errors.location}>{(p) => <select {...p} className="field" value={form.location} onChange={(e) => pick(e.target.value)}><option value="" disabled>Pick a location</option>{active.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>}</Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Start" error={errors.start}>{(p) => <input {...p} type="time" className="field" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} />}</Field>
          <Field label="End" error={errors.end}>{(p) => <input {...p} type="time" className="field" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} />}</Field>
        </div>
        {trucks.length > 1 && !card?.was.length && <Field label="Truck">{(p) => <select {...p} className="field" value={form.truck} onChange={(e) => setForm({ ...form, truck: e.target.value })}>{trucks.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>}</Field>}
        {card && !card.off && <Button kind="text" onClick={() => { onSave(removeCard(plan, card.key)); onClose(); }}>{card.was.length ? 'Stay home instead' : 'Remove this stop'}</Button>}
      </SheetBody>
      <SheetFooter><Button wide onClick={save}>{card ? 'Update the plan' : 'Add to the plan'}</Button></SheetFooter>
    </Sheet>
  );
}
