'use client';
import { modelStatus, NEEDED } from '@/lib/summary';
import { plural } from '@/lib/words';
import { useSheets } from './sheets';
import { useLoaded, useRegulars } from './store-provider';
import { Button, Skeleton } from './ui';

/** What the model still needs. Forecast labels (Basic, Ready, Stale) arrive with the calibration record. */
export function ModelStatusBlock() {
  const { stops } = useRegulars();
  const loaded = useLoaded();
  const sheets = useSheets();
  const status = modelStatus(stops);
  if (loaded === 'loading') return <div role="status" aria-label="Loading"><Skeleton className="h-6 w-56" /><Skeleton className="mt-3 h-6 w-64" /></div>;
  if (loaded === 'none') return null;
  if (status.state === 'enough') {
    return (
      <section aria-labelledby="model">
        <h2 id="model" className="text-lead">You’ve logged enough to start</h2>
        <p className="mt-2 text-ink-2">Forecasts aren’t part of this version yet. Keep logging: every stop makes them better when they arrive.</p>
      </section>
    );
  }
  const need = status.stopsLeft
    ? `Log ${plural(status.stopsLeft, 'more stop')} to unlock forecasts.`
    : `Keep logging. Forecasts need stops from ${plural(status.weeksLeft, 'more week')}.`;
  return (
    <section aria-labelledby="model">
      <h2 id="model" className="text-lead">Still learning your regulars</h2>
      <p className="mt-2">{need}</p>
      <div className="mt-4 space-y-3">
        <Progress label="Stops" have={status.stops} need={NEEDED.stops} />
        <Progress label="Weeks with a stop" have={status.weeks} need={NEEDED.weeks} />
      </div>
      <Button kind="quiet" className="mt-5" onClick={() => sheets.log()}>Add a past stop</Button>
    </section>
  );
}

const Progress = ({ label, have, need }: { label: string; have: number; need: number }) => (
  <div>
    <p className="flex justify-between"><span className="text-ink-2">{label}</span> <span className="num font-bold">{Math.min(have, need)} of {need}</span></p>
    <div aria-hidden className="mt-1 h-2 overflow-hidden rounded-pill bg-range"><div className="h-full rounded-pill bg-ink" style={{ width: `${Math.min(100, (have / need) * 100)}%` }} /></div>
  </div>
);
