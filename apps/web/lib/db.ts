// Storage on this phone: the last server copy, the unsent changes and a few settings.
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { EMPTY, type Change, type NewChange, type Snapshot } from './records.ts';

export type Meta = {
  vendorId: string | null;
  /** Account the stored data belongs to. Null until the first sign-in. */
  ownerId: string | null;
  /** The "did you miss a day?" question: which gap it was asked about, and on what day. */
  askedGap: { after: string; on: string; done: boolean } | null;
};
export const NO_META: Meta = { vendorId: null, ownerId: null, askedGap: null };

interface Schema extends DBSchema {
  kv: { key: string; value: unknown };
  changes: { key: number; value: Omit<Change, 'seq'> & { seq?: number } };
}

export class Local {
  #db: Promise<IDBPDatabase<Schema>>;
  constructor(name = 'regulars') {
    this.#db = openDB<Schema>(name, 1, {
      upgrade(db) {
        db.createObjectStore('kv');
        db.createObjectStore('changes', { keyPath: 'seq', autoIncrement: true });
      },
    });
  }

  async load(): Promise<{ meta: Meta; snapshot: Snapshot; changes: Change[] }> {
    const tx = (await this.#db).transaction(['kv', 'changes']);
    const [meta, snapshot, changes] = await Promise.all([
      tx.objectStore('kv').get('meta'), tx.objectStore('kv').get('snapshot'), tx.objectStore('changes').getAll(),
    ]);
    return { meta: { ...NO_META, ...(meta as Meta | undefined) }, snapshot: (snapshot as Snapshot | undefined) ?? EMPTY, changes: changes as Change[] };
  }

  async setMeta(patch: Partial<Meta>) {
    const tx = (await this.#db).transaction('kv', 'readwrite');
    const next = { ...NO_META, ...((await tx.store.get('meta')) as Meta | undefined), ...patch };
    await tx.store.put(next, 'meta');
    await tx.done;
  }

  /** Stored together or not at all. Returns the order numbers given. */
  async add(changes: NewChange[]): Promise<number[]> {
    const tx = (await this.#db).transaction('changes', 'readwrite');
    const at = new Date().toISOString();
    const keys = await Promise.all(changes.map((change) => tx.store.add({ ...change, at })));
    await tx.done;
    return keys;
  }

  async replace(change: Change) { await (await this.#db).put('changes', change); }

  /** Like replace, for a change that is still there. A cleared device gets nothing back. */
  async amend(change: Change) {
    const tx = (await this.#db).transaction('changes', 'readwrite');
    if (await tx.store.get(change.seq)) await tx.store.put(change);
    await tx.done;
  }

  /** True when the change was still waiting, so removing it is a full undo. */
  async take(seq: number): Promise<boolean> {
    const tx = (await this.#db).transaction('changes', 'readwrite');
    const found = await tx.store.get(seq);
    if (found) await tx.store.delete(seq);
    await tx.done;
    return Boolean(found);
  }

  async removeFor(id: string) {
    const tx = (await this.#db).transaction('changes', 'readwrite');
    for (const change of await tx.store.getAll()) if (change.id === id) await tx.store.delete(change.seq!);
    await tx.done;
  }

  // An answer from the server can arrive after the device was cleared (signing out, deleting everything).
  // These three write it only while the device still holds that vendor, checked in the same step.

  /** The server accepted a change: drop it and keep the server's record, in one step. */
  async settle(vendorId: string, seq: number, update: (snapshot: Snapshot) => Snapshot) {
    const tx = (await this.#db).transaction(['kv', 'changes'], 'readwrite');
    const kv = tx.objectStore('kv');
    if (((await kv.get('meta')) as Meta | undefined)?.vendorId === vendorId) {
      const snapshot = ((await kv.get('snapshot')) as Snapshot | undefined) ?? EMPTY;
      await kv.put(update(snapshot), 'snapshot');
    }
    await tx.objectStore('changes').delete(seq);
    await tx.done;
  }

  async setSnapshot(vendorId: string, snapshot: Snapshot) {
    const tx = (await this.#db).transaction('kv', 'readwrite');
    if (((await tx.store.get('meta')) as Meta | undefined)?.vendorId === vendorId) await tx.store.put(snapshot, 'snapshot');
    await tx.done;
  }

  async setOwner(vendorId: string, ownerId: string) {
    const tx = (await this.#db).transaction('kv', 'readwrite');
    const meta = (await tx.store.get('meta')) as Meta | undefined;
    if (meta?.vendorId === vendorId) await tx.store.put({ ...meta, ownerId }, 'meta');
    await tx.done;
  }

  async clear() {
    const tx = (await this.#db).transaction(['kv', 'changes'], 'readwrite');
    await Promise.all([tx.objectStore('kv').clear(), tx.objectStore('changes').clear()]);
    await tx.done;
  }
}
