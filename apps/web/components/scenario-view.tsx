'use client';
import { ChevronLeft } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { Scenario } from '@regulars/contracts';
import { stroke } from '@regulars/design';
import { isGoing, localTimes } from '@/lib/scenarios';
import { Results, ResultsSkeleton } from './scenario-results';
import { useScenarios } from './scenario-provider';
import { useRegulars } from './store-provider';
import { useToast } from './toast';
import { Button, buttonClass, FieldError, Notice, Skeleton } from './ui';
import { useScenario } from './use-scenario';

/** One scenario, whatever state it is in: a draft, a run in progress, a failure or its results. */
export function ScenarioView() {
  const { vendor } = useRegulars();
  const { scenario, result, problem, loaded, load, fetchResult } = useScenario();
  if (problem === 'gone') return <Frame><h1 className="text-title">This scenario is gone</h1><p className="mt-3">It was deleted, maybe on another device.</p></Frame>;
  if (!scenario && (problem || loaded === 'none')) return <Frame><h1 className="text-title">Scenario</h1><div className="mt-6"><Notice title="Couldn’t load this scenario." actions={<Button kind="quiet" onClick={() => void load()}>Try again</Button>}>Check your signal.</Notice></div></Frame>;
  if (!scenario || !vendor) return <ScenarioSkeleton />;

  return (
    <Frame>
      <h1 className="text-title leading-tight wrap-break-word">{scenario.name}</h1>
      <ul className="mt-2 text-ink-2">{scenario.summary.map((line, i) => <li key={i} className="wrap-break-word">{localTimes(line)}</li>)}</ul>
      {isGoing(scenario) && (
        <section aria-label="Progress" className="mt-8 border-y border-line py-6">
          <p role="status" className="text-lead font-bold">{scenario.run?.message ?? 'Waiting to start.'}</p>
          <p className="mt-2 text-ink-2">This takes about a minute. You can leave this page. Regulars will tell you when it’s ready.</p>
        </section>
      )}
      {scenario.status === 'draft' && <p className="mt-6">Not run yet. Run it to see what could happen to your sales and visits.</p>}
      {scenario.status === 'failed' && <div className="mt-6"><Notice title="This simulation couldn’t finish.">{scenario.run?.error?.message ?? 'Something went wrong on our side. Your scenario is saved.'}</Notice></div>}
      {scenario.status === 'done' && (
        result === 'loading' ? <div className="mt-8"><ResultsSkeleton /></div>
          : result !== 'failed' ? <Results result={result} currency={vendor.currency} timezone={vendor.timezone} />
            : <div className="mt-6"><Notice title="Couldn’t load the results." actions={<Button kind="quiet" onClick={() => void fetchResult()}>Try again</Button>}>They’re saved. Check your signal.</Notice></div>
      )}
      <Actions key={scenario.id} scenario={scenario} />
      {scenario.status === 'done' && typeof result === 'object' && <p className="mt-10 border-t border-line pt-5 text-small text-ink-2">{result.disclaimer}</p>}
    </Frame>
  );
}

function Actions({ scenario }: { scenario: Scenario }) {
  const { run, duplicate, remove, problems } = useScenarios();
  const router = useRouter();
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState<'run' | 'copy' | 'delete' | null>(null);
  const going = isGoing(scenario);
  const refused = problems[scenario.id];
  const during = async (what: NonNullable<typeof busy>, work: () => Promise<void>) => { setBusy(what); await work(); setBusy(null); };

  const start = () => during('run', () => run(scenario.id));
  const copy = () => during('copy', async () => {
    const reply = await duplicate(scenario);
    if (reply.ok) router.push(`/scenarios/new?id=${reply.data.id}`);
    else toast({ text: reply.kind === 'refused' ? reply.message : 'Couldn’t copy it. Check your signal and try again.' });
  });
  const erase = () => during('delete', async () => {
    const reply = await remove(scenario.id);
    if (reply.ok) { toast({ text: 'Scenario deleted.' }); router.push('/scenarios'); }
    else toast({ text: reply.kind === 'refused' ? reply.message : 'Couldn’t delete it. Check your signal and try again.' });
  });

  return (
    <section aria-label="Actions" className="mt-10 space-y-4">
      {refused && <FieldError>{refused.message}</FieldError>}
      {!going && scenario.status !== 'done' && <Button wide className="md:w-auto" disabled={busy !== null} onClick={() => void start()}>{busy === 'run' ? 'Starting…' : scenario.status === 'failed' ? 'Run again' : 'Run simulation'}</Button>}
      <div className="flex flex-wrap gap-3">
        {!going && <Link href={`/scenarios/new?id=${scenario.id}`} className={buttonClass('quiet')}>Change it</Link>}
        <Button kind="quiet" disabled={busy !== null} onClick={() => void copy()}>{busy === 'copy' ? 'Copying…' : 'Duplicate'}</Button>
        {scenario.status === 'done' && <Button kind="quiet" disabled={busy !== null} onClick={() => void start()}>{busy === 'run' ? 'Starting…' : 'Run again'}</Button>}
        {!asking && <Button kind="quiet" onClick={() => setAsking(true)}>Delete</Button>}
      </div>
      {asking && (
        <Notice title={`Delete “${scenario.name}”?`} actions={<><Button kind="quiet" onClick={() => setAsking(false)}>Keep it</Button><Button kind="text" disabled={busy !== null} onClick={() => void erase()}>{busy === 'delete' ? 'Deleting…' : 'Delete scenario'}</Button></>}>
          {scenario.result_id ? 'Its results go too. This can’t be undone.' : 'This can’t be undone.'}
        </Notice>
      )}
    </section>
  );
}

const Frame = ({ children }: { children: React.ReactNode }) => (
  <div className="max-w-2xl">
    <Link href="/scenarios" className="-ml-2 mb-2 inline-flex min-h-11 items-center gap-1 rounded-input pr-3 pl-1 font-bold active:bg-wash"><ChevronLeft aria-hidden strokeWidth={stroke} />Scenarios</Link>
    {children}
  </div>
);

export const ScenarioSkeleton = () => (
  <div role="status" aria-label="Loading the scenario" className="max-w-2xl">
    <h1 className="sr-only">Scenario</h1>
    <Skeleton className="mt-3 h-5 w-24" /><Skeleton className="mt-6 h-8 w-64" /><Skeleton className="mt-3 h-5 w-full" />
    <div className="mt-8"><ResultsSkeleton /></div>
  </div>
);
