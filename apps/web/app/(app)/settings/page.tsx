'use client';
import { FileUp, Pencil, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { stroke } from '@regulars/design';
import { DeleteEverything, ExportData, PrivacySwitches, useAccountData } from '@/components/account-data';
import { CardVisits } from '@/components/card-visits';
import { Page } from '@/components/page';
import { useSheets } from '@/components/sheets';
import { useLoaded, useRegulars, useStore } from '@/components/store-provider';
import { useToast } from '@/components/toast';
import { TruckSheet } from '@/components/truck-sheet';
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
  const [editing, setEditing] = useState(false);
  const account = useAccountData();
  const loaded = useLoaded();
  if (loaded === 'none') return <Page title="Settings" />;
  if (loaded !== 'ready' || !vendor) return <div role="status" aria-label="Loading settings" className="px-4 pt-4 md:px-7"><h1 className="text-title leading-tight">Settings</h1><Skeleton className="mt-8 h-6 w-48" /><Skeleton className="mt-4 h-18 w-full" /></div>;

  async function signOut(force = false) {
    if (changes.length && !force) return setAsking(true);
    const result = await auth.signOut();
    if (result.state === 'unreachable') return toast({ text: 'Couldn’t sign out while offline. Try again when you’re online.' });
    await store?.clear();
    router.replace('/welcome');
  }

  return (
    <Page title="Settings">
      <div className="mt-5 max-w-5xl divide-y divide-line border-t border-line md:mt-7">
      <Group id="truck" title="Your truck">
        <ul className="mt-2">{trucks.map((t) => <li key={t.id} className="wrap-break-word"><b>{t.name}</b>{t.capacity_per_hour !== null && <span className="text-ink-2">, up to {plural(t.capacity_per_hour, 'order')} an hour</span>}</li>)}</ul>
        <p className="text-ink-2">{vendor.timezone.replaceAll('_', ' ')}, {vendor.currency}</p>
        <Button kind="quiet" className="mt-4" onClick={() => setEditing(true)}><Pencil aria-hidden size={17} strokeWidth={stroke} />{trucks.length > 1 ? 'Edit trucks' : 'Edit truck'}</Button>
      </Group>
      <Group id="places" title="Locations">
        {locations.length === 0 ? <p className="mt-2 text-ink-2">None yet. Add the places you park.</p> : (
          <ul className="mt-2 divide-y divide-line border-y border-line">
            {locations.map((l) => {
              const count = stops.filter((s) => s.location_id === l.id).length;
              return (
                <li key={l.id}>
                  <button type="button" onClick={() => sheets.location(l.id)} className="flex min-h-14 w-full items-center justify-between gap-4 py-2.5 text-left hover:bg-wash">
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
      </Group>
      <Group id="data" title="Data">
        <p className="mt-2 text-ink-2">Add past stops from a sales export or your own log. You see what’s in the file before anything is added.</p>
        <Button kind="quiet" className="mt-3" onClick={() => router.push('/import?from=settings')}><FileUp aria-hidden size={20} strokeWidth={stroke} />Import sales</Button>
        <ExportData account={account} />
      </Group>
      <Group id="privacy" title="Privacy">
        <PrivacySwitches />
        <CardVisits vendor={vendor} />
        <p className="mt-8 max-w-2xl text-small text-ink-3">Nothing is sold. Besides the two above, the map’s server sees which area you look at, and finding an address sends what you typed to OpenStreetMap.</p>
      </Group>
      <Group id="account" title="Account">
        {typeof account.data !== 'string' && <p className="mb-3 wrap-anywhere">Signed in as <b>{account.data.email}</b></p>}
        {asking ? (
          <div className="mt-3"><Notice title={`${plural(changes.length, 'change')} on this device ${changes.length === 1 ? 'hasn’t' : 'haven’t'} been sent.`}
            actions={<><Button kind="quiet" onClick={() => setAsking(false)}>Stay signed in</Button><Button kind="text" onClick={() => void signOut(true)}>Sign out and lose {changes.length === 1 ? 'it' : 'them'}</Button></>}>Signing out clears this device.</Notice></div>
        ) : <Button kind="quiet" className="mt-3" onClick={() => void signOut()}>Sign out</Button>}
      </Group>
      <Group id="delete" title="Delete everything"><DeleteEverything account={account} /></Group>
      </div>
      <p className="mt-8 text-small text-ink-3">Weather data by Open-Meteo.com. Map by OpenFreeMap and OpenMapTiles, from OpenStreetMap data. Address search by OpenStreetMap contributors.</p>
      {editing && <TruckSheet vendor={vendor} trucks={trucks} onClose={() => setEditing(false)} />}
    </Page>
  );
}

/** A name at the left and what belongs to it at the right. */
const Group = ({ id, title, children }: { id: string; title: string; children: React.ReactNode }) => (
  <section aria-labelledby={id} className="grid gap-x-10 py-7 md:grid-cols-[12rem_minmax(0,1fr)]"><h2 id={id} className="text-lead max-md:mb-1">{title}</h2><div className="[&>:first-child]:mt-0">{children}</div></section>
);
