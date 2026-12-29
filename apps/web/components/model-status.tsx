'use client';
import Link from 'next/link';
import { useEffect } from 'react';
import type { ModelStatus } from '@regulars/contracts';
import { accuracyText, isGoing, isLearning, missingText } from '@/lib/scenarios';
import { modelStatus, NEEDED } from '@/lib/summary';
import { useScenarios } from './scenario-provider';
import { useSheets } from './sheets';
import { useLoaded, useRegulars } from './store-provider';
import { Button, buttonClass, FieldError, Skeleton } from './ui';

/** What the model knows and the one thing the owner can do next: Learning, Basic, Ready or Stale. */
export function ModelStatusBlock() {
  const { stops } = useRegulars();
  const loaded = useLoaded();
  const { model, modelProblem, loadModel } = useScenarios();
  // Counted on this phone first, so it works offline and changes the moment a stop is logged.
  const local = modelStatus(stops);
  const enough = loaded === 'ready' && local.state === 'enough';
  useEffect(() => { if (enough) void loadModel(); }, [enough, loadModel]);

  if (loaded === 'none') return null;
  if (loaded === 'ready' && local.state === 'learning') return <Learning missing={{ stops: local.stopsLeft, weeks: local.weeksLeft }} />;
  if (!model && modelProblem) {
    return (
      <section aria-labelledby="model">
        <h2 id="model" className="text-lead">Forecasts need a connection</h2>
        <FieldError>{modelProblem.message}</FieldError>
        <Button kind="quiet" className="mt-4" onClick={() => void loadModel(true)}>Try again</Button>
      </section>
    );
  }
  if (!model) return <div role="status" aria-label="Loading the model’s status"><Skeleton className="h-6 w-56" /><Skeleton className="mt-3 h-6 w-64" /></div>;
  if (isLearning(model)) return <Learning missing={model.missing} />;
  return <Known model={model} problem={modelProblem?.message} retry={() => void loadModel(true)} />;
}

function Known({ model, problem, retry }: { model: ModelStatus; problem?: string; retry: () => void }) {
  const { calibration, run } = model;
  const going = Boolean(run && isGoing(run));
  const failure = problem ?? (run?.status === 'failed' && !model.up_to_date ? run.error?.message ?? 'The model couldn’t read your newest stops.' : null);
  const title = !calibration ? 'Learning from your stops' : model.stale ? 'Your forecasts may be out of date' : model.data_state === 'ready' ? 'Forecasts are ready' : 'Forecasts are ready, with wide ranges';
  return (
    <section aria-labelledby="model" className="space-y-2">
      <h2 id="model" className="text-lead">{title}</h2>
      {model.stale_message && <p>{model.stale_message}</p>}
      {calibration && <p className="text-ink-2">{accuracyText(calibration).join(' ')}</p>}
      {calibration && model.data_state === 'basic' && !model.stale && <p className="text-ink-2">Ranges can narrow as you log more weeks, and with at least 3 locations.</p>}
      {going && <p role="status" className="font-bold">{run!.message}</p>}
      {!going && failure && <div><FieldError>{failure}</FieldError><Button kind="quiet" className="mt-4" onClick={retry}>Try again</Button></div>}
    </section>
  );
}

export function Learning({ missing }: { missing: { stops: number; weeks: number } }) {
  const sheets = useSheets();
  return (
    <section aria-labelledby="model">
      <h2 id="model" className="text-lead">Still learning your regulars</h2>
      <p className="mt-1 text-ink-2">{missingText(missing)}</p>
      <div className="mt-3 space-y-2.5">
        <Progress label="Stops" have={NEEDED.stops - missing.stops} need={NEEDED.stops} />
        <Progress label="Weeks with a stop" have={NEEDED.weeks - missing.weeks} need={NEEDED.weeks} />
      </div>
      <div className="mt-3 flex flex-wrap gap-x-5"><Button kind="text" onClick={() => sheets.log()}>Add a past stop</Button><Link href="/import" className={buttonClass('text')}>Import sales</Link></div>
    </section>
  );
}

const Progress = ({ label, have, need }: { label: string; have: number; need: number }) => (
  <div>
    <p className="flex justify-between"><span className="text-ink-3">{label}</span> <span className="num font-bold">{have} of {need}</span></p>
    <div aria-hidden className="mt-1 h-1.5 overflow-hidden rounded-pill bg-line"><div className="h-full rounded-pill bg-accent" style={{ width: `${(have / need) * 100}%` }} /></div>
  </div>
);
