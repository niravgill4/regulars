'use client';
import { FileUp, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ImportPreview, ImportResult } from '@regulars/contracts';
import { stroke } from '@regulars/design';
import { STOPS_TEMPLATE } from '@regulars/importers/template';
import { ImportReview } from '@/components/import-review';
import { useLoaded, useOnline, useRegulars, useStore } from '@/components/store-provider';
import { SyncNotice } from '@/components/sync-notice';
import { Button, buttonClass, Chips, FieldError, Notice, Skeleton } from '@/components/ui';
import { openFile } from '@/lib/import-file';
import { keepImport, keptImport, sendImport, type Choices, type Failure, type OpenImport } from '@/lib/import-send';
import { formatCount } from '@/lib/money';

/** File, then what is in it, then done. Nothing is stored before the last button. */
export default function Import() {
  const { ready, meta, vendor, trucks } = useRegulars();
  const store = useStore();
  const loaded = useLoaded();
  const online = useOnline();
  const router = useRouter();
  const [file, setFile] = useState<OpenImport | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState<'reading' | 'preview' | 'commit' | null>(null);
  const [failure, setFailure] = useState<(Failure & { during: 'preview' | 'commit' }) | null>(null);
  const [fileError, setFileError] = useState('');
  const [truckId, setTruckId] = useState<string | null>(null);
  const [truckError, setTruckError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const latest = useRef(0);
  const problem = useRef<HTMLDivElement>(null);
  // The button is at the bottom and the message is at the top.
  useEffect(() => { if (failure) problem.current?.scrollIntoView({ block: 'center' }); }, [failure]);

  const nobody = ready === true && !meta.vendorId;
  useEffect(() => { if (nobody) router.replace('/welcome'); }, [nobody, router]);

  const step = result ? 'done' : file ? 'review' : 'choose';
  const shown = useRef(step);
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    window.scrollTo(0, 0);
    heading.current?.focus();
  }, [step]);

  const check = useCallback(async (next: OpenImport) => {
    if (!store) return;
    const run = ++latest.current;
    keepImport(next); setFile(next); setBusy('preview'); setFailure(null);
    const reply = await sendImport(store, 'preview', next);
    if (run !== latest.current) return;
    setBusy(null);
    if (reply.ok) return setPreview(reply.data);
    // The file itself is the trouble, so go back to choosing one.
    if (reply.failure.kind === 'refused' && reply.failure.field === 'content') {
      keepImport(null); setFile(null); setPreview(null);
      return setFileError(reply.failure.message);
    }
    setFailure({ ...reply.failure, during: 'preview' });
  }, [store]);

  // Coming back to an import that was left open.
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current || loaded !== 'ready' || !vendor || !store) return;
    resumed.current = true;
    const kept = keptImport(vendor.id);
    if (kept) void check(kept);
  }, [loaded, vendor, store, check]);

  const working = trucks.filter((t) => t.active).length ? trucks.filter((t) => t.active) : trucks;
  const truckChoices = working.length > 1 ? working.map((t) => ({ value: t.id, label: t.name })) : null;

  async function choose(chosen: File | undefined) {
    if (!chosen || !vendor) return;
    setFileError(''); setBusy('reading');
    const opened = await openFile(chosen);
    if (!opened.ok) { setBusy(null); return setFileError(opened.reason); }
    setPreview(null);
    await check({ vendorId: vendor.id, name: chosen.name, content: opened.content, choices: truckId ? { truck_id: truckId } : {} });
  }

  async function commit() {
    if (!store || !file) return;
    setBusy('commit'); setFailure(null);
    const reply = await sendImport(store, 'commit', file);
    setBusy(null);
    if (!reply.ok) return setFailure({ ...reply.failure, during: 'commit' });
    keepImport(null);
    setResult(reply.data);
    void store.sync({ pull: true });
  }

  const startOver = () => { latest.current++; keepImport(null); setFile(null); setPreview(null); setResult(null); setFailure(null); setFileError(''); setBusy(null); };
  const leave = () => router.push(new URLSearchParams(window.location.search).get('from') === 'setup' ? '/setup' : '/settings');
  const frame = (title: string, children: React.ReactNode) => (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col px-5 pt-[calc(1.25rem+env(safe-area-inset-top))]">
      <header className="flex items-start justify-between gap-4">
        <h1 ref={heading} tabIndex={-1} className="pt-2 text-title leading-tight outline-none">{title}</h1>
        <button type="button" aria-label="Close" onClick={leave} className="-mr-3 grid size-12 shrink-0 place-items-center rounded-input active:bg-wash"><X aria-hidden strokeWidth={stroke} /></button>
      </header>
      {children}
    </main>
  );

  if (ready === 'failed') return frame('Import sales', <div className="mt-6"><Notice title="This browser won’t let Regulars save anything.">Private browsing often turns storage off. Open Regulars in a normal window.</Notice></div>);
  if (loaded === 'none') return frame('Import sales', <div className="mt-6"><SyncNotice /></div>);
  if (loaded !== 'ready' || !vendor) return frame('Import sales', <div role="status" aria-label="Loading"><Skeleton className="mt-6 h-6 w-full" /><Skeleton className="mt-3 h-6 w-3/4" /><Skeleton className="mt-8 h-18 w-full rounded-card!" /></div>);

  const notices = (
    <div ref={problem} className="mt-6 space-y-3 empty:hidden">
      {!online && <Notice title="You’re offline.">Importing needs a connection. {file ? 'Your file and choices stay here until you’re back online.' : 'You can choose a file once you’re back online.'}</Notice>}
      {online && !failure && <SyncNotice />}
      {online && failure && <FailureNotice failure={failure} busy={busy !== null} onRetry={() => void check(file!)} onSignIn={() => router.push('/welcome')} />}
    </div>
  );

  if (result) return frame(result.created || result.saved_visits ? 'Added' : 'Nothing new to add', <Done result={result} onAgain={startOver} />);

  if (file) {
    return frame('Check your file', <>
      <p className="mt-1 text-ink-2 wrap-anywhere">{file.name}</p>
      {notices}
      {preview ? (
        <ImportReview preview={preview} file={file} busy={busy} offline={!online} blocked={!online || failure !== null} trucks={truckChoices} timezone={vendor.timezone} currency={vendor.currency}
          onChoose={(choices: Choices, silent) => { const next = { ...file, choices }; if (silent) { keepImport(next); setFile(next); } else void check(next); }}
          onCommit={() => void commit()} onStartOver={startOver} />
      ) : busy ? <Checking /> : <Button kind="text" className="mt-6 self-start" onClick={startOver}>Choose a different file</Button>}
    </>);
  }

  return frame('Import sales', (
    <div className="pb-16">
      <p className="mt-3">Add past stops from a sales file, so forecasts can start sooner. We show you what’s in the file first. Nothing is added until you say so.</p>
      {notices}
      {truckChoices && (
        <div className="mt-7"><Chips legend="Which truck are these sales from?" options={truckChoices} value={truckId} error={truckError} onChange={(id) => { setTruckId(id); setTruckError(''); }} /></div>
      )}
      <input ref={input} type="file" hidden aria-label="Sales file" accept=".csv,.tsv,.txt,text/csv,text/plain,text/tab-separated-values,text/comma-separated-values,application/csv,application/vnd.ms-excel"
        onChange={(e) => { const chosen = e.target.files?.[0]; e.target.value = ''; void choose(chosen); }} />
      <Button wide className="mt-7 min-h-18 text-lead" disabled={!online || busy !== null}
        onClick={() => (truckChoices && !truckId ? setTruckError('Pick a truck first.') : input.current?.click())}>
        <FileUp aria-hidden strokeWidth={stroke} />{busy === 'reading' ? 'Opening…' : 'Choose a file'}
      </Button>
      {fileError && <FieldError>{fileError}</FieldError>}
      <p className="mt-3 text-ink-2">A CSV file from Square, Toast, Clover or SumUp. CSV files from other systems work too.</p>

      <section aria-labelledby="own-log" className="mt-10 border-t border-line pt-6">
        <h2 id="own-log" className="text-lead">Keep your own log?</h2>
        <p className="mt-2 text-ink-2">Fill in our sheet with one row for each stop, save it as CSV, then choose it here. It has two example rows to delete.</p>
        <a className={`${buttonClass('quiet')} mt-4`} download="regulars-log.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent(STOPS_TEMPLATE)}`}>Download the sheet</a>
      </section>
    </div>
  ));
}

function FailureNotice({ failure, busy, onRetry, onSignIn }: { failure: Failure & { during: 'preview' | 'commit' }; busy: boolean; onRetry: () => void; onSignIn: () => void }) {
  if (failure.kind === 'signed-out') return <Notice title="You’re signed out." actions={<Button kind="quiet" onClick={onSignIn}>Sign in</Button>}>Sign in with this truck’s account, then choose the file again.</Notice>;
  if (failure.kind === 'refused') return <Notice title="We couldn’t use that." actions={<Button kind="quiet" disabled={busy} onClick={onRetry}>Try again</Button>}>{failure.message}</Notice>;
  return failure.during === 'commit' ? (
    <Notice title="We lost the connection while adding your stops." actions={<Button kind="quiet" disabled={busy} onClick={onRetry}>Check again</Button>}>Some may be in already. Check again to see what’s left. Nothing is added twice.</Notice>
  ) : <Notice title="Can’t reach Regulars right now." actions={<Button kind="quiet" disabled={busy} onClick={onRetry}>Try again</Button>}>Your file and choices are still here. A big file can take a minute on a weak signal.</Notice>;
}

const Checking = () => (
  <div role="status" aria-label="Checking your file" className="mt-7">
    <Skeleton className="h-13 w-32" /><Skeleton className="mt-3 h-6 w-56" />
    <div className="mt-8 divide-y divide-line border-y border-line">{[0, 1, 2, 3].map((i) => <div key={i} className="flex h-14 items-center justify-between"><Skeleton className="h-5 w-44" /><Skeleton className="h-5 w-8" /></div>)}</div>
  </div>
);

function Done({ result, onAgain }: { result: ImportResult; onAgain: () => void }) {
  const { connection } = useRegulars();
  const store = useStore();
  const router = useRouter();
  const left = result.stops.needs_location;
  const lines = [
    result.saved_visits > 0 && `${formatCount(result.saved_visits)} card ${result.saved_visits === 1 ? 'visit' : 'visits'} kept too. You can see or delete them in Settings.`,
    left > 0 && `${formatCount(left)} ${left === 1 ? 'day was' : 'days were'} left behind with no location. To add ${left === 1 ? 'it' : 'them'} later, import the same file again. Nothing is added twice.`,
    result.stops.different > 0 && `${formatCount(result.stops.different)} already logged with different numbers. We left ${result.stops.different === 1 ? 'it' : 'them'} as you had ${result.stops.different === 1 ? 'it' : 'them'}.`,
  ].filter(Boolean);
  return (
    <div className="pb-16">
      <p className="mt-6"><span className="num block text-hero leading-none font-bold">{formatCount(result.created)}</span><span className="mt-2 block text-lead">{result.created === 1 ? 'stop added' : 'stops added'}</span></p>
      {lines.length > 0 && <ul className="mt-6 divide-y divide-line border-y border-line">{lines.map((line) => <li key={String(line)} className="py-3">{line}</li>)}</ul>}
      {(connection === 'unreachable' || connection === 'signed-out') && (
        <div className="mt-6"><Notice title="Your stops are saved, but not on this phone yet." actions={<Button kind="quiet" onClick={() => void store?.sync({ pull: true })}>Try again</Button>}>We couldn’t fetch them. They will show up once the connection is back.</Notice></div>
      )}
      <div className="mt-8 space-y-2">
        <Button wide onClick={() => router.push('/stops')}>See your stops</Button>
        <Button kind="text" className="w-full" onClick={onAgain}>Import another file</Button>
      </div>
    </div>
  );
}
