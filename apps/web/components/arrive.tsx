'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { Vendor } from '@regulars/contracts';
import { call } from '@/lib/api';
import { auth } from '@/lib/auth';
import { plural } from '@/lib/words';
import { useStore } from './store-provider';
import { Button, FieldError } from './ui';

export type Arrival = { step: 'idle' } | { step: 'busy' } | { step: 'error' } | { step: 'choose'; vendors: Vendor[] } | { step: 'other-owner'; unsent: number };

/** After sign-in: open the owner's truck, let them pick one, or start setup. */
export function useArrive() {
  const store = useStore();
  const router = useRouter();
  const [arrival, setArrival] = useState<Arrival>({ step: 'idle' });

  async function open(vendorId: string) {
    await store!.setMeta({ vendorId });
    void store!.sync({ pull: true });
    router.replace('/');
  }
  async function arrive({ dropUnsent = false } = {}) {
    if (!store) return;
    setArrival({ step: 'busy' });
    const session = await auth.session();
    if (session.state === 'unreachable' || session.state === 'signed-out') return setArrival({ step: 'error' });
    const { meta, changes } = store.state;
    if (session.state === 'signed-in') {
      if (meta.ownerId && meta.ownerId !== session.owner.id) {
        if (changes.length && !dropUnsent) return setArrival({ step: 'other-owner', unsent: changes.length });
        await store.clear();
      }
      await store.setMeta({ ownerId: session.owner.id });
    }
    if (store.state.meta.vendorId) return open(store.state.meta.vendorId);
    const reply = await call<{ items: Vendor[] }>('GET', '/vendors');
    if (!reply.ok) return setArrival({ step: 'error' });
    const vendors = reply.data.items;
    if (!vendors.length) return router.replace('/setup');
    if (vendors.length === 1 && session.state === 'signed-in') return open(vendors[0]!.id);
    setArrival({ step: 'choose', vendors });
  }
  return { arrival, arrive, open, setUpNew: () => router.replace('/setup') };
}

export function ArrivalSteps({ arrival, arrive, open, setUpNew }: ReturnType<typeof useArrive>) {
  if (arrival.step === 'error') return <div><FieldError>Couldn’t reach Regulars. Check your signal.</FieldError><Button className="mt-4" onClick={() => void arrive()}>Try again</Button></div>;
  if (arrival.step === 'other-owner') {
    return (
      <div>
        <h1 className="text-title">This phone has someone else’s stops</h1>
        <p className="mt-3">{plural(arrival.unsent, 'change')} from another account {arrival.unsent === 1 ? 'was' : 'were'} never sent. Sign in with that account to send {arrival.unsent === 1 ? 'it' : 'them'}.</p>
        <Button kind="quiet" wide className="mt-6" onClick={() => void arrive({ dropUnsent: true })}>Delete {arrival.unsent === 1 ? 'it' : 'them'} and continue</Button>
      </div>
    );
  }
  if (arrival.step === 'choose') {
    return (
      <div>
        <h1 className="text-title">Which truck?</h1>
        <ul className="mt-5 divide-y divide-line border-y border-line">
          {arrival.vendors.map((v) => <li key={v.id}><button type="button" onClick={() => void open(v.id)} className="min-h-15 w-full py-3 text-left font-bold active:bg-wash">{v.name}</button></li>)}
        </ul>
        <Button kind="quiet" wide className="mt-6" onClick={setUpNew}>Set up a new truck</Button>
      </div>
    );
  }
  return null;
}
