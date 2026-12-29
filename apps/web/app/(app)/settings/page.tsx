'use client';
import { FileUp, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { stroke } from '@regulars/design';
import { CardVisits } from '@/components/card-visits';
import { useSheets } from '@/components/sheets';
import { useLoaded, useRegulars, useStore } from '@/components/store-provider';
import { useToast } from '@/components/toast';
import { Button, Notice, Skeleton } from '@/components/ui';
import { auth } from '@/lib/auth';
import { formatTime } from '@/lib/dates';
import { LOCATION_TYPES, plural } from '@/lib/words';

export default function Settings() {
  const { vendor, trucks, locations, stops, changes } = useRegulars();
  const store = useStore();
  const sheets = useSheets();
  const toast = useToast();
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const loaded = useLoaded();
  if (loaded === 'none') return <h1 className="text-title">Settings</h1>;
  if (loaded !== 'ready' || !vendor) return <div role="status" aria-label="Loading settings"><h1 className="text-title">Settings</h1><Skeleton className="mt-8 h-6 w-48" /><Skeleton className="mt-4 h-18 w-full" /></div>;

  async function signOut(force = false) {
    if (changes.length && !force) return setAsking(true);
    const result = await auth.signOut();
    if (result.state === 'unreachable') return toast({ text: 'Couldn’t sign out while offline. Try again when you’re online.' });
    await store?.clear();
    router.replace('/welcome');
  }

  return (
    <div className="max-w-2xl space-y-10">
      <h1 className="text-title">Settings</h1>
      <section aria-labelledby="truck">
        <h2 id="truck" className="text-lead">Your truck</h2>
        <ul className="mt-2">{trucks.map((t) => <li key={t.id}>{t.name}</li>)}</ul>
        <p className="text-ink-2">{vendor.timezone.replaceAll('_', ' ')}, {vendor.currency}</p>
      </section>
      <section aria-labelledby="places">
        <h2 id="places" className="text-lead">Locations</h2>
        {locations.length === 0 ? <p className="mt-2 text-ink-2">None yet. Add the places you park.</p> : (
          <ul className="mt-2 divide-y divide-line border-y border-line">
            {locations.map((l) => {
              const count = stops.filter((s) => s.location_id === l.id).length;
              return (
                <li key={l.id}>
                  <button type="button" onClick={() => sheets.location(l.id)} className="flex min-h-18 w-full items-center justify-between gap-4 py-3 text-left active:bg-wash">
                    <span className="min-w-0"><span className="block font-bold wrap-break-word">{l.name}</span>
                      <span className="block text-small text-ink-2">{LOCATION_TYPES[l.type]}{l.typical_start && l.typical_end && `, ${formatTime(l.typical_start)} to ${formatTime(l.typical_end)}`}</span></span>
                    <span className="num shrink-0 text-small tracking-normal text-ink-2">{plural(count, 'stop')}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <Button kind="quiet" className="mt-4" onClick={() => sheets.location()}><Plus aria-hidden size={20} strokeWidth={stroke} />Add a location</Button>
      </section>
      <section aria-labelledby="data">
        <h2 id="data" className="text-lead">Data</h2>
        <p className="mt-2 text-ink-2">Add past stops from a sales export or your own log. You see what’s in the file before anything is added.</p>
        <Button kind="quiet" className="mt-3" onClick={() => router.push('/import')}><FileUp aria-hidden size={20} strokeWidth={stroke} />Import sales</Button>
        <CardVisits vendor={vendor} />
      </section>
      <section aria-labelledby="account">
        <h2 id="account" className="text-lead">Account</h2>
        {asking ? (
          <div className="mt-3"><Notice title={`${plural(changes.length, 'change')} on this phone ${changes.length === 1 ? 'hasn’t' : 'haven’t'} been sent.`}
            actions={<><Button kind="quiet" onClick={() => setAsking(false)}>Stay signed in</Button><Button kind="text" onClick={() => void signOut(true)}>Sign out and lose {changes.length === 1 ? 'it' : 'them'}</Button></>}>Signing out clears this phone.</Notice></div>
        ) : <Button kind="quiet" className="mt-3" onClick={() => void signOut()}>Sign out</Button>}
      </section>
      <p className="text-small text-ink-2">Weather data by Open-Meteo.com. Address search by OpenStreetMap contributors.</p>
    </div>
  );
}
