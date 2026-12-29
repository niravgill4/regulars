'use client';
import { ArrowRightLeft, CalendarMinus, CalendarPlus, ChevronLeft, Clock, CloudRain, Plus, Tag, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import type { Scenario, ScenarioPreview, ScheduleSlot, Weekday } from '@regulars/contracts';
import { stroke } from '@regulars/design';
import {
  hoursText, isGoing, localTimes, missingText, NEEDS_SLOT, oftenText, ONCE, rainOptions, slotKey, sortSlots, WEEKDAY_NAMES,
  type ChangeType, type Draft, type DraftErrors,
} from '@/lib/scenarios';
import { recentLocations } from '@/lib/summary';
import { usesFahrenheit } from '@/lib/words';
import { useSheets } from './sheets';
import { useRegulars } from './store-provider';
import { Button, buttonClass, Chips, Field, FieldError, Notice, Skeleton } from './ui';
import { useBuilder, useBuilderStart } from './use-builder';

const KINDS: { type: ChangeType; title: string; about: string; icon: LucideIcon; another?: string }[] = [
  { type: 'move_stop', title: 'Move a stop', about: 'Same day, different place', icon: ArrowRightLeft, another: 'Move another stop' },
  { type: 'add_stop', title: 'Add a stop', about: 'One more stop every week', icon: CalendarPlus, another: 'Add another stop' },
  { type: 'drop_stop', title: 'Drop a stop', about: 'Stop going to a place on one day', icon: CalendarMinus, another: 'Drop another stop' },
  { type: 'change_hours', title: 'Change hours', about: 'Open earlier, later, shorter or longer', icon: Clock, another: 'Change hours at another stop' },
  { type: 'change_prices', title: 'Change prices', about: 'The whole menu, up or down', icon: Tag },
  { type: 'skip_weather_days', title: 'Skip rainy days', about: 'Stay home when it rains too much', icon: CloudRain },
];
const MAX_CHANGES = 10;
const DAYS = (Object.entries(WEEKDAY_NAMES) as [Weekday, string][]).map(([value, label]) => ({ value, label: label.slice(0, 3) }));
const TITLES = ['What do you want to test?', 'Fill in the details', 'Check it and run'] as const;

export function ScenarioBuilder() {
  const { start, problem, load, loaded } = useBuilderStart();
  if (problem === 'gone') return <Stuck title="This scenario is gone.">It was deleted, maybe on another device.</Stuck>;
  if (problem || loaded === 'none') return <Stuck title="Couldn’t load your schedule." retry={() => void load()}>Building a scenario needs a connection. Check your signal.</Stuck>;
  if (!start) return <BuilderSkeleton />;
  if (start.scenario && isGoing(start.scenario)) return <Stuck title="This scenario is running.">You can change it once it’s done.</Stuck>;
  const { schedule, scenario } = start;
  if (!scenario && (schedule.missing.stops || schedule.missing.weeks)) return <Stuck title="Still learning your regulars.">{missingText(schedule.missing)}</Stuck>;
  return <Steps key={scenario?.id ?? 'new'} slots={sortSlots(schedule.slots)} scenario={scenario} />;
}

function Steps({ slots, scenario }: { slots: ScheduleSlot[]; scenario: Scenario | null }) {
  const { step, go, drafts, errors, problem, busy, review, name, setName, patch, toggle, add, removeDraft, check, finish } = useBuilder(slots, scenario);
  const heading = useRef<HTMLHeadingElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [step]);
  const next = async () => {
    if (!(await check())) requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid=true], fieldset[aria-describedby] input, [data-problem]')?.focus());
  };

  const back = step === 1
    ? <Link href={scenario ? `/scenarios/view?id=${scenario.id}` : '/scenarios'} className={backClass}><ChevronLeft aria-hidden strokeWidth={stroke} />{scenario ? 'Back to the scenario' : 'Scenarios'}</Link>
    : <button type="button" onClick={() => window.history.back()} className={backClass}><ChevronLeft aria-hidden strokeWidth={stroke} />Back</button>;
  return (
    <div className="max-w-xl">
      {back}
      <ol className="mt-2 mb-5 flex gap-2" aria-label={`Step ${step} of 3`}>
        {TITLES.map((title, i) => <li key={title} aria-current={i + 1 === step ? 'step' : undefined} className={`size-2.5 rounded-pill ${i + 1 === step ? 'bg-ink' : 'border border-ink-2'}`}><span className="sr-only">{title}</span></li>)}
      </ol>
      <h1 ref={heading} tabIndex={-1} className="text-title leading-tight outline-none">{TITLES[step - 1]}</h1>
      <form ref={form} noValidate onSubmit={(e) => { e.preventDefault(); if (step === 1) go(2); else if (step === 2) void next(); else void finish('run'); }}>
        {step === 1 && <PickStep drafts={drafts} noStops={!slots.length} onToggle={toggle} />}
        {step === 2 && (
          <DetailsStep drafts={drafts} slots={slots} errors={errors} busy={busy !== null} problem={problem} patch={patch}
            onAdd={add} onRemove={removeDraft} />
        )}
        {step === 3 && review && (
          <ReviewStep preview={review.preview} name={name} onName={setName} busy={busy} problem={problem} onKeep={() => void finish('keep')} />
        )}
      </form>
    </div>
  );
}

const backClass = '-ml-2 inline-flex min-h-11 items-center gap-1 rounded-input pr-3 pl-1 font-bold active:bg-wash';

function PickStep({ drafts, noStops, onToggle }: { drafts: Draft[]; noStops: boolean; onToggle: (type: ChangeType, on: boolean) => void }) {
  return (
    <>
      <fieldset className="mt-2">
        <legend className="text-ink-2">Pick one, or a few to test together.</legend>
        <div className="mt-5 divide-y divide-line border-y border-line">
          {KINDS.map(({ type, title, about, icon: Icon }) => {
            const off = noStops && NEEDS_SLOT.includes(type);
            return (
              <label key={type} className={`flex min-h-18 items-center gap-4 py-3 ${off ? 'text-ink-2' : 'cursor-pointer active:bg-wash'}`}>
                <Icon aria-hidden strokeWidth={stroke} className="shrink-0" />
                <span className="min-w-0 flex-1"><span className="block font-bold">{title}</span><span className="block text-small text-ink-2">{off ? 'Needs a stop you make most weeks' : about}</span></span>
                <input type="checkbox" className="size-6 shrink-0 accent-ink" disabled={off} checked={drafts.some((d) => d.type === type)} onChange={(e) => onToggle(type, e.target.checked)} />
              </label>
            );
          })}
        </div>
      </fieldset>
      <Button type="submit" wide className="mt-6" disabled={!drafts.length}>Next</Button>
    </>
  );
}

function DetailsStep({ drafts, slots, errors, busy, problem, patch, onAdd, onRemove }: {
  drafts: Draft[]; slots: ScheduleSlot[]; errors: Record<string, DraftErrors>; busy: boolean; problem: string | null;
  patch: (key: string, part: Partial<Draft>) => void; onAdd: (type: ChangeType) => void; onRemove: (key: string) => void;
}) {
  return (
    <div className="mt-6 space-y-10">
      {KINDS.filter((k) => drafts.some((d) => d.type === k.type)).map(({ type, title, another }) => {
        const mine = drafts.filter((d) => d.type === type);
        return (
          <section key={type} aria-label={title} className="space-y-6">
            {mine.map((d, i) => (
              <fieldset key={d.key} className={i ? 'border-t border-line pt-6' : ''}>
                <legend className="float-left text-lead font-bold">{title}{mine.length > 1 && ` ${i + 1}`}</legend>
                {mine.length > 1 && <button type="button" onClick={() => onRemove(d.key)} className="float-right min-h-11 px-1 font-bold underline decoration-1 underline-offset-4 active:bg-wash">Remove<span className="sr-only"> {title.toLowerCase()} {i + 1}</span></button>}
                <div className="clear-both space-y-6 pt-4"><Fields draft={d} slots={slots} errors={errors[d.key] ?? {}} patch={(part) => patch(d.key, part)} /></div>
                {errors[d.key]?.whole && <div tabIndex={-1} data-problem className="mt-2 outline-none"><FieldError>{errors[d.key]!.whole}</FieldError></div>}
              </fieldset>
            ))}
            {another && !ONCE.includes(type) && drafts.length < MAX_CHANGES && <Button kind="text" onClick={() => onAdd(type)}><Plus aria-hidden size={20} strokeWidth={stroke} />{another}</Button>}
          </section>
        );
      })}
      <div className="space-y-3">
        {problem && <FieldError>{problem}</FieldError>}
        <Button type="submit" wide disabled={busy}>{busy ? 'Checking…' : 'Next'}</Button>
      </div>
    </div>
  );
}

function Fields({ draft: d, slots, errors, patch }: { draft: Draft; slots: ScheduleSlot[]; errors: DraftErrors; patch: (part: Partial<Draft>) => void }) {
  const { locations, stops, trucks, vendor } = useRegulars();
  const sheets = useSheets();
  const place = (id: string) => locations.find((l) => l.id === id)?.name ?? 'Unknown location';
  const slot = slots.find((s) => slotKey(s) === d.slot);

  const slotField = (label: string, hint?: string) => (
    <Field label={label} error={errors.slot} hint={hint}>
      {(p) => (
        <select {...p} className="field text-ellipsis" value={d.slot} onChange={(e) => {
          const next = slots.find((s) => slotKey(s) === e.target.value);
          patch({ slot: e.target.value, ...(d.type === 'change_hours' ? { start: next?.start_time ?? '', end: next?.end_time ?? '' } : {}), ...(d.type === 'move_stop' && next?.location_id === d.location ? { location: '' } : {}) });
        }}>
          <option value="" disabled>Pick a stop</option>
          {slots.map((s) => <option key={slotKey(s)} value={slotKey(s)}>{WEEKDAY_NAMES[s.weekday]}, {place(s.location_id)}{trucks.length > 1 && ` (${trucks.find((t) => t.id === s.truck_id)?.name})`}{oftenText(s.share) && `, ${oftenText(s.share)}`}</option>)}
        </select>
      )}
    </Field>
  );
  const locationField = (label: string, hint: string) => {
    const options = recentLocations(locations, stops).filter((l) => d.type !== 'move_stop' || l.id !== slot?.location_id);
    return (
      <div>
        <Field label={label} error={errors.location} hint={hint}>
          {(p) => (
            <select {...p} className="field text-ellipsis" value={d.location} onChange={(e) => {
              const next = locations.find((l) => l.id === e.target.value);
              patch({ location: e.target.value, ...(d.type === 'add_stop' && !d.start && !d.end ? { start: next?.typical_start ?? '', end: next?.typical_end ?? '' } : {}) });
            }}>
              <option value="" disabled>Pick a location</option>
              {options.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          )}
        </Field>
        <Button kind="text" className="mt-1" onClick={() => sheets.location()}><Plus aria-hidden size={20} strokeWidth={stroke} />Add a new location</Button>
      </div>
    );
  };
  const isNew = d.location && !stops.some((s) => s.location_id === d.location && !s.cancelled);
  const newHint = 'You haven’t logged a stop there yet, so the range will be wide.';
  const hours = (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(9.25rem,1fr))] gap-3">
      <Field label="Start" error={errors.start}>{(p) => <input {...p} type="time" className="field" value={d.start} onChange={(e) => patch({ start: e.target.value })} />}</Field>
      <Field label="End" error={errors.end}>{(p) => <input {...p} type="time" className="field" value={d.end} onChange={(e) => patch({ end: e.target.value })} />}</Field>
    </div>
  );

  switch (d.type) {
    case 'move_stop': return <>{slotField('Which stop?')}{locationField('Move it to', isNew ? newHint : 'The model assumes most regulars follow you to the new place, and some don’t.')}</>;
    case 'add_stop': return (
      <>
        {locationField('Where?', isNew ? newHint : 'New customers are guessed from how your other stops do.')}
        <Chips legend="Which day?" options={DAYS} value={d.weekday} onChange={(weekday) => patch({ weekday })} error={errors.weekday} />
        {trucks.length > 1 && <Chips legend="Which truck?" options={trucks.filter((t) => t.active).map((t) => ({ value: t.id, label: t.name }))} value={d.truck || null} onChange={(truck) => patch({ truck })} />}
        {hours}
      </>
    );
    case 'drop_stop': return slotField('Which stop?', 'Some of those customers may come to your other stops instead.');
    case 'change_hours': return <>{slotField('Which stop?', slot ? `Now ${hoursText(slot.start_time, slot.end_time) ?? 'without set hours'}.` : undefined)}{hours}</>;
    case 'change_prices': return (
      <>
        <Chips legend="Which way?" options={[{ value: 'up', label: 'Prices go up' }, { value: 'down', label: 'Prices go down' }]} value={d.direction} onChange={(direction) => patch({ direction, percent: d.percent })} />
        <Field label="By how much?" error={errors.percent} hint="Across the whole menu. The model doesn’t know your items.">
          {(p) => <div className="relative"><input {...p} className="field num pr-10" inputMode="decimal" autoComplete="off" value={d.percent} onChange={(e) => patch({ percent: e.target.value })} /><span aria-hidden className="pointer-events-none absolute inset-y-0 right-4 grid place-items-center text-ink-2">%</span></div>}
        </Field>
      </>
    );
    case 'skip_weather_days': return (
      <div>
        <Chips legend="Stay home on" options={rainOptions(usesFahrenheit(vendor!.timezone), d.rain)} value={d.rain || null} onChange={(rain) => patch({ rain })} error={errors.rain} />
        <p className="mt-2 text-small text-ink-2">Rain over the whole day, at every stop.</p>
      </div>
    );
  }
}

function ReviewStep({ preview, name, onName, busy, problem, onKeep }: { preview: ScenarioPreview; name: string; onName: (name: string) => void; busy: 'check' | 'run' | 'keep' | null; problem: string | null; onKeep: () => void }) {
  const { locations } = useRegulars();
  const { missing, confidence } = preview;
  const learning = missing.stops > 0 || missing.weeks > 0;
  const slots = sortSlots(preview.slots);
  const days = (Object.keys(WEEKDAY_NAMES) as Weekday[]).filter((day) => slots.some((s) => s.weekday === day));
  return (
    <div className="mt-5 space-y-8">
      <ul className="space-y-2 text-lead">{preview.summary.map((line, i) => <li key={i}>{localTimes(line)}</li>)}</ul>
      <section aria-labelledby="new-week">
        <h2 id="new-week" className="text-body">Your week would be</h2>
        {days.length ? (
          <dl className="mt-2 divide-y divide-line border-y border-line">
            {days.map((day) => (
              <div key={day} className="flex gap-4 py-3">
                <dt className="w-12 shrink-0 text-ink-2"><abbr title={WEEKDAY_NAMES[day]} className="no-underline">{day}</abbr></dt>
                <dd className="min-w-0 space-y-2">{slots.filter((s) => s.weekday === day).map((s, i) => <p key={i} className="wrap-break-word">{locations.find((l) => l.id === s.location_id)?.name}<span className="block text-small text-ink-2">{[hoursText(s.start_time, s.end_time), oftenText(s.share)].filter(Boolean).join(', ')}</span></p>)}</dd>
              </div>
            ))}
          </dl>
        ) : <p className="mt-2 text-ink-2">No stops at all.</p>}
      </section>
      {confidence.level === 'low' && <Notice title="The ranges will be wide.">{confidence.reasons.map((r) => <p key={r}>{r}</p>)}</Notice>}
      <Field label="Name" hint="So you can find it later.">{(p) => <input {...p} className="field" value={name} maxLength={120} autoComplete="off" onChange={(e) => onName(e.target.value)} />}</Field>
      <div className="space-y-3">
        {learning
          ? <p className="font-bold">{missingText(missing)}</p>
          : <p className="text-ink-2">Runs in about a minute. You can leave this page. Regulars will tell you when it’s ready.</p>}
        {problem && <FieldError>{problem}</FieldError>}
        {!learning && <Button type="submit" wide disabled={busy !== null}>{busy === 'run' ? 'Starting…' : 'Run simulation'}</Button>}
        <Button kind={learning ? 'quiet' : 'text'} className="w-full" disabled={busy !== null} onClick={onKeep}>{busy === 'keep' ? 'Saving…' : 'Save without running'}</Button>
      </div>
    </div>
  );
}

const Stuck = ({ title, retry, children }: { title: string; retry?: () => void; children: React.ReactNode }) => (
  <div className="max-w-xl space-y-6"><h1 className="text-title">New scenario</h1>
    <Notice title={title} actions={<>{retry && <Button kind="quiet" onClick={retry}>Try again</Button>}<Link href="/scenarios" className={buttonClass(retry ? 'text' : 'quiet')}>Back to Scenarios</Link></>}>{children}</Notice></div>
);

export const BuilderSkeleton = () => (
  <div role="status" aria-label="Loading your schedule" className="max-w-xl">
    <h1 className="sr-only">New scenario</h1>
    <Skeleton className="mt-3 h-5 w-24" /><Skeleton className="mt-6 h-2.5 w-12" /><Skeleton className="mt-5 h-8 w-64" />
    <div className="mt-10 divide-y divide-line border-y border-line">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="flex h-18 items-center gap-4"><Skeleton className="size-6" /><div className="flex-1"><Skeleton className="h-5 w-32" /><Skeleton className="mt-2 h-4 w-48" /></div><Skeleton className="size-6" /></div>)}</div>
  </div>
);
