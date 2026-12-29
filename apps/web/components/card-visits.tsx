'use client';
import { useCallback, useEffect, useState } from 'react';
import type { CardData, Vendor } from '@regulars/contracts';
import { call } from '@/lib/api';
import { formatDate } from '@/lib/dates';
import { formatCount, formatMoney } from '@/lib/money';
import { useOnline } from './store-provider';
import { useToast } from './toast';
import { Button, FieldError, Notice, Skeleton } from './ui';

/** What is kept from card sales, shown as it is stored, with a way to delete it. Never saved on this phone. */
export function CardVisits({ vendor }: { vendor: Vendor }) {
  const [data, setData] = useState<CardData | 'loading' | 'failed'>('loading');
  const [step, setStep] = useState<'idle' | 'asking' | 'deleting' | 'failed'>('idle');
  const online = useOnline();
  const toast = useToast();
  const path = `/vendors/${vendor.id}/card-visits`;
  const load = useCallback(async () => {
    setData('loading');
    const reply = await call<CardData>('GET', path);
    setData(reply.ok ? reply.data : 'failed');
  }, [path]);
  useEffect(() => { if (online) void load(); }, [online, load]);

  async function remove() {
    setStep('deleting');
    const reply = await call('DELETE', path);
    if (!reply.ok) return setStep('failed');
    setStep('idle');
    toast({ text: 'Card visits deleted.' });
    void load();
  }

  const day = (at: string) => formatDate(at.slice(0, 10), { month: 'short', day: 'numeric', year: 'numeric' });
  let content: React.ReactNode;
  if (data === 'loading' && online) content = <div role="status" aria-label="Loading card visits"><Skeleton className="mt-3 h-5 w-64 max-w-full" /><Skeleton className="mt-3 h-14 w-full" /></div>;
  else if (typeof data === 'string') {
    content = online
      ? <div className="mt-2"><FieldError>Couldn’t load what’s kept. Check your signal.</FieldError><Button kind="quiet" className="mt-3" onClick={() => void load()}>Try again</Button></div>
      : <p className="mt-1 text-ink-2">You’re offline. What’s kept will show here once you’re back online.</p>;
  } else if (!data.visits) content = <p className="mt-1 text-ink-2">Nothing kept. You can choose to keep card visits when you import a file that has the last 4 digits.</p>;
  else {
    content = (
      <>
        <p className="mt-1 text-ink-2">
          {formatCount(data.visits)} card {data.visits === 1 ? 'sale' : 'sales'} with {formatCount(data.distinct)} different {data.distinct === 1 ? 'code' : 'codes'}
          {data.from && data.to && `, from ${day(data.from)} to ${day(data.to)}`}. Two people can share a code, so this is a rough guide to repeat visits.
        </p>
        <p className="mt-4 font-bold">The newest {data.sample.length === 1 ? 'one' : data.sample.length}, exactly as stored</p>
        <ul className="mt-2 divide-y divide-line border-y border-line">
          {data.sample.map((row, i) => (
            <li key={i} className="py-3">
              <span className="flex justify-between gap-4"><span className="num tracking-normal wrap-anywhere">{row.timestamp}</span><span className="num shrink-0 font-bold">{formatMoney(row.amount_cents, vendor.currency)}</span></span>
              <span className="block text-small wrap-anywhere text-ink-2">Code {row.customer_key}</span>
            </li>
          ))}
        </ul>
        {step === 'idle' ? <Button kind="quiet" className="mt-4" disabled={!online} onClick={() => setStep('asking')}>Delete card visits</Button> : (
          <div className="mt-4">
            <Notice title={`Delete ${data.visits === 1 ? 'the card visit' : `all ${formatCount(data.visits)} card visits`}?`}
              actions={<>
                <Button kind="quiet" disabled={step === 'deleting'} onClick={() => setStep('idle')}>Keep them</Button>
                <Button kind="text" disabled={step === 'deleting'} onClick={() => void remove()}>{step === 'deleting' ? 'Deleting…' : 'Delete them'}</Button>
              </>}>
              The times, amounts and codes are erased for good. Your stops and sales stay. To get them back you would have to import the files again.
              {step === 'failed' && <FieldError>Couldn’t delete them. Check your signal and try again.</FieldError>}
            </Notice>
          </div>
        )}
      </>
    );
  }
  return <div className="mt-8"><h3 className="font-bold">Card visits</h3>{content}</div>;
}
