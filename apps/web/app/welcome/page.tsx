'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ArrivalSteps, useArrive } from '@/components/arrive';
import { Front } from '@/components/front';
import { useOnline, useRegulars } from '@/components/store-provider';
import { Button, Field } from '@/components/ui';
import { auth } from '@/lib/auth';

export default function Welcome() {
  const { ready, meta } = useRegulars();
  const online = useOnline();
  const router = useRouter();
  const arrive = useArrive();
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [step, setStep] = useState<'email' | 'sending' | 'sent'>('email');

  // Someone already signed in, or offline with a truck on this device, goes straight to it.
  const { vendorId, ownerId } = meta;
  useEffect(() => {
    if (ready !== true || !vendorId) return;
    let here = true;
    void auth.session().then((session) => {
      if (here && (session.state === 'unreachable' || (session.state === 'signed-in' && (!ownerId || session.owner.id === ownerId)))) router.replace('/');
    });
    return () => { here = false; };
  }, [ready, vendorId, ownerId, router]);

  async function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const typed = String(new FormData(event.currentTarget).get('email')).trim();
    setEmail(typed);
    if (!/^\S+@\S+\.\S+$/.test(typed)) return setError('Enter your email, like name@example.com.');
    setError('');
    setStep('sending');
    const result = await auth.requestLink(typed);
    if (result.state === 'ok') return setStep('sent');
    setStep('email');
    setError(result.state === 'refused' ? result.message : online ? 'Couldn’t reach Regulars. Try again in a minute.' : 'You’re offline. Connect to get your link.');
  }

  return (
    <Front>
        {arrive.arrival.step !== 'idle' && arrive.arrival.step !== 'busy' ? <ArrivalSteps {...arrive} />
          : step === 'sent' ? (
            <div role="status">
              <h1 className="text-title">Check your email</h1>
              <p className="mt-3">We sent a link to <b className="wrap-break-word">{email}</b>. Open it on this device to sign in.</p>
              <Button kind="text" className="mt-4" onClick={() => setStep('email')}>Use a different email</Button>
            </div>
          ) : (
            <>
              <h1 className="text-title leading-tight md:text-figure">See what your route change would do to your regulars before you make it.</h1>
              <p className="mt-3 text-ink-2">Enter your email and we’ll send a link to sign in. New here? The same link sets up your truck.</p>
              {/* The browser keeps the text, so an address typed or filled in before the page's code arrives isn't wiped. */}
              <form noValidate onSubmit={send} className="mt-8 space-y-4">
                <Field label="Email" error={error}>{(p) => <input {...p} type="email" name="email" autoComplete="email" inputMode="email" className="field" defaultValue={email} />}</Field>
                <Button type="submit" wide disabled={step === 'sending'}>{step === 'sending' ? 'Sending…' : 'Send me a link'}</Button>
              </form>
            </>
          )}
    </Front>
  );
}
