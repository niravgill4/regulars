'use client';
import { useRouter } from 'next/navigation';
import { plural } from '@/lib/words';
import { useOnline, useRegulars, useStore } from './store-provider';
import { Button, Notice } from './ui';

/** Says what is still on this device and why. Silent when everything is sent. */
export function SyncNotice() {
  const { connection, changes, pulledAt, stops } = useRegulars();
  const online = useOnline();
  const store = useStore();
  const router = useRouter();
  const refused = changes.filter((c) => c.problem);
  // A delete that can still be undone is not news.
  const waiting = changes.filter((c) => !c.problem && !(c.notBefore && c.notBefore > Date.now())).length;
  const waitingText = waiting ? ` ${plural(waiting, 'change')} on this device will be sent then.` : '';

  let notice: React.ReactNode = null;
  if (connection === 'signed-out') {
    notice = <Notice title="You’re signed out." actions={<Button onClick={() => router.push('/welcome')}>Sign in</Button>}>You can keep logging.{waitingText.replace('then', 'after you sign in')}</Notice>;
  } else if (connection === 'other-owner') {
    notice = <Notice title="Another account is signed in on this device." actions={<Button onClick={() => router.push('/welcome')}>Switch account</Button>}>These stops belong to a different account, so nothing is being sent.</Notice>;
  } else if (connection === 'gone') {
    notice = (
      <Notice title="These records are no longer on the server." actions={<Button kind="quiet" onClick={async () => { await store?.clear(); router.replace('/welcome'); }}>Clear this device and start again</Button>}>
        They may have been deleted from another device. What you see here is the copy on this device.
      </Notice>
    );
  } else if (!online && (waiting || !pulledAt)) {
    notice = <Notice title="You’re offline.">{waiting ? `Saved on this device, will sync when online. ${plural(waiting, 'change')} waiting.` : 'Your stops will show here once you’re back online.'}</Notice>;
  } else if (connection === 'unreachable' && (waiting || !pulledAt)) {
    notice = (
      <Notice title="Can’t reach Regulars right now." actions={<Button kind="quiet" onClick={() => void store?.sync({ pull: true })}>Try again</Button>}>
        {waiting ? `Your work is safe on this device. ${plural(waiting, 'change')} waiting to be sent.` : 'Your stops couldn’t be loaded yet.'}
      </Notice>
    );
  }

  const badStops = new Set(refused.filter((c) => c.kind === 'stop').map((c) => c.id));
  const other = refused.find((c) => c.kind !== 'stop');
  return (
    <div className="space-y-3 empty:hidden">
      {notice}
      {badStops.size > 0 && stops.some((s) => badStops.has(s.id)) && (
        <Notice title={`${plural(badStops.size, 'stop')} couldn’t be sent.`} actions={<Button kind="quiet" onClick={() => router.push('/sales')}>See stops</Button>} />
      )}
      {other && (
        <Notice title={`A change to your ${other.kind === 'vendor' ? 'truck details' : other.kind} couldn’t be sent.`}
          actions={<Button kind="quiet" onClick={() => void store?.discard(other.id)}>Drop this change</Button>}>
          {Object.values(other.problem?.fields ?? {})[0] ?? other.problem?.message}
        </Notice>
      )}
    </div>
  );
}
