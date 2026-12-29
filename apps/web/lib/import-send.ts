// Talking to the import endpoints. The file stays in this tab's memory, never in the phone's storage.
import type { ImportPreview, ImportRequest, ImportResult } from '@regulars/contracts';
import { call, type Reply } from './api.ts';
import type { Store } from './store.ts';

export type Choices = Omit<ImportRequest, 'content'>;
export type OpenImport = { vendorId: string; name: string; content: string; choices: Choices };

/** The import being worked on. Kept here so leaving the page and coming back does not lose it. */
let current: OpenImport | null = null;
export const keepImport = (next: OpenImport | null) => { current = next; };
export const keptImport = (vendorId: string) => (current?.vendorId === vendorId ? current : null);

export type Failure = { kind: 'unreachable' | 'signed-out' } | { kind: 'refused'; message: string; field?: string };

/** A big file on a weak signal needs far longer than an ordinary save. */
const TIMEOUT_MS = 180_000;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Sends what is still on this phone. The file is matched on the server, so it has to know every location, truck and stop. */
async function sendWaiting(store: Store): Promise<Failure | null> {
  for (let tries = 0; tries < 4; tries++) {
    await store.sync();
    const { connection, changes } = store.state;
    if (connection === 'signed-out' || connection === 'other-owner') return { kind: 'signed-out' };
    if (connection === 'unreachable') return { kind: 'unreachable' };
    if (connection === 'gone') return { kind: 'refused', message: 'These records are no longer on the server.' };
    // A deleted stop waits a few seconds for Undo, and everything after it waits too.
    const undoable = Math.max(0, ...changes.map((c) => (c.notBefore ?? 0) - Date.now()));
    if (undoable) { await wait(undoable + 50); continue; }
    if (changes.some((c) => c.kind !== 'stop' && c.method === 'create')) {
      return { kind: 'refused', message: 'A new location or truck on this device hasn’t been sent yet. Fix it first, then try again.' };
    }
    return null;
  }
  return { kind: 'unreachable' };
}

type Answer<T> = T extends 'commit' ? ImportResult : ImportPreview;

export async function sendImport<T extends 'preview' | 'commit'>(
  store: Store, action: T, { vendorId, content, choices }: OpenImport,
): Promise<{ ok: true; data: Answer<T> } | { ok: false; failure: Failure }> {
  const waiting = await sendWaiting(store);
  if (waiting) return { ok: false, failure: waiting };
  const reply: Reply<Answer<T>> = await call('POST', `/vendors/${vendorId}/imports/${action}`, { content, ...choices }, TIMEOUT_MS);
  if (reply.ok) return reply;
  if (reply.kind !== 'refused') return { ok: false, failure: { kind: reply.kind } };
  const [field, message] = Object.entries(reply.fields ?? {})[0] ?? [];
  return { ok: false, failure: { kind: 'refused', field, message: message ?? reply.message } };
}
