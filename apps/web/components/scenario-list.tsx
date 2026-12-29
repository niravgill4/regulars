'use client';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useEffect } from 'react';
import type { Scenario } from '@regulars/contracts';
import { stroke } from '@regulars/design';
import { modelStatus } from '@/lib/summary';
import { countFormat, isLearning, moneyFormat, summaryLine } from '@/lib/scenarios';
import { ChangeRange } from './amount-range';
import { ModelStatusBlock } from './model-status';
import { useScenarios } from './scenario-provider';
import { useLoaded, useRegulars } from './store-provider';
import { Button, buttonClass, Notice, Skeleton } from './ui';

export function ScenarioList() {
  const { vendor, stops } = useRegulars();
  const loaded = useLoaded();
  const { scenarios, failed, load, model } = useScenarios();
  useEffect(() => { void load(); }, [load]);

  if (loaded === 'none') return <h1 className="text-title">Scenarios</h1>;
  if (loaded !== 'ready' || !vendor || (!scenarios && !failed)) return <ListSkeleton />;

  const learning = modelStatus(stops).state === 'learning' || Boolean(model && isLearning(model));
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <h1 className="text-title">Scenarios</h1>
        {!learning && <Link href="/scenarios/new" className={buttonClass()}><Plus aria-hidden strokeWidth={stroke} />New scenario</Link>}
      </div>
      {!scenarios && (
        <div className="mt-6"><Notice title="Couldn’t load your scenarios." actions={<Button kind="quiet" onClick={() => void load()}>Try again</Button>}>They’re kept on the server, so this needs a connection.</Notice></div>
      )}
      {scenarios?.length === 0 && (
        <p className="mt-3 max-w-xl">{learning
          ? 'This is where you’ll test a change to your route, hours or prices before you make it. It needs a record of your own stops first.'
          : 'Test a change to your route, hours or prices before you make it. You’ll see what it could do to your weekly sales and visits.'}</p>
      )}
      {scenarios && scenarios.length > 0 && (
        <ul className="mt-6 divide-y divide-line border-y border-line">{scenarios.map((s) => <li key={s.id}><Row scenario={s} currency={vendor.currency} /></li>)}</ul>
      )}
      <div className="mt-10 max-w-xl"><ModelStatusBlock /></div>
    </>
  );
}

function Row({ scenario: s, currency }: { scenario: Scenario; currency: string }) {
  return (
    <Link href={`/scenarios/view?id=${s.id}`} className="block py-4 active:bg-wash md:flex md:items-baseline md:justify-between md:gap-8">
      <span className="block min-w-0">
        <span className="block font-bold wrap-break-word">{s.name}</span>
        <span className="block text-small text-ink-2 wrap-break-word">{summaryLine(s.summary)}</span>
      </span>
      <span className="mt-2 block md:mt-0 md:shrink-0 md:text-right"><Outcome scenario={s} currency={currency} /></span>
    </Link>
  );
}

function Outcome({ scenario: s, currency }: { scenario: Scenario; currency: string }) {
  if (s.status === 'draft') return <span className="text-ink-2">Draft, not run yet</span>;
  if (s.status === 'failed') return <span className="font-bold">Couldn’t finish. Open it to run again.</span>;
  if (s.status !== 'done') return <span role="status">{s.run?.message ?? 'Running'}</span>;
  const sales = s.headline?.revenue_cents, visits = s.headline?.regular_visits;
  return (
    <>
      {sales && <span className="num block text-lead leading-snug font-bold"><ChangeRange range={sales} format={moneyFormat(currency, true)} /> <span className="text-body font-normal tracking-normal">in sales a week</span></span>}
      {visits && <span className="num block tracking-normal"><ChangeRange range={visits} format={countFormat(true)} /> visits a week</span>}
      {!sales && !visits && <span className="block">Result ready</span>}
      {s.headline?.confidence === 'low' && <span className="block text-small text-ink-2">Low confidence</span>}
    </>
  );
}

const ListSkeleton = () => (
  <div role="status" aria-label="Loading your scenarios">
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3"><h1 className="text-title">Scenarios</h1><Skeleton className="h-13 w-40 rounded-card!" /></div>
    <div className="mt-6 divide-y divide-line border-y border-line">
      {[0, 1, 2].map((i) => <div key={i} className="py-4"><Skeleton className="h-5 w-48" /><Skeleton className="mt-2 h-4 w-64" /><Skeleton className="mt-3 h-6 w-44" /></div>)}
    </div>
  </div>
);
