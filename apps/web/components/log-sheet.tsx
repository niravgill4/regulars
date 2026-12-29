'use client';
import { Plus } from 'lucide-react';
import { useRef, useState } from 'react';
import type { Stop } from '@regulars/contracts';
import { stroke } from '@regulars/design';
import { formatDate, formatTime, relativeDate, todayIn } from '@/lib/dates';
import { currencySymbol, parseMoney } from '@/lib/money';
import type { StopEdit } from '@/lib/store';
import { recentLocations } from '@/lib/summary';
import { CANCEL_REASONS, CONDITIONS, degrees, usesFahrenheit, weatherText } from '@/lib/words';
import { useLocationForm } from './location-form';
import { Sheet, SheetBody, SheetFooter } from './sheet';
import { useOnline, useRegulars, useStore } from './store-provider';
import { useToast } from './toast';
import { Button, Chips, Field, FieldError, Switch } from './ui';

const REASONS = Object.entries(CANCEL_REASONS).map(([value, label]) => ({ value: value as NonNullable<Stop['cancel_reason']>, label }));
const SKIES = Object.entries(CONDITIONS).map(([value, label]) => ({ value: value as NonNullable<Stop['weather']['condition']>, label }));
type Errors = Partial<Record<'location' | 'sales' | 'orders' | 'date' | 'temp', string>>;

const amount = (cents: number | null) => (cents === null ? '' : cents % 100 ? (cents / 100).toFixed(2) : String(cents / 100));

export function LogSheet({ stopId, date: firstDate, onClose, onOpenStop }: { stopId?: string; date?: string; onClose: () => void; onOpenStop: (id: string) => void }) {
  const { vendor, trucks, locations, stops, connection } = useRegulars();
  const [adding, setAdding] = useState(false);
  const store = useStore();
  const online = useOnline();
  const toast = useToast();
  const timezone = vendor?.timezone ?? 'UTC';
  const today = todayIn(timezone);
  const stop = stops.find((s) => s.id === stopId);
  const choices = recentLocations(locations, stops);
  const activeTrucks = trucks.filter((t) => t.active || t.id === stop?.truck_id);
  const fahrenheit = usesFahrenheit(timezone);

  const [truckId, setTruckId] = useState(stop?.truck_id ?? stops[0]?.truck_id ?? activeTrucks[0]?.id ?? null);
  const [locationId, setLocationId] = useState(stop?.location_id ?? (choices.length === 1 ? choices[0]!.id : null));
  const [date, setDate] = useState(stop?.date ?? firstDate ?? today);
  const [sales, setSales] = useState(amount(stop?.gross_sales_cents ?? null));
  const [orders, setOrders] = useState(stop?.transactions_count?.toString() ?? '');
  const [soldOut, setSoldOut] = useState(stop?.sold_out_at ?? '');
  const [cancelled, setCancelled] = useState(stop?.cancelled ?? false);
  const [reason, setReason] = useState(stop?.cancel_reason ?? null);
  /** Null until the owner changes them, so the location's usual hours apply. */
  const [hours, setHours] = useState<{ start: string; end: string } | null>(stop ? { start: stop.start_time ?? '', end: stop.end_time ?? '' } : null);
  const [weather, setWeather] = useState<{ sky: Stop['weather']['condition']; temp: string } | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const edit = <A,>(fn: (value: A) => void) => (value: A) => { setDirty(true); fn(value); };

  const location = locations.find((l) => l.id === locationId);
  const usual = { start: location?.typical_start ?? '', end: location?.typical_end ?? '' };
  const start = hours?.start ?? usual.start;
  const twin = stops.find((s) => s.id !== stopId && s.truck_id === truckId && s.location_id === locationId && s.date === date && (s.start_time ?? '') === start);
  const locationOptions = [...choices, ...(location && !location.active ? [location] : [])].map((l) => ({ value: l.id, label: l.name }));

  async function save() {
    const cents = parseMoney(sales);
    const count = orders.trim() === '' ? null : /^\d{1,5}$/.test(orders.trim()) ? Number(orders) : NaN;
    const temp = weather?.temp.trim() ? Number(weather.temp.replace(',', '.').replace('−', '-')) : null;
    const found: Errors = {};
    if (!locationId) found.location = 'Pick where you were.';
    if (!date || date > today) found.date = 'Pick today or an earlier day.';
    if (!cancelled && cents === null) found.sales = sales.trim() ? 'Enter an amount like 1240 or 1240.50.' : 'Enter the sales for this stop. Use 0 if you sold nothing.';
    if (!cancelled && Number.isNaN(count)) found.orders = 'Enter a whole number, like 86.';
    if (temp !== null && !(temp > -80 && temp < 140)) found.temp = 'Enter a temperature like 72.';
    setErrors(found);
    if (Object.keys(found).length) {
      requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid=true], fieldset[aria-describedby] input')?.focus());
      return;
    }
    if (!truckId) return toast({ text: 'Your truck hasn’t loaded yet. Try again once you’re online.' });
    if (!store || !locationId || twin) return;

    const next: StopEdit = {
      truck_id: truckId, location_id: locationId, date,
      gross_sales_cents: cancelled ? null : cents, transactions_count: cancelled ? null : count,
      sold_out_at: cancelled ? null : soldOut || null, cancelled, cancel_reason: cancelled ? reason : null,
      ...(hours ? { start_time: hours.start || null, end_time: hours.end || null } : {}),
      ...(weather && (weather.sky || temp !== null) ? { weather: {
        condition: weather.sky, temp_c: temp === null ? null : fahrenheit ? Math.round((temp - 32) / 0.18) / 10 : temp,
        precip_mm: stop?.weather.precip_mm ?? null, wind_kph: stop?.weather.wind_kph ?? null,
      } } : {}),
    };
    setSaving(true);
    try {
      if (stop) {
        const changed = Object.fromEntries(Object.entries(next).filter(([key, value]) => key === 'weather' || stop[key as keyof Stop] !== value));
        if (Object.keys(changed).length) await store.updateStop(stop.id, changed);
      } else await store.createStop(next as Parameters<typeof store.createStop>[0]);
    } catch {
      setSaving(false);
      toast({ text: 'Couldn’t save on this device. Check that it has free space, then try again.' });
      return;
    }
    toast({ text: online && connection !== 'unreachable' ? 'Saved.' : 'Saved on this device, will sync when online.' });
    onClose();
  }

  async function remove() {
    const undo = await store?.deleteStop(stop!.id);
    toast({ text: 'Stop deleted.', action: undo && { label: 'Undo', run: () => void undo() } });
    onClose();
  }

  const title = stop ? 'Edit stop' : 'Log a stop';
  if (adding || !choices.length && !stop) {
    return (
      <AddLocation title={adding ? 'Add a location' : 'Where do you park?'} onClose={onClose} onBack={adding ? () => setAdding(false) : undefined}
        onSaved={(id) => { edit(setLocationId)(id); setAdding(false); }} />
    );
  }

  const savedWeather = stop && weatherText(stop.weather, timezone);
  return (
    <Sheet title={title} dirty={dirty && !saving} onClose={onClose}>
      <form ref={form} noValidate className="contents" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <SheetBody>
          {stop?.problem && (
            <div>
              <FieldError>{Object.values(stop.problem.fields ?? {})[0] ?? stop.problem.message}</FieldError>
              <div className="mt-2 flex flex-wrap gap-x-5">
                {stop.problem.existingId && stops.some((s) => s.id === stop.problem!.existingId) && <Button kind="text" onClick={() => onOpenStop(stop.problem!.existingId!)}>Open the other one</Button>}
                <Button kind="text" onClick={() => { void store?.discard(stop.id); onClose(); }}>Drop this change</Button>
              </div>
            </div>
          )}
          <Chips legend="Where" options={locationOptions} value={locationId} onChange={edit(setLocationId)} error={errors.location}
            extra={<button type="button" onClick={() => setAdding(true)} className="inline-flex min-h-11 items-center gap-1 rounded-input px-3 md:min-h-10 font-bold hover:bg-wash"><Plus aria-hidden size={20} strokeWidth={stroke} />Add</button>} />
          {activeTrucks.length > 1 && <Chips legend="Truck" options={activeTrucks.map((t) => ({ value: t.id, label: t.name }))} value={truckId} onChange={edit(setTruckId)} />}

          {!cancelled && (
            <div className="grid grid-cols-[3fr_2fr] gap-3">
              <Field label="Sales" error={errors.sales}>
                {(p) => (
                  <div className="relative">
                    <span aria-hidden className="absolute inset-y-0 left-3.5 flex items-center text-figure text-ink-2">{currencySymbol(vendor?.currency ?? 'USD')}</span>
                    <input {...p} inputMode="decimal" autoComplete="off" className="field num min-h-14! text-figure! font-bold" value={sales} onChange={(e) => edit(setSales)(e.target.value)}
                      style={{ paddingLeft: `calc(1.25rem + ${currencySymbol(vendor?.currency ?? 'USD').length} * 1.1rem)` }} />
                  </div>
                )}
              </Field>
              <Field label="Orders" error={errors.orders}>
                {(p) => <input {...p} inputMode="numeric" autoComplete="off" className="field num min-h-14! text-figure! font-bold" value={orders} onChange={(e) => edit(setOrders)(e.target.value)} />}
              </Field>
            </div>
          )}
          {twin && (
            <div>
              <FieldError>You already logged {location?.name} for {relativeDate(date, today).toLowerCase()}.</FieldError>
              <p className="mt-1 text-small text-ink-2">If you were there twice, change the start time below.</p>
              <Button kind="text" onClick={() => onOpenStop(twin.id)}>Open that stop</Button>
            </div>
          )}

          <div className="divide-y divide-line border-y border-line">
            <Row label="Date" open={Boolean(errors.date)} summary={date ? relativeDate(date, today) : 'Pick a day'}>
              <Field label="Date" error={errors.date}>{(p) => <input {...p} type="date" className="field" value={date} max={today} onChange={(e) => edit(setDate)(e.target.value)} />}</Field>
            </Row>
            <Row label="Hours" open={Boolean(twin)} summary={start ? <Hours start={start} end={hours?.end ?? usual.end} /> : 'Not set'}>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(9.25rem,1fr))] gap-3">
                <label className="font-bold">Start<input type="time" className="field mt-2 font-normal" value={start} onChange={(e) => edit(setHours)({ start: e.target.value, end: hours?.end ?? usual.end })} /></label>
                <label className="font-bold">End<input type="time" className="field mt-2 font-normal" value={hours?.end ?? usual.end} onChange={(e) => edit(setHours)({ start, end: e.target.value })} /></label>
              </div>
            </Row>
            {!cancelled && (
              <Row label="Sold out" summary={soldOut ? <Hours start={soldOut} /> : 'No'}>
                <Field label="Sold out at">{(p) => <input {...p} type="time" className="field" value={soldOut} onChange={(e) => edit(setSoldOut)(e.target.value)} />}</Field>
                {soldOut && <Button kind="text" onClick={() => edit(setSoldOut)('')}>Clear, didn’t sell out</Button>}
              </Row>
            )}
            <Row label="Weather" open={Boolean(errors.temp)} summary={weather?.sky ? CONDITIONS[weather.sky] : savedWeather ?? (location?.lat == null ? 'Add it yourself' : 'Fills in after saving')}
              onOpen={() => { if (!weather) setWeather({ sky: stop?.weather.condition ?? null, temp: stop?.weather.temp_c == null ? '' : String(degrees(stop.weather.temp_c, fahrenheit)) }); }}>
              <div className="space-y-4">
                <Chips legend="Sky" options={SKIES} value={weather?.sky ?? null} onChange={(sky) => edit(setWeather)({ sky, temp: weather?.temp ?? '' })} />
                <Field label={`Temperature, °${fahrenheit ? 'F' : 'C'} (optional)`} error={errors.temp}>
                  {(p) => <input {...p} inputMode="text" autoComplete="off" className="field num max-w-32" value={weather?.temp ?? ''} onChange={(e) => edit(setWeather)({ sky: weather?.sky ?? null, temp: e.target.value })} />}
                </Field>
                {stop?.weather.source !== 'manual' && location?.lat != null && <p className="text-small text-ink-2">What you enter here replaces the weather we look up.</p>}
              </div>
            </Row>
          </div>

          <div className="space-y-4">
            <Switch label="Cancelled?" checked={cancelled} onChange={edit(setCancelled)} />
            {cancelled && <div className="rise"><Chips legend="Why? (optional)" options={REASONS} value={reason} onChange={edit(setReason)} /></div>}
          </div>
          {stop && <Button kind="quiet" wide onClick={remove}>Delete stop</Button>}
        </SheetBody>
        <SheetFooter>
          <Button type="submit" wide disabled={saving || Boolean(twin)}>{stop ? 'Save changes' : cancelled ? 'Save cancelled stop' : 'Save stop'}</Button>
          {date !== today && !stop && <p className="mt-2 text-center text-small text-ink-2">For {date && formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' })}</p>}
        </SheetFooter>
      </form>
    </Sheet>
  );
}

const Hours = ({ start, end }: { start: string; end?: string }) => <>{formatTime(start)}{end && ` to ${formatTime(end)}`}</>;


/** A read-only line that opens to edit. Keeps the everyday form to where, sales and orders. */
function Row({ label, summary, open: forced = false, onOpen, children }: { label: string; summary: React.ReactNode; open?: boolean; onOpen?: () => void; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const shown = open || forced;
  return (
    <div>
      <button type="button" aria-expanded={shown} onClick={() => { setOpen(!shown); if (!shown) onOpen?.(); }} className="flex min-h-11 w-full items-center gap-4 text-left hover:bg-wash">
        <span className="w-20 shrink-0 text-ink-2">{label}</span>
        <span className="num min-w-0 flex-1 tracking-normal">{summary}</span>
        <span className="font-bold underline decoration-1 underline-offset-4">{shown ? 'Done' : 'Edit'}<span className="sr-only"> {label.toLowerCase()}</span></span>
      </button>
      {shown && <div className="rise space-y-2 pt-2 pb-5">{children}</div>}
    </div>
  );
}

function AddLocation({ title, onClose, onBack, onSaved }: { title: string; onClose: () => void; onBack?: () => void; onSaved: (id: string) => void }) {
  const form = useLocationForm({ onSaved });
  return (
    <Sheet title={title} dirty={form.touched} onClose={onBack ?? onClose}>
      <SheetBody>{form.fields}</SheetBody>
      <SheetFooter><Button wide onClick={form.save}>Save location</Button></SheetFooter>
    </Sheet>
  );
}
