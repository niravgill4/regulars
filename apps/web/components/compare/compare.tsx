'use client';
import { ArrowLeft, X } from 'lucide-react';
import Link from 'next/link';
import type { Result, Scenario } from '@regulars/contracts';
import { stroke } from '@regulars/design';
import { MOST, standing } from '@/lib/compare';
import { accuracyText, isGoing } from '@/lib/scenarios';
import { modelStatus } from '@/lib/summary';
import { useWide } from '@/lib/use-wide';
import { ModelStatusBlock } from '../model-status';
import { Page } from '../page';
import { useScenarios } from '../scenario-provider';
import { useRegulars } from '../store-provider';
import { Button, buttonClass, Notice, Skeleton } from '../ui';
import { useRows, type Group } from './rows';
import { useCompare, type Column, type Comparison } from './use-compare';

/** Up to three plans beside today's week: the same question in the same row, so the eye can run across. */
export function ComparePage() {
  const c = useCompare();
  const { stops } = useRegulars();
  const wide = useWide();
  const groups = useRows(c);
  const back = <Link href="/planner" className={`${buttonClass('quiet')} max-md:flex-1`}><ArrowLeft aria-hidden size={18} strokeWidth={stroke} />Planner</Link>;
  const frame = (children?: React.ReactNode, controls: React.ReactNode = back) => <Page title="Compare plans" controls={controls}>{children}</Page>;

  if (c.loaded === 'none') return frame();
  if (c.loaded === 'loading' || (!c.scenarios && !c.failed)) return <CompareSkeleton />;
  if (!c.scenarios) return frame(<div className="max-w-xl pt-3"><Notice title="Couldn’t load your saved plans." actions={<Button kind="quiet" onClick={() => void c.load()}>Try again</Button>}>They’re kept on the server, so this needs a connection.</Notice></div>);
  if (!c.scenarios.length) {
    return frame(
      <div className="max-w-xl space-y-8 pt-3">
        <p>Try two or three different weeks in the Planner and run each one. They’ll stand here side by side, next to the week you have now.</p>
        {modelStatus(stops).state === 'learning' && <ModelStatusBlock />}
      </div>,
      <Link href="/planner" className={buttonClass()}>Make a plan</Link>,
    );
  }

  const says = standing(c.columns.map(({ scenario, result }) => ({ name: scenario.name, sales: result && typeof result === 'object' ? result.delta.revenue_cents : null })));
  const stale = c.known.find((r) => r.stale_message)?.stale_message;
  const lost = c.week ? c.columns.filter((_, i) => c.week!.plans[i]!.lost > 0) : [];
  return frame(
    <>
      <div className="mt-3 max-w-3xl space-y-3 empty:hidden">
        {says && <p className="text-lead text-pretty">{says}</p>}
        {stale && <Notice title={stale} />}
        {c.gone > 0 && <Notice title={c.gone === 1 ? 'One of these plans was deleted, so it’s not here.' : `${c.gone} of these plans were deleted, so they’re not here.`} />}
        {c.uneven && (
          <Notice title="These plans were run at different times." actions={<Button kind="quiet" disabled={c.columns.some((x) => isGoing(x.scenario))} onClick={() => void c.run(c.columns.map((x) => x.scenario))}>Run them all again</Button>}>
            The model has learned from new stops in between, so part of the difference may not come from the plans.
          </Notice>
        )}
        {lost.map(({ scenario: s }) => <Notice key={s.id} title={`Your schedule has changed since you saved “${s.name}”.`}>Some of its changes are for stops that are no longer on it. They’re left out of the days below, but its forecast still counts them.</Notice>)}
        {c.noSchedule && <Notice title="Couldn’t load your schedule." actions={<Button kind="quiet" onClick={() => void c.loadSchedule()}>Try again</Button>}>So the days that differ are missing below.</Notice>}
      </div>
      {c.columns.length === 0 ? <p className="mt-6 max-w-xl text-ink-2">Pick a plan above to put it next to the week you have now.</p>
        : wide ? <Wide c={c} groups={groups} /> : <Narrow c={c} groups={groups} />}
      {c.newest && <Trust result={c.newest} />}
    </>,
    <><AddPlan c={c} />{back}</>,
  );
}

function AddPlan({ c }: { c: Comparison }) {
  const full = c.columns.length >= MOST;
  if (!c.others.length) return null;
  return (
    <label className="max-md:w-full"><span className="sr-only">Add a plan</span>
      <select className="field font-bold md:w-60!" value="" disabled={full} onChange={(e) => c.add(e.target.value)}>
        <option value="">{full ? `${MOST} plans at most` : 'Add a plan'}</option>
        {c.others.map((s) => <option key={s.id} value={s.id}>{s.name}{s.status === 'done' ? '' : isGoing(s) ? ' (running)' : ' (not run yet)'}</option>)}
      </select>
    </label>
  );
}

const Name = ({ s }: { s: Scenario }) => <Link href={`/planner?id=${s.id}`} className="line-clamp-3 min-h-6 min-w-0 flex-1 wrap-break-word decoration-1 underline-offset-4 hover:underline">{s.name}</Link>;
const Drop = ({ s, c }: { s: Scenario; c: Comparison }) => <button type="button" aria-label={`Take “${s.name}” out`} title="Take out" onClick={() => c.drop(s.id)} className="-mt-3 -mr-2 grid size-11 shrink-0 place-items-center rounded-input text-ink-3 hover:bg-wash hover:text-ink md:-mt-1 md:size-8"><X aria-hidden size={17} strokeWidth={stroke} /></button>;

/** What stands in a plan's place until it has a forecast. Null once it does. */
function Pending({ column: { scenario: s, result }, c }: { column: Column; c: Comparison }) {
  const { problems } = useScenarios();
  if (result === 'loading') return <div role="status" aria-label={`Loading ${s.name}`}><Skeleton className="h-7 w-40 max-w-full" /><Skeleton className="mt-3 h-4 w-28" /></div>;
  if (result === 'failed') return <><p>Couldn’t load its forecast.</p><Button kind="quiet" className="mt-2.5" onClick={() => c.retry(s)}>Try again</Button></>;
  if (result) return null;
  if (isGoing(s)) return <><p role="status" className="font-bold">{s.run?.message ?? 'Waiting to start.'}</p><p className="mt-1 text-ink-3">This takes about a minute.</p></>;
  return (
    <>
      <p>{problems[s.id]?.message ?? (s.status === 'failed' ? 'Its forecast couldn’t finish.' : 'No forecast yet.')}</p>
      <Button kind="quiet" className="mt-2.5" onClick={() => void c.run([s])}>Run forecast</Button>
    </>
  );
}

function Wide({ c, groups }: { c: Comparison; groups: Group[] }) {
  const pending = c.columns.some((x) => !x.result || typeof x.result !== 'object');
  return (
    <table className="mt-5 w-full table-fixed border-separate border-spacing-0 text-left">
      <colgroup><col className="w-37 xl:w-48" /><col className="w-[21%]" />{c.columns.map((x) => <col key={x.scenario.id} />)}</colgroup>
      <thead>
        <tr className="align-top [&>*]:sticky [&>*]:top-0 [&>*]:z-10 [&>*]:border-b [&>*]:border-line-2 [&>*]:bg-paper [&>*]:pt-3 [&>*]:pb-3">
          <td><span className="sr-only">What is compared</span></td>
          <th scope="col" className="pr-5 text-lead leading-snug">Your week now</th>
          {c.columns.map(({ scenario: s }) => <th key={s.id} scope="col" className="pr-5 text-lead leading-snug"><span className="flex items-start gap-1"><Name s={s} /><Drop s={s} c={c} /></span></th>)}
        </tr>
      </thead>
      {pending && <tbody><tr className="align-top"><td /><td />{c.columns.map((x) => <td key={x.scenario.id} className="pt-5 pr-5"><Pending column={x} c={c} /></td>)}</tr></tbody>}
      {groups.map((g) => (
        <tbody key={g.key} className="align-top">
          {g.title && <tr><th scope="rowgroup" colSpan={2 + c.columns.length} className="pt-9 pb-2"><h2 className="text-lead">{g.title}</h2></th></tr>}
          {g.rows.map((r) => (
            <tr key={r.key} className={r.flush ? '' : '[&>*]:border-t [&>*]:border-line [&>*]:py-3'}>
              <th scope="row" className={`pr-5 font-normal text-ink-2 ${r.flush && !r.wide ? 'py-2.5' : ''}`}>{r.label}</th>
              {[r.now, ...r.plans].map((cell, i) => <td key={i} className={r.flush && r.wide ? '' : 'pr-5'}>{cell}</td>)}
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  );
}

/** On a phone each row becomes a block with the plans under each other, so they can still be compared one question at a time. */
function Narrow({ c, groups }: { c: Comparison; groups: Group[] }) {
  return (
    <div className="mt-5">
      <ul aria-label="Plans" className="divide-y divide-line border-y border-line">
        {c.columns.map((x) => <li key={x.scenario.id} className="py-3"><div className="flex min-h-11 items-center gap-2 font-bold [&>a]:flex [&>a]:min-h-11 [&>a]:items-center [&>button]:m-0"><Name s={x.scenario} /><Drop s={x.scenario} c={c} /></div><Pending column={x} c={c} /></li>)}
      </ul>
      {groups.map((g) => (
        <section key={g.key} aria-label={g.title ?? 'Weekly sales'} className="mt-8">
          <h2 className={g.title ? 'text-lead' : 'sr-only'}>{g.title ?? 'Weekly sales'}</h2>
          {g.rows.map((r) => (
            <div key={r.key} className="mt-4">
              <h3 className="text-body text-ink-2">{r.narrow?.label ?? r.label}</h3>
              {r.narrow?.content ?? (
                <dl className="mt-1.5 divide-y divide-line border-y border-line">
                  {[{ name: 'Your week now', cell: r.now }, ...c.columns.map((x, i) => ({ name: x.scenario.name, cell: r.plans[i] }))].map(({ name, cell }, i) => cell !== null && cell !== undefined && (
                    <div key={i} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-4 py-2.5"><dt className="line-clamp-3 text-small wrap-break-word text-ink-3">{name}</dt><dd className="min-w-0">{cell}</dd></div>
                  ))}
                </dl>
              )}
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

const Trust = ({ result: r }: { result: Result }) => (
  <section aria-labelledby="trust" className="mt-9 max-w-3xl border-t border-line pt-5">
    <h2 id="trust" className="text-lead">How far to trust this</h2>
    <p className="mt-1">{accuracyText(r.calibration).join(' ')} Each plan was simulated on its own against your week now, so small differences between two plans can be chance.</p>
    <p className="mt-3 text-small text-ink-3">{r.disclaimer}</p>
  </section>
);

export const CompareSkeleton = () => (
  <div role="status" aria-label="Loading your plans" className="px-4 pt-4 md:px-7 md:pt-4.5">
    <h1 className="text-title leading-tight">Compare plans</h1>
    <Skeleton className="mt-6 h-5 w-full max-w-xl" />
    <div className="mt-8 grid gap-5 md:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className={i ? 'max-md:hidden' : ''}><Skeleton className="h-5 w-4/5" /><Skeleton className="mt-6 h-64 w-full" /></div>)}</div>
  </div>
);
