// The typed JSON contract between the web app and the API. Money is integer cents.
// Dates are YYYY-MM-DD and times are HH:MM, both in the vendor's local timezone.
import { z } from 'zod';
import { localDate, localTime } from './time.ts';

export const LOCATION_TYPES = ['office', 'brewery', 'event', 'street', 'school', 'hospital', 'construction', 'other'] as const;
export const PERMIT_STATUSES = ['yes', 'no', 'pending', 'unknown'] as const;
export const WEATHER_CONDITIONS = ['clear', 'cloudy', 'rain', 'snow', 'storm', 'other'] as const;
export const EVENT_FLAGS = ['none', 'nearby_event', 'holiday', 'school_break', 'other'] as const;
export const CANCEL_REASONS = ['weather', 'permit', 'equipment', 'low_expected', 'other'] as const;
export const SEGMENTS = ['loyal_local', 'route_follower', 'occasional', 'office_worker', 'event_goer', 'all_regulars'] as const;
export const SCENARIO_STATUSES = ['draft', 'queued', 'running', 'done', 'failed'] as const;
// 'basic' is the second data state of build prompt 6.3. 'stale' wins over 'basic' and 'ready'.
export const CALIBRATION_STATUSES = ['learning', 'basic', 'ready', 'stale'] as const;

const id = z.uuid();
const name = z.string().trim().min(1).max(120);
const longText = z.string().max(2000);
const cents = z.number().int().min(0).max(100_000_000);
export { localDate, localTime };

const timezone = z.string().refine((tz) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}, 'Unknown timezone. Use a name like America/Chicago.');
const currencies = new Set(Intl.supportedValuesOf('currency'));
const currency = z.string().refine((c) => currencies.has(c), 'Unknown currency. Use a code like USD.');

export const signInRequest = z.strictObject({
  email: z.string({ error: 'Enter your email address.' }).trim().toLowerCase()
    .pipe(z.email({ error: 'Enter a valid email address.' }).max(254, 'Enter a valid email address.')),
});
export const verifyRequest = z.strictObject({ token: z.string().min(1).max(200) });

const vendorFields = {
  name,
  timezone,
  currency,
  default_menu_currency: currency.optional(),
  commissary_address: z.string().trim().max(300).nullable().optional(),
};
export const vendorCreate = z.strictObject({ id, ...vendorFields });
export const vendorPatch = z.strictObject(vendorFields).partial();

const truckFields = {
  name,
  capacity_per_hour: z.number().int().positive().max(10_000).nullable().optional(),
  active: z.boolean().optional(),
};
export const truckCreate = z.strictObject({ id, ...truckFields });
export const truckPatch = z.strictObject(truckFields).partial();

const locationFields = {
  name,
  address: z.string().trim().max(300).nullable().optional(),
  /** True when the owner gave a general area instead of an exact address. */
  area_only: z.boolean().optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  type: z.enum(LOCATION_TYPES),
  permit_status: z.enum(PERMIT_STATUSES).optional(),
  typical_start: localTime.nullable().optional(),
  typical_end: localTime.nullable().optional(),
  notes: longText.nullable().optional(),
  active: z.boolean().optional(),
};
export const locationCreate = z.strictObject({ id, ...locationFields });
export const locationPatch = z.strictObject(locationFields).partial();

export const weatherInput = z.strictObject({
  temp_c: z.number().min(-90).max(60).nullable().optional(),
  precip_mm: z.number().min(0).max(2000).nullable().optional(),
  wind_kph: z.number().min(0).max(500).nullable().optional(),
  condition: z.enum(WEATHER_CONDITIONS).nullable().optional(),
});

const stopFields = {
  truck_id: id,
  location_id: id,
  date: localDate,
  /** Defaults to the location's typical hours. An end earlier than the start means past midnight. */
  start_time: localTime.nullable().optional(),
  end_time: localTime.nullable().optional(),
  gross_sales_cents: cents.nullable().optional(),
  transactions_count: z.number().int().min(0).max(100_000).nullable().optional(),
  weather: weatherInput.optional(),
  event_flag: z.enum(EVENT_FLAGS).optional(),
  event_note: longText.nullable().optional(),
  sold_out_at: localTime.nullable().optional(),
  cancelled: z.boolean().optional(),
  cancel_reason: z.enum(CANCEL_REASONS).nullable().optional(),
  notes: longText.nullable().optional(),
};
export const stopCreate = z.strictObject({ id, ...stopFields });
export const stopPatch = z.strictObject(stopFields).partial();

export const stopListQuery = z.strictObject({
  location_id: id.optional(),
  truck_id: id.optional(),
  from: localDate.optional(),
  to: localDate.optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(200),
  offset: z.coerce.number().int().min(0).default(0),
});

export const IMPORT_FORMATS = ['square', 'toast', 'clover', 'sumup', 'stops', 'generic'] as const;
/** `transactions`: one row per sale or item, added up by day. `stops`: the owner's own log, one row per stop. */
export const IMPORT_KINDS = ['transactions', 'stops'] as const;
export const IMPORT_FIELDS = [
  'date', 'time', 'amount', 'order_id', 'location',
  'end_time', 'orders', 'sold_out_at', 'cancelled', 'cancel_reason', 'event_flag', 'event_note', 'notes',
  'temp_c', 'precip_mm', 'wind_kph', 'condition',
  'card_digits', 'card_brand',
] as const;
export const DATE_ORDERS = ['mdy', 'dmy'] as const;
/** The largest file the API reads, in characters. */
export const IMPORT_MAX_CHARS = 15_000_000;

export const importRequest = z.strictObject({
  content: z.string().min(1, 'The file is empty.').max(IMPORT_MAX_CHARS, 'That file is too big. Export a shorter date range.'),
  /** Worked out from the headers when left out. */
  format: z.enum(IMPORT_FORMATS).optional(),
  kind: z.enum(IMPORT_KINDS).optional(),
  /** Which column holds what. Overrides the guess; null means "no column for this". */
  columns: z.partialRecord(z.enum(IMPORT_FIELDS), z.string().max(200).nullable()).optional(),
  date_order: z.enum(DATE_ORDERS).optional(),
  /** Needed only when the vendor has more than one active truck. */
  truck_id: id.optional(),
  /** What each value of the file's location column means. `by_day` uses `days` instead. */
  places: z.record(z.string(), z.union([id, z.literal('by_day'), z.literal('skip')])).optional(),
  /** Where the truck was on days the file cannot say. */
  days: z.record(localDate, z.union([id, z.literal('skip')])).optional(),
  /** The owner's opt-in to keep a scrambled card code per card sale, to count repeat visits. Off when left out. */
  save_cards: z.boolean().optional(),
});

export type ImportRequest = z.input<typeof importRequest>;
export type ImportFormat = (typeof IMPORT_FORMATS)[number];
export type ImportKind = (typeof IMPORT_KINDS)[number];
export type ImportField = (typeof IMPORT_FIELDS)[number];
export type DateOrder = (typeof DATE_ORDERS)[number];

/** `bad`: could not be read. `skipped`: read, and left out on purpose. */
export type ImportProblem = { row: number; kind: 'bad' | 'skipped'; reason: string };

export type ImportPreview = {
  format: ImportFormat;
  kind: ImportKind;
  headers: string[];
  columns: Partial<Record<ImportField, string>>;
  /** Required fields with no column yet. Nothing can be imported until this is empty. */
  missing: ImportField[];
  date_order: DateOrder;
  /** True when no date in the file shows which comes first, the day or the month. Ask the owner. */
  date_order_ambiguous: boolean;
  /** The first rows as they are in the file, for the mapping step. */
  sample: Record<string, string>[];
  rows: { total: number; bad: number; skipped: number };
  /** At most 100. `problem_counts` covers all of them. */
  problems: ImportProblem[];
  problem_counts: { kind: ImportProblem['kind']; reason: string; count: number }[];
  /** Values of the location column. `choice` is null until the owner picks one. */
  places: { tag: string; rows: number; choice: string | null }[];
  /** Days whose location the file cannot give. */
  days: {
    date: string; sales_cents: number; orders: number; first_time: string | null; last_time: string | null;
    choice: string | null; suggested_location_id: string | null;
  }[];
  /** `different`: already logged, with other totals. It is left as it is. */
  stops: { new: number; already_logged: number; different: number; needs_location: number; left_out: number };
  /** At most 200, newest first. */
  items: {
    date: string; location_id: string; start_time: string | null; sales_cents: number | null; orders: number | null;
    status: 'new' | 'already_logged' | 'different';
  }[];
  /** First and last day the stops in this file cover. */
  from: string | null;
  to: string | null;
  /**
   * Card sales in the stops this file covers. `available` is false when no column of card digits is chosen.
   * `new_visits` are the ones not stored yet: a commit with `save_cards` stores exactly that many.
   */
  cards: { available: boolean; visits: number; new_visits: number; distinct: number };
};
export type ImportResult = ImportPreview & { created: number; saved_visits: number };

/** Everything kept from card sales. GET and DELETE /api/vendors/:vendorId/card-visits. */
export type CardData = {
  visits: number;
  /** Different scrambled codes. Two people can share one, and one person with two cards has two. */
  distinct: number;
  from: string | null;
  to: string | null;
  /** The five newest rows, as stored. */
  sample: { timestamp: string; amount_cents: number; customer_key: string }[];
};

export type SignInRequest = z.input<typeof signInRequest>;
export type VerifyRequest = z.input<typeof verifyRequest>;
export type Owner = { id: string; email: string };
/** Returned by verify and by the session check. */
export type Session = { owner: Owner };
export type VendorCreate = z.input<typeof vendorCreate>;
export type VendorPatch = z.input<typeof vendorPatch>;
export type TruckCreate = z.input<typeof truckCreate>;
export type TruckPatch = z.input<typeof truckPatch>;
export type LocationCreate = z.input<typeof locationCreate>;
export type LocationPatch = z.input<typeof locationPatch>;
export type StopCreate = z.input<typeof stopCreate>;
export type StopPatch = z.input<typeof stopPatch>;
export type WeatherInput = z.input<typeof weatherInput>;

type Stamps = { created_at: string; updated_at: string };
export type Vendor = Stamps & {
  id: string; name: string; timezone: string; currency: string;
  default_menu_currency: string; commissary_address: string | null;
};
export type Truck = Stamps & { id: string; vendor_id: string; name: string; capacity_per_hour: number | null; active: boolean };
export type Location = Stamps & {
  id: string; vendor_id: string; name: string; address: string | null; area_only: boolean;
  lat: number | null; lng: number | null; type: (typeof LOCATION_TYPES)[number];
  permit_status: (typeof PERMIT_STATUSES)[number]; typical_start: string | null; typical_end: string | null;
  notes: string | null; active: boolean;
};
export type Stop = Stamps & {
  id: string; vendor_id: string; truck_id: string; location_id: string; date: string;
  start_time: string | null; end_time: string | null;
  /** Offset of the vendor's timezone at the start of the stop, like -05:00. */
  utc_offset: string;
  gross_sales_cents: number | null; transactions_count: number | null;
  weather: {
    temp_c: number | null; precip_mm: number | null; wind_kph: number | null;
    condition: (typeof WEATHER_CONDITIONS)[number] | null;
    source: 'auto' | 'manual' | null;
  };
  event_flag: (typeof EVENT_FLAGS)[number]; event_note: string | null; sold_out_at: string | null;
  cancelled: boolean; cancel_reason: (typeof CANCEL_REASONS)[number] | null; notes: string | null;
};
export type StopList = { items: Stop[]; total: number };

export type ApiError = {
  error: {
    code: 'invalid_request' | 'not_found' | 'id_conflict' | 'duplicate_stop' | 'in_use' | 'forbidden' | 'unauthorized' | 'invalid_link' | 'too_many_requests' | 'email_failed' | 'unsupported_media_type' | 'too_large' | 'internal'
      | 'not_enough_data' | 'busy' | 'daily_limit' | 'engine_unavailable';
    message: string;
    fields?: Record<string, string>;
    existing_id?: string;
    /** With not_enough_data: what is still needed before forecasts unlock. */
    missing?: { weeks: number; stops: number };
  };
};

export * from './scenarios.ts';
export * from './account.ts';
export * from './regulars.ts';
