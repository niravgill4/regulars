'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { Scenario } from '@regulars/contracts';
import { compareFrom } from '@/lib/compare';
import { formatDate } from '@/lib/dates';
import { isGoing, moneyFormat, rangeText } from '@/lib/scenarios';
import { ModelStatusBlock } from '../model-status';
import { useScenarios } from '../scenario-provider';
import { useRegulars } from '../store-provider';
import { SyncNotice } from '../sync-notice';
import { useToast } from '../toast';
import { Button, buttonClass, Field, FieldError, Notice } from '../ui';
import { lean, Results, ResultsSkeleton } from './results';
import type { Planner } from './use-planner';

/** Beside the board: what the plan would do, or how things stand without one, then the saved plans. */
export function Side({ planner: p }: { planner: Planner }) {
  const { scenarios, failed, load, problems } = useScenarios();
  const { scenario: s } = p;
  const refused = s && problems[s.id];
  return (
    <div className="flex flex-col gap-6">
      <SyncNotice />
      {p.problem && <Notice title={p.problem} />}
      {refused && <Notice title={refused.message} />}
      {p.lost > 0 && <Notice title="Your schedule has changed since you saved this plan.">{p.lost === 1 ? 'One of its changes is' : `${p.lost} of its changes are`} for a stop that’s no longer on it, so it was left out.</Notice>}
      {p.id && p.problem === null && !s && (p.unreachable || <PlanMissing planner={p} />)}
      {p.edited || !s ? (p.changes.length ? <Changes planner={p} /> : <AsItIs />)
        : isGoing(s) ? (
          <section aria-label="Progress"><h2 className="text-title leading-tight">{s.name}</h2><p role="status" className="mt-3 font-bold">{s.run?.message ?? 'Waiting to start.'}</p><p className="mt-1 text-ink-2">This takes about a minute. You can leave this page. Regulars will tell you when it’s ready.</p><div className="mt-6"><ResultsSkeleton /></div></section>
        ) : s.status === 'done' ? (
          p.result === 'loading' ? <ResultsSkeleton /> : p.result === 'failed'
            ? <Notice title="Couldn’t load the results." actions={<Button kind="quiet" onClick={() => void p.fetchResult()}>Try again</Button>}>They’re saved. Check your connection.</Notice>
            : <Results result={p.result} />
        ) : <>{s.status === 'failed' && <Notice title="This forecast couldn’t finish.">{s.run?.error?.message ?? 'Something went wrong on our side. Your plan is saved.'}</Notice>}<Changes planner={p} /></>}
      {s && !p.edited && <Manage key={s.id} scenario={s} planner={p} />}
      {!scenarios && failed && <Notice title="Couldn’t load your saved plans." actions={<Button kind="quiet" onClick={() => void load()}>Try again</Button>}>They’re kept on the server, so this needs a connection.</Notice>}
      {scenarios && scenarios.length > 0 && (
        <section aria-labelledby="saved"><div className="flex items-baseline justify-between gap-4"><h2 id="saved" className="text-lead">Saved plans</h2>{scenarios.length > 1 && <Link href="/planner/compare" className={buttonClass('text')}>Compare</Link>}</div><ul className="mt-1 divide-y divide-line border-y border-line">{scenarios.map((x) => <li key={x.id}><Saved scenario={x} open={x.id === p.id} /></li>)}</ul></section>
      )}
    </div>
  );
}

const PlanMissing = ({ planner: p }: { planner: Planner }) => p.openProblem === 'gone' ? <Notice title="This plan is gone.">It was deleted, maybe on another device.</Notice>
  : p.openProblem ? <Notice title="Couldn’t load this plan." actions={<Button kind="quiet" onClick={() => void p.reload()}>Try again</Button>}>Check your connection.</Notice> : <ResultsSkeleton />;

/** Nothing changed yet: the week the model expects anyway, and how good it has been. */
function AsItIs() {
  const { vendor } = useRegulars();
  const { model } = useScenarios();
  const next = model?.weekly_sales?.next[0], money = moneyFormat(vendor!.currency);
  return (
    <>
      {next && model?.calibration && (
        <section aria-labelledby="as-is">
          <h2 id="as-is" className="text-body font-normal tracking-normal text-ink-3">Estimated sales, week of {formatDate(next.week, { month: 'long', day: 'numeric' })}</h2>
          <p className="figure mt-0.5 text-hero">{rangeText(next, money)}</p>
          <p className="mt-1.5">Most likely <b>{money(next.p50)}</b>, if you keep the week as it is.</p>
        </section>
      )}
      <p className="text-ink-2">Change a day on the board, the prices or what you do when it rains, then run the forecast to see what it could do to your sales.</p>
      <ModelStatusBlock />
    </>
  );
}

function Changes({ planner: p }: { planner: Planner }) {
  return (
    <section aria-labelledby="plan">
      <h2 id="plan" className="text-title leading-tight">{p.edited || !p.scenario ? 'Your plan' : p.scenario.name}</h2>
      <ul className="mt-2 list-disc space-y-0.5 pl-5 marker:text-accent">{p.lines.map((line) => <li key={line}>{line}</li>)}</ul>
      <p className="mt-3 text-ink-2">{p.edited && p.scenario?.status === 'done' ? 'This is different from the plan you ran, so it needs a run of its own. The old one stays in your saved plans.' : 'Run the forecast to see what this could do to your weekly sales. It takes about a minute.'}</p>
      {Object.keys(p.errors).length > 0 && <FieldError>Something on the board needs fixing.</FieldError>}
    </section>
  );
}

function Saved({ scenario: s, open }: { scenario: Scenario; open: boolean }) {
  const { vendor } = useRegulars();
  const router = useRouter();
  const sales = s.headline?.revenue_cents;
  return (
    <button type="button" aria-pressed={open} onClick={() => router.push(`/planner?id=${s.id}`)} className="flex min-h-11 w-full items-center justify-between gap-4 px-2 py-2 text-left hover:bg-wash aria-pressed:bg-tint">
      <span className="min-w-0 wrap-break-word">{s.name}</span>
      <span className="num shrink-0 text-right">{s.status === 'done' ? sales ? <b className={lean(sales)}>{rangeText(sales, moneyFormat(vendor!.currency, true))}</b> : 'Ready' : <span className="text-small text-ink-3">{isGoing(s) ? 'Running' : s.status === 'failed' ? 'Didn’t finish' : 'Not run yet'}</span>}</span>
    </button>
  );
}

/** What else can be done with the plan on the board: a better name, another run, or the bin. */
function Manage({ scenario: s, planner: p }: { scenario: Scenario; planner: Planner }) {
  const { save, remove, run, scenarios } = useScenarios();
  const toast = useToast();
  const [open, setOpen] = useState<'name' | 'delete' | null>(null);
  const [name, setName] = useState(s.name);
  const [busy, setBusy] = useState(false);
  const during = async (work: () => Promise<void>) => { setBusy(true); await work(); setBusy(false); };
  const rename = () => during(async () => {
    const title = name.trim();
    if (!title || title === s.name) return setOpen(null);
    const reply = await save(s.id, true, { name: title });
    if (reply.ok) setOpen(null); else toast({ text: reply.kind === 'refused' ? reply.message : 'Couldn’t rename it. Check your connection and try again.' });
  });
  const erase = () => during(async () => {
    const reply = await remove(s.id);
    if (reply.ok) { toast({ text: 'Plan deleted.' }); p.reset(); } else toast({ text: reply.kind === 'refused' ? reply.message : 'Couldn’t delete it. Check your connection and try again.' });
  });
  if (open === 'name') {
    return (
      <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void rename(); }}>
        <div className="min-w-0 flex-1"><Field label="Name of this plan">{(f) => <input {...f} className="field" autoFocus maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />}</Field></div>
        <Button type="submit" disabled={busy}>Save</Button>
      </form>
    );
  }
  if (open === 'delete') {
    return <Notice title={`Delete “${s.name}”?`} actions={<><Button kind="quiet" onClick={() => setOpen(null)}>Keep it</Button><Button kind="text" disabled={busy} onClick={() => void erase()}>Delete plan</Button></>}>{s.result_id ? 'Its results go too. This can’t be undone.' : 'This can’t be undone.'}</Notice>;
  }
  return (
    <div role="group" aria-label="This plan" className="flex flex-wrap gap-x-5">
      {s.status === 'done' && (scenarios?.length ?? 0) > 1 && <Link href={compareFrom(s.id, scenarios!)} className={buttonClass('text')}>Compare</Link>}
      <Button kind="text" onClick={() => setOpen('name')}>Rename</Button>
      {s.status === 'done' && <Button kind="text" disabled={busy} onClick={() => void during(() => run(s.id))}>Run again</Button>}
      {!isGoing(s) && <Button kind="text" onClick={() => setOpen('delete')}>Delete</Button>}
    </div>
  );
}
