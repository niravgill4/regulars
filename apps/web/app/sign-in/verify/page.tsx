'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ArrivalSteps, useArrive } from '@/components/arrive';
import { useRegulars } from '@/components/store-provider';
import { Button, buttonClass, FieldError } from '@/components/ui';
import { auth } from '@/lib/auth';

/** Where the emailed link lands. It waits for a tap, because mail scanners open links too. */
export default function Verify() {
  const { ready } = useRegulars();
  const arrive = useArrive();
  const [token, setToken] = useState<string | null>(null);
  const [state, setState] = useState<'ready' | 'busy' | 'refused' | 'unreachable'>('ready');
  const read = useRef(false);
  useEffect(() => {
    if (read.current) return;
    read.current = true;
    const found = new URLSearchParams(window.location.hash.slice(1)).get('token');
    if (!found) return setState('refused');
    setToken(found);
    // Keep the one-time code out of the address bar and history.
    window.history.replaceState(window.history.state, '', window.location.pathname);
  }, []);

  async function signIn() {
    if (!token) return;
    setState('busy');
    const result = await auth.verify(token);
    if (result.state === 'ok') return arrive.arrive();
    setState(result.state === 'unreachable' ? 'unreachable' : 'refused');
  }

  const step = arrive.arrival.step;
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col px-5 pt-[calc(2rem+env(safe-area-inset-top))] pb-10">
      <p className="text-lead font-bold">Regulars</p>
      <div className="mt-[14vh]">
        {step !== 'idle' && step !== 'busy' ? <ArrivalSteps {...arrive} />
          : state === 'refused' ? (
            <>
              <h1 className="text-title">This link no longer works</h1>
              <p className="mt-3">Links work once and expire after a short while.</p>
              <Link href="/welcome" className={`${buttonClass('primary', true)} mt-6`}>Get a new link</Link>
            </>
          ) : (
            <>
              <h1 className="text-title">Sign in to Regulars</h1>
              {state === 'unreachable' && <FieldError>Couldn’t reach Regulars. Check your signal and try again.</FieldError>}
              <Button wide className="mt-6" disabled={ready !== true || !token || state === 'busy'} onClick={signIn}>{state === 'busy' ? 'Signing in…' : 'Sign in'}</Button>
            </>
          )}
      </div>
    </main>
  );
}
