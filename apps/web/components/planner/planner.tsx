'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { changed, readPercent, type Card, type Plan } from '@/lib/planner';
import { rainOptions } from '@/lib/scenarios';
import { METRICS, onMap, served, WEEKDAY_ORDER } from '@/lib/stats';
import { modelStatus } from '@/lib/summary';
import { usesFahrenheit } from '@/lib/words';
import { CityMap } from '../map/city-map';
import { ModelStatusBlock } from '../model-status';
import { Page } from '../page';
import { useRegulars } from '../store-provider';
import { Button, FieldError, Notice, Segments, Skeleton } from '../ui';
import { Board } from './board';
import { Side } from './side';
import { StopSheet } from './stop-sheet';
import { usePlanner } from './use-planner';

const PADDING = { top: 10, right: 20, bottom: 30, left: 20 };

/** Try a different week on the board, then see what it could do. Always starts from today's schedule. */
export function PlannerPage() {
  const planner = usePlanner();
  const { vendor, stops } = useRegulars();
  const router = useRouter();
  const wanted = useSearchParams().get('try');
  const [stop, setStop] = useState<{ card?: Card; place?: string } | null>(null);
  const { plan, schedule, edit, busy } = planner;
  // "Try another day here" on the map leads to a new stop with the place filled in.
  const ready = plan !== null;
  useEffect(() => { if (ready && wanted) { setStop({ place: wanted }); router.replace('/planner'); } }, [ready, wanted, router]);

  if (planner.loaded === 'none') return <Page title="Planner" />;
  const learning = planner.loaded === 'ready' && modelStatus(stops).state === 'learning';
  if (learning || (schedule && !schedule.slots.length)) {
    return (
      <Page title="Planner">
        <div className="max-w-xl space-y-8 pt-3">
          <p>This is where you’ll move stops around, change hours or prices, and see what it could do to your sales before you try it. It needs a record of your own stops first.</p>
          {learning ? <ModelStatusBlock /> : <Notice title="There is no weekly pattern to plan from yet.">Your recent stops don’t repeat on the same days. Keep logging and it will show here.</Notice>}
        </div>
      </Page>
    );
  }
  if (planner.unreachable && !schedule) return <Page title="Planner"><div className="max-w-xl pt-3"><Notice title="Couldn’t load your schedule." actions={<Button kind="quiet" onClick={() => void planner.load()}>Try again</Button>}>Forecasts are made on the server, so this needs a connection.</Notice></div></Page>;
  if (!plan || !vendor) return <PlannerSkeleton />;

  const nothing = planner.changes.length === 0;
  const settled = !planner.edited && planner.scenario !== undefined;
  const going = settled && (planner.scenario!.status === 'queued' || planner.scenario!.status === 'running');
  return (
    <div className="flex flex-col md:fixed md:inset-0 md:left-19 md:grid md:grid-cols-[minmax(0,1fr)_minmax(400px,38%)] md:grid-rows-[auto_minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_540px]">
      <div className="border-b border-line px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-4 md:col-span-2 md:max-h-[55dvh] md:overflow-y-auto md:px-6">
        <div className="mb-3.5 flex flex-wrap items-center gap-x-6 gap-y-2.5">
          <h1 className="mr-auto text-title leading-tight">Plan your week</h1>
          <Prices plan={plan} edit={edit} />
          <Rain plan={plan} edit={edit} inches={usesFahrenheit(vendor.timezone)} />
          <div className="flex flex-wrap gap-2 max-md:w-full max-md:[&>*]:flex-1">
            <Button kind="quiet" disabled={nothing && !planner.id} onClick={planner.reset}>Reset</Button>
            <Button kind="quiet" disabled={nothing || settled || busy !== null} onClick={() => void planner.finish('save')}>{busy === 'save' ? 'Saving…' : 'Save plan'}</Button>
            <Button disabled={nothing || going || busy !== null || (settled && planner.scenario!.status === 'done')} onClick={() => void planner.finish('run')}>{busy === 'run' ? 'Starting…' : 'Run forecast'}</Button>
          </div>
        </div>
        <Board plan={plan} errors={planner.errors} edit={edit} openStop={setStop} />
      </div>
      <PlanMap plan={plan} />
      <div className="px-4 py-6 md:col-start-2 md:overflow-y-auto md:border-l md:border-line md:px-7 md:py-5.5" tabIndex={-1}><Side planner={planner} /></div>
      {stop && <StopSheet plan={plan} card={stop.card} place={stop.place} onSave={edit} onClose={() => setStop(null)} />}
    </div>
  );
}

/** Where the plan goes. A column is as tall as what its stops sold on average so far, not a forecast. */
function PlanMap({ plan }: { plan: Plan }) {
  const { vendor, locations, stops } = useRegulars();
  const places = useMemo(() => locations.filter((l) => l.active || plan.cards.some((c) => c.location === l.id)).filter(onMap).map(({ id, name, lat, lng }) => ({ id, name, lat: lat!, lng: lng! })), [locations, plan.cards]);
  const { columns, route } = useMemo(() => {
    const cards = plan.cards.filter((c) => !c.off).sort((a, b) => WEEKDAY_ORDER.indexOf(a.weekday) - WEEKDAY_ORDER.indexOf(b.weekday)), ran = served(stops);
    const sold = Object.fromEntries(places.map((p) => [p.id, cards.filter((c) => c.location === p.id).length * (METRICS.average.of(ran.filter((s) => s.location_id === p.id)) ?? 0)]));
    const top = Math.max(1, ...Object.values(sold));
    return {
      columns: Object.fromEntries(places.map((p) => { const here = cards.filter((c) => c.location === p.id); return [p.id, { height: here.length ? Math.max(0.08, sold[p.id]! / top) : 0, label: [...new Set(here.map((c) => c.weekday))].join(', ') || (cards.some((c) => !changed(c) && c.was.some((s) => s.location_id === p.id)) ? 'Some weeks' : 'Not this week'), strong: here.some((c) => changed(c)) }]; })),
      route: cards.map((c) => c.location).filter((id, i, all) => id !== all[i - 1]),
    };
  }, [plan.cards, places, stops]);
  return (
    <div className="relative h-[46dvh] border-b border-line md:h-auto md:border-0">
      <CityMap places={places} columns={columns} route={route} truckAt={route[0] ?? null} padding={PADDING} timezone={vendor!.timezone} draggable />
      <p className="absolute top-4 left-4 hidden rounded-[10px] bg-paper px-3.5 py-2 text-small shadow-float md:block">{places.length ? 'Drag a location onto a day to try it' : 'Add addresses to your locations to see them here'}</p>
    </div>
  );
}

const PRICES = ['-5', '0', '5', '10'];
function Prices({ plan, edit }: { plan: Plan; edit: (plan: Plan) => void }) {
  const [other, setOther] = useState(false), [text, setText] = useState('');
  const custom = other || !PRICES.includes(String(plan.percent)), bad = other && text.trim() !== '' && readPercent(text) === null;
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (other) input.current?.focus(); }, [other]);
  return (
    <div className="flex flex-wrap items-center gap-x-2">
      <span className="font-medium">Prices</span>
      <Segments label="Prices" value={custom ? 'other' : String(plan.percent)} onChange={(v) => { if (v === 'other') { setText(plan.percent ? String(plan.percent) : ''); return setOther(true); } setOther(false); edit({ ...plan, percent: Number(v) }); }}
        options={[{ value: '-5', label: '−5%' }, { value: '0', label: 'Same' }, { value: '5', label: '+5%' }, { value: '10', label: '+10%' }, { value: 'other', label: 'Other' }]} />
      {custom && (
        <label className="flex items-center gap-1.5"><span className="sr-only">Price change in percent</span>
          <input ref={input} className="field w-18! px-2.5!" inputMode="text" aria-invalid={bad || undefined} value={other ? text : String(plan.percent).replace('-', '−')} onChange={(e) => { setOther(true); setText(e.target.value); const n = readPercent(e.target.value); edit({ ...plan, percent: n ?? 0 }); }} />%</label>
      )}
      {bad && <FieldError>From −50 to 100 can be tested.</FieldError>}
    </div>
  );
}

function Rain({ plan, edit, inches }: { plan: Plan; edit: (plan: Plan) => void; inches: boolean }) {
  const home = plan.rain !== null;
  return (
    <div className="flex flex-wrap items-center gap-x-2">
      <span className="font-medium">Rainy days</span>
      <Segments label="Rainy days" value={home ? 'home' : 'out'} onChange={(v) => edit({ ...plan, rain: v === 'home' ? 5 : null })} options={[{ value: 'out', label: 'Go out' }, { value: 'home', label: 'Stay home' }]} />
      {home && <select aria-label="How much rain keeps you home" className="field w-auto!" value={String(plan.rain)} onChange={(e) => edit({ ...plan, rain: Number(e.target.value) })}>{rainOptions(inches, String(plan.rain)).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>}
    </div>
  );
}

export const PlannerSkeleton = () => (
  <div role="status" aria-label="Loading your schedule">
    <div className="border-b border-line px-4 py-4 md:px-6"><h1 className="text-title leading-tight">Plan your week</h1><div className="mt-4 grid gap-3 md:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28 rounded-card!" />)}</div></div>
    <div className="p-6 md:ml-auto md:w-[540px]"><Skeleton className="h-4 w-36" /><Skeleton className="mt-3 h-10 w-72" /><Skeleton className="mt-6 h-36 w-full" /></div>
  </div>
);
