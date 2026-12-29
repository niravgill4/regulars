// Postgres schema for the entities in Part 3 of the build prompt. See docs/DATA-MODEL.md.
import { sql } from 'drizzle-orm';
import {
  boolean, check, doublePrecision, foreignKey, index, integer, jsonb, pgTable, primaryKey, text, unique, uniqueIndex,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import {
  CALIBRATION_STATUSES, CANCEL_REASONS, EVENT_FLAGS, LOCATION_TYPES, PERMIT_STATUSES,
  SCENARIO_STATUSES, SEGMENTS, WEATHER_CONDITIONS,
} from '@regulars/contracts';

const id = () => text('id').primaryKey();
/** Counts up as rows are added, for "the latest one". */
const seq = () => integer('seq').generatedAlwaysAsIdentity();
const createdAt = () => text('created_at').notNull();
const updatedAt = () => text('updated_at').notNull();
const vendorRef = () => text('vendor_id').notNull().references(() => vendors.id, { onDelete: 'cascade' });

/** One account. Its email address is how it signs in. */
export const owners = pgTable('owners', {
  id: id(),
  email: text('email').notNull().unique(),
  /** Privacy settings (Part 9). See lib/privacy.ts. */
  weather_lookup: boolean('weather_lookup').notNull().default(true),
  ai_summaries: boolean('ai_summaries').notNull().default(true),
  created_at: createdAt(),
});

/** Emailed sign-in links that have not been used. */
export const signInLinks = pgTable('sign_in_links', {
  token_hash: text('token_hash').primaryKey(),
  email: text('email').notNull(),
  created_at: createdAt(),
  expires_at: text('expires_at').notNull(),
}, (t) => [index('sign_in_links_email').on(t.email)]);

export const sessions = pgTable('sessions', {
  token_hash: text('token_hash').primaryKey(),
  owner_id: text('owner_id').notNull().references(() => owners.id, { onDelete: 'cascade' }),
  created_at: createdAt(),
  expires_at: text('expires_at').notNull(),
});

export const vendors = pgTable('vendors', {
  id: id(),
  /** Null only for rows made before sign-in existed. Nobody can see those. */
  owner_id: text('owner_id').references(() => owners.id),
  name: text('name').notNull(),
  timezone: text('timezone').notNull(),
  currency: text('currency').notNull(),
  default_menu_currency: text('default_menu_currency').notNull(),
  commissary_address: text('commissary_address'),
  create_hash: text('create_hash').notNull(),
  created_at: createdAt(),
  updated_at: updatedAt(),
}, (t) => [index('vendors_owner').on(t.owner_id)]);

export const trucks = pgTable('trucks', {
  id: id(),
  vendor_id: vendorRef(),
  name: text('name').notNull(),
  capacity_per_hour: integer('capacity_per_hour'),
  active: boolean('active').notNull().default(true),
  create_hash: text('create_hash').notNull(),
  created_at: createdAt(),
  updated_at: updatedAt(),
}, (t) => [unique('trucks_id_vendor').on(t.id, t.vendor_id)]);

export const locations = pgTable('locations', {
  id: id(),
  vendor_id: vendorRef(),
  name: text('name').notNull(),
  address: text('address'),
  area_only: boolean('area_only').notNull().default(false),
  lat: doublePrecision('lat'),
  lng: doublePrecision('lng'),
  type: text('type', { enum: LOCATION_TYPES }).notNull(),
  permit_status: text('permit_status', { enum: PERMIT_STATUSES }).notNull().default('unknown'),
  typical_start: text('typical_start'),
  typical_end: text('typical_end'),
  notes: text('notes'),
  active: boolean('active').notNull().default(true),
  create_hash: text('create_hash').notNull(),
  created_at: createdAt(),
  updated_at: updatedAt(),
}, (t) => [unique('locations_id_vendor').on(t.id, t.vendor_id)]);

export const stops = pgTable('stops', {
  id: id(),
  vendor_id: vendorRef(),
  truck_id: text('truck_id').notNull(),
  location_id: text('location_id').notNull(),
  date: text('date').notNull(),
  start_time: text('start_time'),
  end_time: text('end_time'),
  utc_offset: text('utc_offset').notNull(),
  gross_sales_cents: integer('gross_sales_cents'),
  transactions_count: integer('transactions_count'),
  temp_c: doublePrecision('temp_c'),
  precip_mm: doublePrecision('precip_mm'),
  wind_kph: doublePrecision('wind_kph'),
  condition: text('condition', { enum: WEATHER_CONDITIONS }),
  weather_source: text('weather_source', { enum: ['auto', 'manual'] }),
  event_flag: text('event_flag', { enum: EVENT_FLAGS }).notNull().default('none'),
  event_note: text('event_note'),
  sold_out_at: text('sold_out_at'),
  cancelled: boolean('cancelled').notNull().default(false),
  cancel_reason: text('cancel_reason', { enum: CANCEL_REASONS }),
  notes: text('notes'),
  create_hash: text('create_hash').notNull(),
  created_at: createdAt(),
  updated_at: updatedAt(),
}, (t) => [
  // Composite keys stop a stop from pointing at another vendor's truck or location.
  foreignKey({ columns: [t.truck_id, t.vendor_id], foreignColumns: [trucks.id, trucks.vendor_id] }),
  foreignKey({ columns: [t.location_id, t.vendor_id], foreignColumns: [locations.id, locations.vendor_id] }),
  // Two indexes because a unique index treats NULL start times as distinct.
  uniqueIndex('stops_natural_key').on(t.truck_id, t.location_id, t.date, t.start_time).where(sql`start_time IS NOT NULL`),
  uniqueIndex('stops_natural_key_no_time').on(t.truck_id, t.location_id, t.date).where(sql`start_time IS NULL`),
  index('stops_vendor_date').on(t.vendor_id, t.date),
  check('stops_sales_not_negative', sql`${t.gross_sales_cents} IS NULL OR ${t.gross_sales_cents} >= 0`),
  check('stops_count_not_negative', sql`${t.transactions_count} IS NULL OR ${t.transactions_count} >= 0`),
]);

/** Optional customer-level data (Part 9). No route writes it yet. */
export const visits = pgTable('visits', {
  id: id(),
  vendor_id: vendorRef(),
  stop_id: text('stop_id').notNull().references(() => stops.id, { onDelete: 'cascade' }),
  customer_key: text('customer_key').notNull(),
  amount_cents: integer('amount_cents').notNull(),
  timestamp: text('timestamp').notNull(),
}, (t) => [index('visits_stop').on(t.stop_id)]);

export const regulars = pgTable('regulars', {
  id: id(),
  vendor_id: vendorRef(),
  segment: text('segment', { enum: SEGMENTS }).notNull(),
  size: doublePrecision('size').notNull(),
  visit_rate_per_week: doublePrecision('visit_rate_per_week').notNull(),
  location_affinity: jsonb('location_affinity').notNull(),
  schedule_affinity: jsonb('schedule_affinity').notNull(),
  price_sensitivity: doublePrecision('price_sensitivity').notNull(),
  loyalty_strength: doublePrecision('loyalty_strength').notNull(),
  source: text('source', { enum: ['estimated', 'observed'] }).notNull(),
  last_updated: text('last_updated').notNull(),
}, (t) => [index('regulars_vendor').on(t.vendor_id)]);

export const calibrationRecords = pgTable('calibration_records', {
  id: id(),
  vendor_id: vendorRef(),
  run_at: text('run_at').notNull(),
  seed: integer('seed').notNull(),
  holdout_weeks: integer('holdout_weeks').notNull(),
  mape_revenue: doublePrecision('mape_revenue'),
  mape_stops: doublePrecision('mape_stops'),
  mape_regular_visits: doublePrecision('mape_regular_visits'),
  coverage_p10_p90: doublePrecision('coverage_p10_p90'),
  bias: doublePrecision('bias'),
  data_stops_used: integer('data_stops_used').notNull(),
  data_locations_used: integer('data_locations_used').notNull(),
  status: text('status', { enum: CALIBRATION_STATUSES }).notNull(),
  /** Everything the forecast engine returned, including the fitted parameter draws. */
  engine_output: jsonb('engine_output'),
  /** The stops this was fitted to, so a result can be reproduced, and their fingerprint. */
  history: jsonb('history'),
  history_hash: text('history_hash'),
  /** The order rows were added in. */
  seq: seq(),
}, (t) => [index('calibration_vendor').on(t.vendor_id, t.run_at)]);

export const scenarios = pgTable('scenarios', {
  id: id(),
  vendor_id: vendorRef(),
  name: text('name').notNull(),
  base_period_from: text('base_period_from').notNull(),
  base_period_to: text('base_period_to').notNull(),
  changes: jsonb('changes').notNull(),
  status: text('status', { enum: SCENARIO_STATUSES }).notNull().default('draft'),
  result_id: text('result_id').references((): AnyPgColumn => results.id, { onDelete: 'set null' }),
  /** One plain sentence per change, written when the changes were checked. */
  summary: jsonb('summary'),
  create_hash: text('create_hash').notNull().default(''),
  seq: seq(),
  created_at: createdAt(),
  updated_at: text('updated_at').notNull().default(''),
}, (t) => [index('scenarios_vendor').on(t.vendor_id)]);

export const results = pgTable('results', {
  id: id(),
  scenario_id: text('scenario_id').notNull().references(() => scenarios.id, { onDelete: 'cascade' }),
  calibration_snapshot_id: text('calibration_snapshot_id').notNull().references(() => calibrationRecords.id),
  seed: integer('seed').notNull(),
  draws: integer('draws').notNull(),
  input_snapshot: jsonb('input_snapshot').notNull(),
  baseline_forecast: jsonb('baseline_forecast').notNull(),
  scenario_forecast: jsonb('scenario_forecast').notNull(),
  delta: jsonb('delta').notNull(),
  by_segment: jsonb('by_segment').notNull(),
  by_location: jsonb('by_location').notNull(),
  narrative: text('narrative'),
  narrative_source: text('narrative_source', { enum: ['llm', 'template'] }),
  assumptions: jsonb('assumptions').notNull(),
  /** The rest of the result: confidence, data state, limitations, the rough regulars figure. */
  details: jsonb('details'),
  created_at: createdAt(),
}, (t) => [index('results_scenario').on(t.scenario_id)]);

/** Background work: simulations and calibrations. See src/jobs/worker.ts. */
export const jobs = pgTable('jobs', {
  id: id(),
  vendor_id: vendorRef(),
  kind: text('kind', { enum: ['scenario', 'calibration'] }).notNull(),
  /** Kept when the scenario is deleted, so the worker can still close the job. */
  scenario_id: text('scenario_id').references(() => scenarios.id, { onDelete: 'set null' }),
  status: text('status', { enum: ['queued', 'running', 'done', 'failed'] }).notNull(),
  step: text('step', { enum: ['learning', 'simulating', 'writing'] }),
  attempts: integer('attempts').notNull().default(0),
  error_code: text('error_code', { enum: ['not_enough_data', 'invalid_change', 'engine_failed', 'interrupted'] }),
  error_message: text('error_message'),
  /** For a scenario: its changes and plain sentences as they were when the run was asked for. */
  input: jsonb('input'),
  created_at: createdAt(),
  heartbeat_at: text('heartbeat_at'),
  finished_at: text('finished_at'),
  seq: seq(),
}, (t) => [
  index('jobs_status').on(t.status, t.created_at), index('jobs_scenario').on(t.scenario_id),
  // At most one run of a scenario waits or runs at a time.
  uniqueIndex('jobs_one_active').on(t.scenario_id).where(sql`status IN ('queued', 'running')`),
]);

/** Runs asked for, for the daily limit. Tied to the account, so deleting a vendor does not reset it. */
export const runLog = pgTable('run_log', {
  job_id: text('job_id').primaryKey(),
  owner_id: text('owner_id').notNull().references(() => owners.id, { onDelete: 'cascade' }),
  created_at: createdAt(),
}, (t) => [index('run_log_owner').on(t.owner_id, t.created_at)]);

/** One day of hourly weather per rounded coordinate. */
export const weatherCache = pgTable('weather_cache', {
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  date: text('date').notNull(),
  timezone: text('timezone').notNull(),
  hours: jsonb('hours').notNull(),
  fetched_at: text('fetched_at').notNull(),
}, (t) => [primaryKey({ columns: [t.lat, t.lng, t.date, t.timezone] })]);
