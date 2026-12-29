// Local-first store. Every save lands on this phone first; sync() sends it when it can.
import type { Location, LocationCreate, Stop, StopCreate, Truck, TruckCreate, Vendor, VendorCreate, VendorPatch } from '@regulars/contracts';
import { call, type Reply } from './api.ts';
import { auth, type AuthClient } from './auth.ts';
import { Local, NO_META, type Meta } from './db.ts';
import { absorb, applyChanges, EMPTY, nextToSend, type Change, type NewChange, type Snapshot, type View } from './records.ts';

/**
 * 'gone': the server answers, but this truck's records are no longer there.
 * 'other-owner': someone else is signed in on this phone, so nothing here is sent.
 */
export type Connection = 'idle' | 'syncing' | 'unreachable' | 'signed-out' | 'gone' | 'other-owner';
export type State = View & {
  /** 'failed' means this browser would not open its storage. */
  ready: boolean | 'failed';
  meta: Meta;
  changes: Change[];
  pulledAt: string | null;
  connection: Connection;
};
export const INITIAL: State = {
  ready: false, meta: NO_META, changes: [], pulledAt: null, connection: 'idle', vendor: null, trucks: [], locations: [], stops: [],
};

/** How long the undo message stays up. The delete itself waits a little longer. */
export const UNDO_MS = 6000;
const RETRY_MS = 15_000;
type Send = typeof call;
export type StopEdit = Partial<Omit<StopCreate, 'id'>>;

export class Store {
  state: State = INITIAL;
  #snapshot: Snapshot = EMPTY;
  #listeners = new Set<() => void>();
  #timer: ReturnType<typeof setTimeout> | undefined;
  #running: Promise<void> | null = null;
  #again = false;
  #wantPull = false;
  #deleted = new Map<string, Stop>();
  #channel: BroadcastChannel | null;

  constructor(readonly local = new Local(), readonly send: Send = call, readonly session: AuthClient['session'] = auth.session) {
    this.#channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('regulars');
    if (this.#channel) this.#channel.onmessage = () => void this.reload();
  }

  subscribe = (fn: () => void) => { this.#listeners.add(fn); return () => { this.#listeners.delete(fn); }; };
  #set(patch: Partial<State>) { this.state = { ...this.state, ...patch }; for (const fn of this.#listeners) fn(); }

  async reload() {
    try {
      const { meta, snapshot, changes } = await this.local.load();
      this.#snapshot = snapshot;
      this.#set({ ready: true, meta, changes, pulledAt: snapshot.pulledAt, ...applyChanges(snapshot, changes) });
    } catch {
      this.#set({ ready: 'failed' });
    }
  }

  async #changed() { await this.reload(); this.#channel?.postMessage(0); }

  async setMeta(patch: Partial<Meta>) { await this.local.setMeta(patch); await this.#changed(); }

  async #enqueue(...changes: NewChange[]) {
    const keys = await this.local.add(changes);
    await this.#changed();
    void this.sync();
    return keys;
  }

  async createVendor(vendor: VendorCreate, trucks: TruckCreate[]) {
    await this.local.setMeta({ vendorId: vendor.id });
    await this.#enqueue(
      { kind: 'vendor', method: 'create', id: vendor.id, body: vendor },
      ...trucks.map((t): NewChange => ({ kind: 'truck', method: 'create', id: t.id, body: t })),
    );
  }

  async saveLocation(id: string | null, body: Omit<LocationCreate, 'id'>): Promise<string> {
    if (id) await this.#edit('location', id, body);
    else {
      id = crypto.randomUUID();
      await this.#enqueue({ kind: 'location', method: 'create', id, body: { id, ...body } });
    }
    return id;
  }

  async saveTruck(id: string, isNew: boolean, body: Omit<TruckCreate, 'id'>) {
    if (isNew) await this.#enqueue({ kind: 'truck', method: 'create', id, body: { id, ...body } }); else await this.#edit('truck', id, body);
  }
  async saveVendor(patch: VendorPatch) { if (this.state.vendor) await this.#edit('vendor', this.state.vendor.id, patch); }

  async createStop(body: Omit<StopCreate, 'id'>): Promise<string> {
    const id = crypto.randomUUID();
    await this.#enqueue({ kind: 'stop', method: 'create', id, body: { id, ...body } });
    return id;
  }

  updateStop(id: string, patch: StopEdit) { return this.#edit('stop', id, patch); }

  /** A change the server refused was never applied, so an edit corrects it in place. Otherwise the edit is sent as its own change. */
  async #edit(kind: Change['kind'], id: string, patch: object) {
    const refused = this.state.changes.find((c) => c.id === id && c.problem && c.method !== 'delete');
    if (!refused) { await this.#enqueue({ kind, method: 'patch', id, body: { ...patch } }); return; }
    const { problem: _, ...rest } = refused;
    await this.local.replace({ ...rest, body: { ...refused.body, ...patch } });
    await this.#changed();
    void this.sync();
  }

  /** Returns a function that brings the stop back. */
  async deleteStop(id: string): Promise<() => Promise<void>> {
    const refused = this.state.changes.some((c) => c.id === id && c.problem);
    const dropped = refused ? this.state.changes.filter((c) => c.id === id) : [];
    if (refused) await this.local.removeFor(id);
    // A stop the server never accepted only lives here, so there is nothing to send.
    const seq = dropped.some((c) => c.method === 'create') ? null
      : (await this.#enqueue({ kind: 'stop', method: 'delete', id, notBefore: Date.now() + UNDO_MS + 2000 }))[0]!;
    if (seq === null) await this.#changed();
    return async () => {
      if (seq !== null && !(await this.local.take(seq))) return this.#putBack(id);
      for (const change of dropped) await this.local.replace(change);
      await this.#changed();
      void this.sync();
    };
  }

  /** The delete was already sent: send the stop again as it was. */
  async #putBack(id: string) {
    const stop = this.#deleted.get(id);
    if (!stop) return;
    const { vendor_id: _v, utc_offset: _u, created_at: _c, updated_at: _d, weather, ...body } = stop;
    const { source: _s, ...values } = weather;
    await this.#enqueue({ kind: 'stop', method: 'create', id, body: { ...body, ...(weather.source ? { weather: values } : {}) } });
  }

  /** Give up on the unsent changes to one record and go back to the server's copy. */
  async discard(id: string) {
    await this.local.removeFor(id);
    await this.#changed();
    void this.sync({ pull: true });
  }

  async clear() {
    await this.local.clear();
    this.#set({ connection: 'idle' });
    await this.#changed();
  }

  /** Send what is waiting, in order, then fetch the server's copy when asked or when there is none yet. */
  sync({ pull = false } = {}): Promise<void> {
    this.#wantPull ||= pull;
    if (this.#running) { this.#again = true; return this.#running; }
    clearTimeout(this.#timer);
    const run = async () => {
      do { this.#again = false; await this.#sync(); } while (this.#again);
    };
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    // One tab sends at a time.
    this.#running = Promise.resolve(locks ? locks.request('regulars-sync', run) : run())
      .catch(() => this.#set({ connection: 'unreachable' }))
      .finally(() => { this.#running = null; });
    return this.#running;
  }

  #retryIn(ms: number) { clearTimeout(this.#timer); this.#timer = setTimeout(() => void this.sync(), ms); }

  async #sync() {
    const pull = this.#wantPull;
    this.#wantPull = false;
    await this.reload();
    const { vendorId } = this.state.meta;
    if (this.state.ready !== true || !vendorId) return;
    if (this.state.changes.length || pull || !this.state.pulledAt) this.#set({ connection: 'syncing' });

    // Never send one owner's records while another is signed in.
    const session = await this.session();
    if (session.state !== 'signed-in') return this.#stop(session.state);
    const { ownerId } = this.state.meta;
    if (ownerId && ownerId !== session.owner.id) return this.#stop('other-owner');
    if (!ownerId) { await this.local.setOwner(vendorId, session.owner.id); await this.#changed(); }

    for (let change = nextToSend(this.state.changes); change; change = nextToSend(this.state.changes)) {
      const wait = (change.notBefore ?? 0) - Date.now();
      if (wait > 0) { this.#set({ connection: 'idle' }); this.#retryIn(wait); return; }
      const reply = await this.#sendChange(change, vendorId);
      if (reply.ok) {
        const sent = change;
        const old = this.#snapshot.stops.find((s) => s.id === sent.id);
        if (sent.method === 'delete' && old) this.#deleted.set(sent.id, old);
        await this.local.settle(vendorId, change.seq, (snapshot) => absorb(snapshot, sent, reply.data));
      } else if (reply.kind === 'refused') {
        const { message, fields, existingId } = reply;
        await this.local.amend({ ...change, problem: { message, fields, existingId } });
      } else return this.#stop(reply.kind);
      await this.#changed();
    }

    if (pull || !this.#snapshot.pulledAt) {
      const kind = await this.#pull(vendorId);
      if (kind) return this.#stop(kind);
    }
    this.#set({ connection: 'idle' });
  }

  #stop(kind: Exclude<Connection, 'idle' | 'syncing'>) {
    this.#set({ connection: kind });
    if (kind === 'unreachable' && this.state.changes.length) this.#retryIn(RETRY_MS);
  }

  #sendChange({ kind, method, id, body }: Change, vendorId: string): Promise<Reply<unknown>> {
    const base = kind === 'vendor' ? '/vendors' : `/vendors/${vendorId}/${kind}s`;
    if (method === 'create') return this.send('POST', base, body);
    return method === 'patch' ? this.send('PATCH', `${base}/${id}`, body) : this.send('DELETE', `${base}/${id}`);
  }

  async #pull(vendorId: string): Promise<'unreachable' | 'signed-out' | 'gone' | null> {
    const base = `/vendors/${vendorId}`;
    const [vendor, trucks, locations] = await Promise.all([
      this.send<Vendor>('GET', base), this.send<{ items: Truck[] }>('GET', `${base}/trucks`), this.send<{ items: Location[] }>('GET', `${base}/locations`),
    ]);
    if (!vendor.ok && vendor.kind === 'refused') return 'gone';
    for (const r of [vendor, trucks, locations]) if (!r.ok) return r.kind === 'signed-out' ? r.kind : 'unreachable';
    const stops: Stop[] = [];
    for (let total = Infinity; stops.length < total;) {
      const page = await this.send<{ items: Stop[]; total: number }>('GET', `${base}/stops?limit=1000&offset=${stops.length}`);
      if (!page.ok) return page.kind === 'signed-out' ? page.kind : 'unreachable';
      stops.push(...page.data.items);
      total = page.data.items.length ? page.data.total : 0;
    }
    if (!vendor.ok || !trucks.ok || !locations.ok) return 'unreachable';
    await this.local.setSnapshot(vendorId, { vendor: vendor.data, trucks: trucks.data.items, locations: locations.data.items, stops, pulledAt: new Date().toISOString() });
    await this.#changed();
    return null;
  }
}
