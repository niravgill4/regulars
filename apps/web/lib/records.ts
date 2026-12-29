// What the owner sees is always: the last copy from the server, with the unsent changes applied on top.
import type { Location, LocationCreate, Stop, StopCreate, Truck, TruckCreate, Vendor, VendorCreate } from '@regulars/contracts';

export type Kind = 'vendor' | 'truck' | 'location' | 'stop';
export type Problem = { message: string; fields?: Record<string, string>; existingId?: string };
export type Change = {
  /** Order of sending. Set when stored. */
  seq: number;
  kind: Kind;
  method: 'create' | 'patch' | 'delete';
  /** Id of the record. */
  id: string;
  body?: Record<string, unknown>;
  at: string;
  /** Do not send before this time (ms). Leaves room to undo a delete. */
  notBefore?: number;
  /** Set when the server refused it. It waits for the owner. */
  problem?: Problem;
};
export type NewChange = Omit<Change, 'seq' | 'at'>;

export type Snapshot = { vendor: Vendor | null; trucks: Truck[]; locations: Location[]; stops: Stop[]; pulledAt: string | null };
export const EMPTY: Snapshot = { vendor: null, trucks: [], locations: [], stops: [], pulledAt: null };

export type StopView = Stop & { sync: 'synced' | 'waiting' | 'problem'; problem?: Problem };
export type View = { vendor: Vendor | null; trucks: Truck[]; locations: Location[]; stops: StopView[] };

const NO_WEATHER: Stop['weather'] = { temp_c: null, precip_mm: null, wind_kph: null, condition: null, source: null };

export function stopFromCreate(body: StopCreate, vendorId: string, at: string, location?: Location): Stop {
  const { weather, ...rest } = body;
  return {
    vendor_id: vendorId, utc_offset: '', gross_sales_cents: null, transactions_count: null, event_flag: 'none', event_note: null,
    sold_out_at: null, cancelled: false, cancel_reason: null, notes: null, created_at: at, updated_at: at, ...rest,
    start_time: body.start_time === undefined ? location?.typical_start ?? null : body.start_time,
    end_time: body.end_time === undefined ? location?.typical_end ?? null : body.end_time,
    weather: mergeWeather(NO_WEATHER, weather),
  } as Stop;
}

const mergeWeather = (old: Stop['weather'], next: StopCreate['weather']): Stop['weather'] =>
  next && Object.keys(next).length ? { ...old, ...next, source: 'manual' } as Stop['weather'] : old;

const newestFirst = (a: Stop, b: Stop) =>
  b.date.localeCompare(a.date) || (b.start_time ?? '').localeCompare(a.start_time ?? '') || b.id.localeCompare(a.id);

export function applyChanges(snapshot: Snapshot, changes: Change[]): View {
  let vendor = snapshot.vendor;
  const trucks = new Map(snapshot.trucks.map((x) => [x.id, x]));
  const locations = new Map(snapshot.locations.map((x) => [x.id, x]));
  const stops = new Map<string, StopView>(snapshot.stops.map((x) => [x.id, { ...x, sync: 'synced' }]));

  for (const { kind, method, id, body, at, problem } of changes) {
    const stamps = { created_at: at, updated_at: at };
    if (kind === 'vendor') {
      if (method === 'create') {
        const b = body as VendorCreate;
        vendor = { commissary_address: null, ...b, default_menu_currency: b.default_menu_currency ?? b.currency, ...stamps } as Vendor;
      } else if (method === 'patch' && vendor) vendor = { ...vendor, ...body } as Vendor;
      continue;
    }
    if (kind === 'truck' || kind === 'location') {
      const map = (kind === 'truck' ? trucks : locations) as Map<string, Truck | Location>;
      const old = map.get(id);
      if (method === 'delete') map.delete(id);
      else if (method === 'patch' && old) map.set(id, { ...old, ...body } as Truck | Location);
      else if (method === 'create') {
        const defaults = kind === 'truck' ? { capacity_per_hour: null, active: true } : {
          address: null, area_only: false, lat: null, lng: null, permit_status: 'unknown', typical_start: null, typical_end: null, notes: null, active: true,
        };
        map.set(id, { ...defaults, vendor_id: vendor?.id, ...body, ...stamps } as Truck | Location);
      }
      continue;
    }
    const old = stops.get(id);
    const sync = problem || old?.sync === 'problem' ? 'problem' : 'waiting';
    const mark = { sync, problem: problem ?? old?.problem } as const;
    if (method === 'delete') {
      if (problem && old) stops.set(id, { ...old, ...mark });
      else stops.delete(id);
    } else if (method === 'create') {
      const b = body as StopCreate;
      stops.set(id, { ...stopFromCreate(b, vendor?.id ?? '', at, locations.get(b.location_id)), ...mark });
    } else if (old) {
      const { weather, ...rest } = body as Partial<StopCreate>;
      stops.set(id, { ...old, ...rest, weather: mergeWeather(old.weather, weather), ...mark } as StopView);
    }
  }
  return {
    vendor,
    trucks: [...trucks.values()].sort((a, b) => a.created_at.localeCompare(b.created_at)),
    locations: [...locations.values()].sort((a, b) => a.name.localeCompare(b.name)),
    stops: [...stops.values()].sort(newestFirst),
  };
}

/** Put the server's answer to one sent change into the snapshot. */
export function absorb(snapshot: Snapshot, change: Change, saved: unknown): Snapshot {
  if (change.kind === 'vendor') return { ...snapshot, vendor: saved as Vendor };
  const key = `${change.kind}s` as 'trucks' | 'locations' | 'stops';
  const others = (snapshot[key] as { id: string }[]).filter((x) => x.id !== change.id);
  return { ...snapshot, [key]: change.method === 'delete' ? others : [...others, saved] } as Snapshot;
}

/** The next change that can be sent. Anything about, or pointing at, a refused record waits with it. */
export function nextToSend(changes: Change[]): Change | undefined {
  const held = new Set<string>();
  for (const change of changes) {
    const uses = [change.id, change.body?.location_id, change.body?.truck_id] as (string | undefined)[];
    if (change.problem || uses.some((id) => id && held.has(id))) {
      if (change.problem && change.kind === 'vendor') return undefined;
      held.add(change.id);
    } else return change;
  }
  return undefined;
}
