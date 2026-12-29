'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ArrivalSteps, useArrive } from '@/components/arrive';
import { useOnline, useRegulars } from '@/components/store-provider';
import { Button, Field } from '@/components/ui';
import { auth } from '@/lib/auth';

export default function Welcome() {
  const { ready, meta, connection } = useRegulars();
  const online = useOnline();
  const router = useRouter();
  const arrive = useArrive();
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [step, setStep] = useState<'email' | 'sending' | 'sent' | 'not-connected'>('email');

  const settled = ready === true && Boolean(meta.vendorId) && connection !== 'signed-out' && connection !== 'other-owner';
  useEffect(() => { if (settled && arrive.arrival.step === 'idle') router.replace('/'); }, [settled, router, arrive.arrival.step]);

  async function send(event?: React.FormEvent) {
    event?.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Enter your email, like name@example.com.');
    setError('');
    setStep('sending');
    const result = await auth.requestLink(email.trim());
    if (result.state === 'ok') return setStep('sent');
    if (result.state === 'not-connected') return setStep('not-connected');
    setStep('email');
    setError(result.state === 'refused' ? result.message : online ? 'Couldn’t reach Regulars. Try again in a minute.' : 'You’re offline. Connect to get your link.');
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col px-5 pt-[calc(2rem+env(safe-area-inset-top))] pb-10">
      <p className="text-lead font-bold">Regulars</p>
      <div className="mt-[14vh]">
        {arrive.arrival.step !== 'idle' && arrive.arrival.step !== 'busy' ? <ArrivalSteps {...arrive} />
          : step === 'sent' ? (
            <div role="status">
              <h1 className="text-title">Check your email</h1>
              <p className="mt-3">We sent a link to <b className="wrap-break-word">{email.trim()}</b>. Open it on this device to sign in.</p>
              <Button kind="text" className="mt-4" onClick={() => setStep('email')}>Use a different email</Button>
            </div>
          ) : step === 'not-connected' ? (
            <div role="status">
              <h1 className="text-title">No email needed yet</h1>
              <p className="mt-3">Sign-in isn’t connected in this version, so no link was sent. Regulars only runs on this computer for now, and you can go straight in.</p>
              <Button wide className="mt-6" disabled={arrive.arrival.step === 'busy'} onClick={() => void arrive.arrive()}>Continue</Button>
            </div>
          ) : (
            <>
              <h1 className="text-title leading-tight">See what your route change would do to your regulars before you make it.</h1>
              <form noValidate onSubmit={send} className="mt-8 space-y-4">
                <Field label="Email" error={error}>{(p) => <input {...p} type="email" autoComplete="email" inputMode="email" className="field" value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
                <Button type="submit" wide disabled={step === 'sending'}>{step === 'sending' ? 'Sending…' : 'Send me a link'}</Button>
              </form>
            </>
          )}
      </div>
    </main>
  );
}
