'use client';
import { Download } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import type { AccountData, PrivacyPatch, PrivacySettings } from '@regulars/contracts';
import { stroke } from '@regulars/design';
import { call } from '@/lib/api';
import { formatDate } from '@/lib/dates';
import { formatCount } from '@/lib/money';
import { forgetRuns } from './scenario-provider';
import { useOnline, useRegulars, useStore } from './store-provider';
import { useToast } from './toast';
import { Button, buttonClass, FieldError, Notice, Skeleton, Switch } from './ui';

type Loaded<T> = T | 'loading' | 'failed';
/** Something about the account that only the server knows. Asked for again whenever the connection comes back. */
function useFromAccount<T>(path: string) {
  const [data, setData] = useState<Loaded<T>>('loading');
  const online = useOnline();
  const load = useCallback(async () => {
    setData('loading');
    const reply = await call<T>('GET', path);
    setData(reply.ok ? reply.data : 'failed');
  }, [path]);
  useEffect(() => { if (online) void load(); }, [online, load]);
  return { data: online ? data : typeof data === 'string' ? 'offline' as const : data, setData, load, online };
}
export const useAccountData = () => useFromAccount<AccountData>('/account/data');
type Account = ReturnType<typeof useAccountData>;

const many = (n: number, one: string, more = `${one}s`) => `${formatCount(n)} ${n === 1 ? one : more}`;
const day = (date: string) => formatDate(date, { month: 'short', day: 'numeric', year: 'numeric' });
/** What is stored, in words, leaving out what there is none of. */
function stored(d: AccountData) {
  const dates = d.first_stop && d.last_stop ? (d.first_stop === d.last_stop ? `, on ${day(d.first_stop)}` : `, from ${day(d.first_stop)} to ${day(d.last_stop)}`) : '';
  return [
    [d.stops, `${many(d.stops, 'logged stop')}${dates}`], [d.locations, many(d.locations, 'location')], [d.trucks, many(d.trucks, 'truck')],
    [d.plans, `${many(d.plans, 'saved plan')} and ${d.plans === 1 ? 'its' : 'their'} forecasts`], [d.card_visits, many(d.card_visits, 'card visit')],
  ].flatMap(([n, text]) => (n ? [text as string] : []));
}

const Unreachable = ({ children, retry }: { children: string; retry: () => void }) => <div className="mt-2"><FieldError>{children}</FieldError><Button kind="quiet" className="mt-3" onClick={retry}>Try again</Button></div>;

/** Everything as CSV files in one download. */
export function ExportData({ account: { data, load } }: { account: Account }) {
  const waiting = useRegulars().changes.length;
  return (
    <div className="mt-8">
      <h3 className="font-bold">Download everything</h3>
      <p className="mt-1 text-ink-2">One zip file of spreadsheets (CSV) with all you’ve logged. The stops can be imported again.</p>
      {data === 'loading' ? <div role="status" aria-label="Checking what’s stored"><Skeleton className="mt-3 h-10 w-36" /></div>
        : data === 'offline' ? <p className="mt-2 text-ink-2">This needs a connection.</p>
          : data === 'failed' ? <Unreachable retry={() => void load()}>Couldn’t reach your records. Check your connection.</Unreachable> : (
            <>
              {waiting > 0 && <p className="mt-2 text-ink-2">{many(waiting, 'change')} on this device {waiting === 1 ? 'hasn’t' : 'haven’t'} been sent yet, so {waiting === 1 ? 'it' : 'they'} won’t be in it.</p>}
              <a href="/api/account/export" download className={`${buttonClass('quiet')} mt-3`}><Download aria-hidden size={18} strokeWidth={stroke} />Download</a>
            </>
          )}
    </div>
  );
}

const SWITCHES: { key: 'weather_lookup' | 'ai_summaries'; label: string; about: string }[] = [
  { key: 'weather_lookup', label: 'Look up the weather for my stops', about: 'Sends each stop’s date and its place, rounded to about a kilometer, to Open-Meteo. When it’s off, you can still type the weather in.' },
  { key: 'ai_summaries', label: 'Let a language model write forecast summaries', about: 'Sends your plan, the finished figures and your location names, never your stops, sales log or addresses. When it’s off, summaries use fixed sentences. The figures are the same either way.' },
];

/** What may leave the app. Each switch saves at once and goes back if it couldn't. */
export function PrivacySwitches() {
  const { data, setData, load, online } = useFromAccount<PrivacySettings>('/account/privacy');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState(false);
  if (data === 'offline') return <p className="text-ink-2">Privacy settings need a connection.</p>;
  if (data === 'failed') return <Unreachable retry={() => void load()}>Couldn’t load your privacy settings. Check your connection.</Unreachable>;
  if (data === 'loading') return <div role="status" aria-label="Loading privacy settings"><Skeleton className="h-6 w-72 max-w-full" /><Skeleton className="mt-3 h-10 w-full" /><Skeleton className="mt-6 h-6 w-72 max-w-full" /></div>;
  async function set(patch: PrivacyPatch) {
    if (saving || typeof data === 'string') return;
    const before = data;
    setSaving(true); setProblem(false); setData({ ...before, ...patch });
    const reply = await call<PrivacySettings>('PATCH', '/account/privacy', patch);
    setData(reply.ok ? reply.data : before);
    setProblem(!reply.ok); setSaving(false);
  }
  return (
    <div className="max-w-2xl divide-y divide-line border-y border-line">
      {SWITCHES.map(({ key, label, about }) => (
        <div key={key} className="py-3">
          <Switch label={label} checked={data[key]} disabled={!online} onChange={(on) => void set({ [key]: on })} />
          <p className="pr-15 text-small text-ink-2">{about}{key === 'ai_summaries' && !data.ai_summaries_configured && ' No language model is set up yet, so nothing is sent for now.'}</p>
        </div>
      ))}
      {problem && <div className="pb-3"><FieldError>Couldn’t save that. Check your connection and try again.</FieldError></div>}
    </div>
  );
}

/** The whole account, gone. Says what that is before asking, and offers a copy first. */
export function DeleteEverything({ account: { data, load } }: { account: Account }) {
  const store = useStore();
  const router = useRouter();
  const toast = useToast();
  const { changes, connection } = useRegulars();
  const [step, setStep] = useState<'idle' | 'asking' | 'deleting'>('idle');
  const [problem, setProblem] = useState('');

  async function erase() {
    setStep('deleting'); setProblem('');
    const reply = await call('POST', '/account/delete', { confirm: true });
    if (!reply.ok) {
      setStep('asking');
      return setProblem(reply.kind === 'refused' ? reply.message : reply.kind === 'signed-out' ? 'You’re signed out. Sign in again to see what’s still there.' : 'No answer from Regulars, so it may not be deleted. Check your connection and try again.');
    }
    forgetRuns();
    await store?.clear();
    toast({ text: 'Everything was deleted.' });
    router.replace('/welcome');
  }

  // The records on screen would belong to someone else than the account being deleted.
  if (connection === 'other-owner') return <p className="text-ink-2">Another account is signed in on this device. Switch accounts first.</p>;
  if (data === 'offline') return <p className="text-ink-2">Deleting your account needs a connection.</p>;
  if (data === 'loading') return <div role="status" aria-label="Checking what’s stored"><Skeleton className="h-5 w-72 max-w-full" /><Skeleton className="mt-3 h-10 w-40" /></div>;
  if (data === 'failed') return <Unreachable retry={() => void load()}>Couldn’t check what’s stored. Check your connection.</Unreachable>;
  if (step === 'idle') {
    return (
      <>
        <p className="max-w-2xl text-ink-2">Removes your account and everything in it, and signs you out everywhere. You see what that is before it happens.</p>
        <Button kind="quiet" className="mt-3" onClick={() => setStep('asking')}>Delete everything</Button>
      </>
    );
  }
  const busy = step === 'deleting';
  return (
    <div className="max-w-2xl">
      <Notice title="Delete all of this for good?" actions={<>
        <Button kind="quiet" autoFocus disabled={busy} onClick={() => { setStep('idle'); setProblem(''); }}>Keep it all</Button>
        <Button kind="text" disabled={busy} onClick={() => void erase()}>{busy ? 'Deleting…' : 'Yes, delete everything'}</Button>
      </>}>
        <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
          {stored(data).map((line) => <li key={line}>{line}</li>)}
          {changes.length > 0 && <li>{many(changes.length, 'change')} on this device not sent yet</li>}
          <li className="wrap-anywhere">The account for {data.email}{data.businesses.length > 1 && `, with ${data.businesses.join(', ')}`}</li>
        </ul>
        <p className="mt-2">This can’t be undone. Copies in backups are gone within 30 days. Another device you used keeps its copy until you sign in on it again or clear its browser data. <a href="/api/account/export" download className="font-bold underline underline-offset-4">Download a copy first</a> if you may want it later.</p>
        {problem && <FieldError>{problem}</FieldError>}
      </Notice>
    </div>
  );
}
