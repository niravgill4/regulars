// Everything an owner has stored, as CSV files (build prompt Part 9.4). Every table is either read here
// or named in the README as left out; apps/api/test/account.test.ts holds the list.
import { asc, eq, getTableColumns } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { calibrationRecords, locations, owners, regulars, results, scenarios, stops, trucks, vendors, visits } from '../db/schema.ts';
import { toCsv, type Cell } from './csv.ts';
import { limitations } from './what-if.ts';

type File = { name: string; content: string };

const money = (cents: number | null) => (cents === null ? null : (cents / 100).toFixed(2));

const file = <C extends string>(name: string, columns: readonly C[], rows: Partial<Record<C, Cell>>[]): File =>
  ({ name, content: toCsv(columns, rows) });

/**
 * Every range in a stored forecast as a line of its own: {weekly: {revenue_cents: {p10, p50, p90}}}
 * gives the measure "weekly revenue". Money is turned from cents into the vendor's currency.
 */
function ranges(value: unknown, path: string[] = []): { measure: string; p10: Cell; p50: Cell; p90: Cell }[] {
  if (!value || typeof value !== 'object') return [];
  if (!('p50' in value)) return Object.entries(value).flatMap(([key, inner]) => ranges(inner, [...path, key]));
  const { p10, p50, p90 } = value as Record<'p10' | 'p50' | 'p90', number | null>;
  const measure = path.join(' ');
  const cents = measure.endsWith('_cents');
  const n = (v: number | null) => (cents ? money(v) : v);
  return [{ measure: measure.replace(/_cents$/, '').replaceAll('_', ' '), p10: n(p10), p50: n(p50), p90: n(p90) }];
}

/** What the run stored beside the figures. See jobs/worker.ts. */
type Details = {
  data_state?: string; confidence?: { level: string; reasons: string[] }; limitations?: string[];
  regulars?: unknown; better_share?: number | null;
};
const details = (result: { details: unknown }) => (result.details ?? {}) as Details;

/** The warnings the app shows with a result, so a downloaded figure does not travel without them. */
const caveats = (d: Details) => [
  { part: 'data', text: d.data_state },
  { part: 'confidence', text: d.confidence?.level },
  ...(d.confidence?.reasons ?? []).map((text) => ({ part: 'confidence reason', text })),
  ...limitations(d.limitations ?? []).map(({ message }) => ({ part: 'limitation', text: message })),
  { part: 'share of simulations doing better', text: d.better_share },
].filter((line) => line.text !== undefined && line.text !== null);

/** push(...rows) fails past about 120,000 rows, which a few years of card sales reach. */
function add<T>(list: T[], rows: T[]) {
  for (const row of rows) list.push(row);
}

/** Reads inside one transaction, so the files agree with each other. */
export async function exportFiles(db: Db, ownerId: string): Promise<File[]> {
  return db.transaction(async (tx) => {
    const [owner] = await tx.select().from(owners).where(eq(owners.id, ownerId));
    const businesses = await tx.select().from(vendors).where(eq(vendors.owner_id, ownerId)).orderBy(asc(vendors.name), asc(vendors.id));
    const business = new Map(businesses.map((v) => [v.id, v.name]));

    const fleet: (typeof trucks.$inferSelect)[] = [], places: (typeof locations.$inferSelect)[] = [];
    const logged: (typeof stops.$inferSelect)[] = [], cards: (typeof visits.$inferSelect)[] = [];
    const cohorts: (typeof regulars.$inferSelect)[] = [], plans: (typeof scenarios.$inferSelect)[] = [];
    const records: Omit<typeof calibrationRecords.$inferSelect, 'history' | 'engine_output'>[] = [];
    const outcomes: { result: typeof results.$inferSelect; plan: string; vendor_id: string }[] = [];
    for (const { id } of businesses) {
      add(fleet, await tx.select().from(trucks).where(eq(trucks.vendor_id, id)).orderBy(asc(trucks.name), asc(trucks.id)));
      add(places, await tx.select().from(locations).where(eq(locations.vendor_id, id)).orderBy(asc(locations.name), asc(locations.id)));
      add(logged, await tx.select().from(stops).where(eq(stops.vendor_id, id)).orderBy(asc(stops.date), asc(stops.start_time), asc(stops.id)));
      add(cards, await tx.select().from(visits).where(eq(visits.vendor_id, id)).orderBy(asc(visits.timestamp), asc(visits.id)));
      add(cohorts, await tx.select().from(regulars).where(eq(regulars.vendor_id, id)));
      // Without the history and the model's working figures, which are large and not exported.
      const { history: _, engine_output: __, ...accuracy } = getTableColumns(calibrationRecords);
      add(records, await tx.select(accuracy).from(calibrationRecords).where(eq(calibrationRecords.vendor_id, id)).orderBy(asc(calibrationRecords.seq)));
      add(plans, await tx.select().from(scenarios).where(eq(scenarios.vendor_id, id)).orderBy(asc(scenarios.seq)));
      add(outcomes, await tx.select({ result: results, plan: scenarios.name, vendor_id: scenarios.vendor_id })
        .from(results).innerJoin(scenarios, eq(scenarios.id, results.scenario_id))
        .where(eq(scenarios.vendor_id, id)).orderBy(asc(scenarios.seq), asc(results.created_at)));
    }
    const truck = new Map(fleet.map((t) => [t.id, t.name]));
    const place = new Map(places.map((l) => [l.id, l.name]));
    const stop = new Map(logged.map((s) => [s.id, s]));

    const files = [
      file('account.csv', ['email', 'created_at', 'weather_lookup', 'ai_summaries'], [owner!]),
      file('businesses.csv', ['name', 'timezone', 'currency', 'default_menu_currency', 'commissary_address', 'created_at', 'updated_at', 'id'], businesses),
      file('trucks.csv', ['business', 'name', 'capacity_per_hour', 'active', 'created_at', 'updated_at', 'id'],
        fleet.map((t) => ({ ...t, business: business.get(t.vendor_id) }))),
      file('locations.csv', [
        'business', 'name', 'address', 'area_only', 'lat', 'lng', 'type', 'permit_status', 'typical_start', 'typical_end',
        'notes', 'active', 'created_at', 'updated_at', 'id',
      ], places.map((l) => ({ ...l, business: business.get(l.vendor_id) }))),
      // The first columns are the importer's own-log sheet (packages/importers/src/template.ts).
      file('stops.csv', [
        'date', 'location', 'start_time', 'end_time', 'gross_sales', 'orders', 'sold_out_at', 'cancelled', 'cancel_reason',
        'event_flag', 'event_note', 'notes', 'temp_c', 'precip_mm', 'wind_kph', 'condition', 'weather_source',
        'truck', 'business', 'utc_offset', 'created_at', 'updated_at', 'id',
      ], logged.map((s) => ({
        ...s, location: place.get(s.location_id), gross_sales: money(s.gross_sales_cents), orders: s.transactions_count,
        truck: truck.get(s.truck_id), business: business.get(s.vendor_id),
      }))),
      file('card_visits.csv', ['business', 'date', 'location', 'time', 'amount', 'card_code', 'stop_id', 'id'],
        cards.map((v) => ({
          ...v, business: business.get(v.vendor_id), date: stop.get(v.stop_id)?.date,
          location: place.get(stop.get(v.stop_id)?.location_id ?? ''), time: v.timestamp, amount: money(v.amount_cents),
          card_code: v.customer_key,
        }))),
      file('plans.csv', ['business', 'name', 'status', 'changes_in_words', 'changes', 'base_period_from', 'base_period_to', 'created_at', 'id'],
        plans.map((p) => ({
          ...p, business: business.get(p.vendor_id), changes: JSON.stringify(p.changes),
          changes_in_words: ((p.summary ?? []) as string[]).join('; '),
        }))),
      file('plan_results.csv', ['business', 'plan', 'run_at', 'compared', 'measure', 'p10', 'p50', 'p90'],
        outcomes.flatMap(({ result: r, plan, vendor_id }) => ([
          ['today’s schedule', r.baseline_forecast], ['with the change', r.scenario_forecast], ['difference', r.delta],
          ['rough guess', { regulars: details(r).regulars }],
        ] as const).flatMap(([compared, figures]) => ranges(figures).map((range) => (
          { business: business.get(vendor_id), plan, run_at: r.created_at, compared, ...range }
        ))))),
      file('plan_results_by_location.csv', ['business', 'plan', 'run_at', 'location', 'effect', 'compared', 'measure', 'p10', 'p50', 'p90'],
        outcomes.flatMap(({ result: r, plan, vendor_id }) => (r.by_location as Record<string, any>[]).flatMap(
          ({ location_id: _, name, effect, ...figures }) => Object.entries(figures).flatMap(([compared, inner]) => ranges(inner).map((range) => (
            { business: business.get(vendor_id), plan, run_at: r.created_at, location: name, effect, compared: compared === 'delta' ? 'difference' : compared, ...range }
          )))))),
      file('plan_results_text.csv', ['business', 'plan', 'run_at', 'part', 'text'],
        outcomes.flatMap(({ result: r, plan, vendor_id }) => [
          ...(r.narrative ? [{ part: 'summary', text: r.narrative }] : []),
          ...(r.assumptions as string[]).map((text) => ({ part: 'assumption', text })),
          ...caveats(details(r)),
        ].map((line) => ({ business: business.get(vendor_id), plan, run_at: r.created_at, ...line })))),
      file('model_accuracy.csv', [
        'business', 'run_at', 'status', 'holdout_weeks', 'mape_revenue', 'mape_stops', 'mape_regular_visits', 'coverage_p10_p90',
        'bias', 'data_stops_used', 'data_locations_used', 'seed', 'id',
      ], records.map((r) => ({ ...r, business: business.get(r.vendor_id) }))),
      // Nothing fills this table yet: there are no customer groups.
      file('regulars.csv', ['business', ...Object.keys(getTableColumns(regulars))],
        cohorts.map((c) => ({
          ...c, business: business.get(c.vendor_id),
          location_affinity: JSON.stringify(c.location_affinity), schedule_affinity: JSON.stringify(c.schedule_affinity),
        }))),
    ];
    return [{ name: 'README.txt', content: README }, ...files];
  }, { isolationLevel: 'repeatable read', accessMode: 'read only' });
}

const README = `Your Regulars data

Each .csv file opens in a spreadsheet. Money is in your business's own currency. Dates and times are in its timezone.

account.csv                   Your email address and privacy settings
businesses.csv                Your businesses
trucks.csv                    Your trucks
locations.csv                 The places you stop, with your notes
stops.csv                     Every stop you logged or imported, with its sales and weather. The importer can read this file back.
card_visits.csv               Card sales you chose to keep: time, amount and a scrambled card code
plans.csv                     Your what-if plans
plan_results.csv              What each plan's results said, as ranges (p10 low, p50 most likely, p90 high)
plan_results_by_location.csv  The same, for each location
plan_results_text.csv         The written summary, assumptions and warnings of each result
model_accuracy.csv            How well the model did on your past weeks, each time it was fitted
regulars.csv                  Customer groups. The app does not make any yet, so this is empty.

A cell that begins with a ' was written that way so a spreadsheet shows it as text instead of running it.

Not in this download
- Sign-in links and sessions. They are secrets, and only scrambled copies of them are stored.
- The list of simulations waiting or run, which the app uses to run them and to count the daily limit.
- Saved answers from the weather service. The weather of each stop is in stops.csv.
- The model's working figures: its fitted settings, the copies of your stops each fit and run used, and the
  week-by-week spread behind the charts. They are worked out from the stops in stops.csv.
`;
