'use client';
import { Check, ChevronRight, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { stroke } from '@regulars/design';
import { useLocationForm } from '@/components/location-form';
import { LogSheet } from '@/components/log-sheet';
import { useOnline, useRegulars, useStore } from '@/components/store-provider';
import { Button, Field, Notice, Skeleton } from '@/components/ui';
import { formatTime } from '@/lib/dates';
import { LOCATION_TYPES } from '@/lib/words';

const TITLES = ['Your truck', 'Your locations', 'Your history'] as const;

export default function Setup() {
  const { ready, vendor, locations } = useRegulars();
  const [step, setStep] = useState<number | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // Pick up where the owner left off.
  useEffect(() => { if (ready === true && step === null) setStep(!vendor ? 0 : !locations.length ? 1 : 2); }, [ready, step, vendor, locations.length]);
  const go = (next: number) => { setStep(next); window.scrollTo(0, 0); requestAnimationFrame(() => heading.current?.focus()); };

  if (ready === 'failed') return <Frame><Notice title="This browser won’t let Regulars save anything.">Private browsing often turns storage off. Open Regulars in a normal window.</Notice></Frame>;
  if (step === null) return <Frame><div role="status" aria-label="Loading setup"><h1 className="text-title">Setup</h1><Skeleton className="mt-8 h-20 w-full" /><Skeleton className="mt-6 h-20 w-full" /></div></Frame>;
  return (
    <Frame>
      <ol className="mb-5 flex gap-2" aria-label={`Step ${step + 1} of 3`}>
        {TITLES.map((title, i) => <li key={title} aria-current={i === step ? 'step' : undefined} className={`size-2.5 rounded-pill ${i === step ? 'bg-ink' : 'border border-ink-2'}`}><span className="sr-only">{title}</span></li>)}
      </ol>
      <h1 ref={heading} tabIndex={-1} className="text-title outline-none">{TITLES[step]}</h1>
      {step === 0 && <TruckStep onDone={() => go(1)} />}
      {step === 1 && <LocationStep onDone={() => go(2)} />}
      {step === 2 && <HistoryStep />}
    </Frame>
  );
}

const Frame = ({ children }: { children: React.ReactNode }) => <main className="mx-auto max-w-xl px-5 pt-[calc(2rem+env(safe-area-inset-top))] pb-16">{children}</main>;

const CURRENCY_BY_ZONE: [RegExp, string][] = [
  [/^America\/(Toronto|Vancouver|Edmonton|Winnipeg|Halifax|Regina|St_Johns)/, 'CAD'], [/^America\/(Mexico_City|Tijuana|Monterrey|Cancun)/, 'MXN'],
  [/^Europe\/London/, 'GBP'], [/^Australia\//, 'AUD'], [/^Pacific\/Auckland/, 'NZD'], [/^Asia\/(Kolkata|Calcutta)/, 'INR'], [/^Asia\/Tokyo/, 'JPY'], [/^Europe\/Zurich/, 'CHF'],
  [/^Europe\/(Berlin|Paris|Madrid|Rome|Amsterdam|Brussels|Vienna|Dublin|Lisbon|Helsinki|Athens|Luxembourg|Bratislava|Ljubljana|Tallinn|Riga|Vilnius|Zagreb|Malta)/, 'EUR'],
];

function TruckStep({ onDone }: { onDone: () => void }) {
  const store = useStore();
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [names, setNames] = useState(['']);
  const [timezone, setTimezone] = useState(here);
  const [currency, setCurrency] = useState(() => CURRENCY_BY_ZONE.find(([zone]) => zone.test(here))?.[1] ?? 'USD');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const zones = [...new Set([here, ...Intl.supportedValuesOf('timeZone')])].sort();
  const money = new Intl.DisplayNames(undefined, { type: 'currency' });

  async function save(skipping: boolean) {
    const given = names.map((n) => n.trim()).filter(Boolean);
    if (!skipping && !given.length) return setError('Enter a name. Whatever is painted on the side works.');
    const trucks = given.length ? given : ['My truck'];
    setBusy(true);
    await store!.createVendor({ id: crypto.randomUUID(), name: trucks[0]!, timezone, currency }, trucks.map((name) => ({ id: crypto.randomUUID(), name })));
    onDone();
  }
  return (
    <form noValidate className="mt-6 space-y-6" onSubmit={(e) => { e.preventDefault(); void save(false); }}>
      <div className="space-y-4">
        {names.map((name, i) => (
          <Field key={i} label={i ? `Truck ${i + 1}` : 'Truck name'} error={i ? undefined : error}>
            {(p) => <input {...p} className="field" value={name} maxLength={120} autoComplete="off" onChange={(e) => setNames(names.map((n, j) => (j === i ? e.target.value : n)))} />}
          </Field>
        ))}
        {names.length < 3 && names[0]!.trim() && <Button kind="text" onClick={() => setNames([...names, ''])}><Plus aria-hidden size={20} strokeWidth={stroke} />Add another truck</Button>}
      </div>
      <Field label="Timezone" hint="We set this from your device.">
        {(p) => <select {...p} className="field" value={timezone} onChange={(e) => setTimezone(e.target.value)}>{zones.map((z) => <option key={z} value={z}>{z.replaceAll('_', ' ')}</option>)}</select>}
      </Field>
      <Field label="Currency">
        {(p) => <select {...p} className="field" value={currency} onChange={(e) => setCurrency(e.target.value)}>{Intl.supportedValuesOf('currency').map((c) => <option key={c} value={c}>{c}, {money.of(c)}</option>)}</select>}
      </Field>
      <div className="space-y-2">
        <Button type="submit" wide disabled={busy}>Next</Button>
        <Button kind="text" className="w-full" disabled={busy} onClick={() => void save(true)}>Skip for now</Button>
      </div>
    </form>
  );
}

function LocationStep({ onDone }: { onDone: () => void }) {
  const { locations } = useRegulars();
  const [adding, setAdding] = useState(locations.length === 0);
  return (
    <div className="mt-6 space-y-6">
      {locations.length > 0 && (
        <ul className="divide-y divide-line border-y border-line">
          {locations.map((l) => (
            <li key={l.id} className="flex items-center gap-3 py-3"><Check aria-hidden strokeWidth={stroke} className="shrink-0" />
              <span className="min-w-0"><span className="block font-bold wrap-break-word">{l.name}</span><span className="block text-small text-ink-2">{LOCATION_TYPES[l.type]}{l.typical_start && l.typical_end && `, ${formatTime(l.typical_start)} to ${formatTime(l.typical_end)}`}</span></span></li>
          ))}
        </ul>
      )}
      {adding ? <LocationFields onSaved={() => { setAdding(false); window.scrollTo(0, 0); }} /> : <Button kind="quiet" wide onClick={() => setAdding(true)}><Plus aria-hidden size={20} strokeWidth={stroke} />Add another location</Button>}
      {locations.length > 0 && !adding ? <Button wide onClick={onDone}>Next</Button> : <Button kind="text" className="w-full" onClick={onDone}>Skip for now</Button>}
    </div>
  );
}

function LocationFields({ onSaved }: { onSaved: () => void }) {
  const form = useLocationForm({ onSaved });
  return <div className="space-y-7">{form.fields}<Button wide onClick={form.save}>Save location</Button></div>;
}

function HistoryStep() {
  const router = useRouter();
  const { stops } = useRegulars();
  const [logging, setLogging] = useState<{ stopId?: string } | null>(null);
  const online = useOnline();
  const option = 'flex min-h-20 w-full items-center justify-between gap-4 py-4 text-left';
  return (
    <div className="mt-3">
      <p>Forecasts start once you have 20 stops over 8 weeks. Past stops count.</p>
      <div className="mt-6 divide-y divide-line border-y border-line">
        <button type="button" className={`${option} active:bg-wash`} onClick={() => setLogging({})}>
          <span><span className="block font-bold">{stops.length ? 'Log another past stop' : 'Log past stops'}</span><span className="block text-ink-2">{stops.length ? `${stops.length} logged so far${online ? '' : ', saved on this phone'}` : 'A few seconds each, from memory or a notebook'}</span></span>
          <ChevronRight aria-hidden strokeWidth={stroke} />
        </button>
        <button type="button" className={`${option} active:bg-wash`} onClick={() => router.push('/import?from=setup')}>
          <span><span className="block font-bold">Import a sales export</span><span className="block text-ink-2">From Square, Toast, Clover, SumUp or any CSV file</span></span>
          <ChevronRight aria-hidden strokeWidth={stroke} />
        </button>
        <button type="button" className={`${option} active:bg-wash`} onClick={() => router.replace('/')}>
          <span><span className="block font-bold">{stops.length ? 'Finish setup' : 'Start fresh'}</span><span className="block text-ink-2">{stops.length ? 'Go to your home screen' : 'Log from today on'}</span></span>
          <ChevronRight aria-hidden strokeWidth={stroke} />
        </button>
      </div>
      <Button kind="text" className="mt-4 w-full" onClick={() => router.replace('/')}>Skip for now</Button>
      {logging && <LogSheet key={logging.stopId ?? 'new'} stopId={logging.stopId} onClose={() => setLogging(null)} onOpenStop={(stopId) => setLogging({ stopId })} />}
    </div>
  );
}
