// What-if scenarios, the background runs and their results (build prompt 3.1, 5.8, 7.4 #7 to #9).
// Every forecast figure is a range. A null figure means the records can't support it: show it as
// not available, never as zero.
import { z } from 'zod';
import { localTime } from './time.ts';

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export const CHANGE_TYPES = ['move_stop', 'add_stop', 'drop_stop', 'change_hours', 'change_prices', 'skip_weather_days'] as const;
export const FORECAST_WEEKS = 12;
export const DAILY_RUN_LIMIT = 20;

const id = z.uuid();
const weekday = z.enum(WEEKDAYS, { error: 'Pick a day of the week.' });
/** Only needed with more than one truck. Without it the change applies to whichever truck has that stop. */
const truck = { truck_id: id.optional() };
const time = localTime;

export const scenarioChange = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('move_stop'), from_location: id, to_location: id, weekday, ...truck }),
  z.strictObject({ type: z.literal('add_stop'), location_id: id, weekday, start: time, end: time, ...truck }),
  z.strictObject({ type: z.literal('drop_stop'), location_id: id, weekday, ...truck }),
  z.strictObject({ type: z.literal('change_hours'), location_id: id, weekday, start: time, end: time, ...truck }),
  z.strictObject({
    type: z.literal('change_prices'),
    /** 10 means prices go up 10%. */
    percent: z.number().min(-50, 'Prices can go down by 50% at most.').max(100, 'Prices can go up by 100% at most.')
      .refine((n) => n !== 0, 'Enter a price change other than 0%.'),
  }),
  z.strictObject({
    type: z.literal('skip_weather_days'),
    /** The truck stays home when more rain than this is expected that day, in millimetres. */
    threshold_mm: z.number().min(0).max(200),
  }),
]);

export const scenarioChanges = z.array(scenarioChange).min(1, 'Add at least one change.').max(40, 'Try 40 changes at most.')
  .refine((list) => ['change_prices', 'skip_weather_days'].every((t) => list.filter((c) => c.type === t).length < 2),
    'Use one price change and one rain rule at most.');

const name = z.string().trim().min(1).max(120);
export const scenarioCreate = z.strictObject({ id, name, changes: scenarioChanges });
export const scenarioPatch = z.strictObject({ name, changes: scenarioChanges }).partial();
export const scenarioDuplicate = z.strictObject({ id, name: name.optional() });
export const scenarioPreview = z.strictObject({ changes: scenarioChanges });
export const runRequest = z.strictObject({ id });

export type ScenarioChange = z.infer<typeof scenarioChange>;
export type ScenarioCreate = z.input<typeof scenarioCreate>;
export type ScenarioPatch = z.input<typeof scenarioPatch>;
export type ScenarioDuplicate = z.input<typeof scenarioDuplicate>;
export type Weekday = (typeof WEEKDAYS)[number];

export type Range = { p10: number; p50: number; p90: number };

export type RunStatus = 'queued' | 'running' | 'done' | 'failed';
/** One background job. Poll until status is done or failed. */
export type Run = {
  id: string;
  status: RunStatus;
  /** A plain status line to show as it is. */
  message: string;
  step: 'waiting' | 'learning' | 'simulating' | 'writing' | null;
  error: { code: 'not_enough_data' | 'invalid_change' | 'engine_failed' | 'interrupted'; message: string } | null;
  created_at: string;
  finished_at: string | null;
};

export type Confidence = { level: 'normal' | 'low'; reasons: string[] };

export type Scenario = {
  id: string;
  vendor_id: string;
  name: string;
  changes: ScenarioChange[];
  /** One plain sentence per change. */
  summary: string[];
  status: 'draft' | RunStatus;
  run: Run | null;
  result_id: string | null;
  /** The last result's headline, for the list. Differences from today's schedule, per week. */
  headline: { revenue_cents: Range | null; regular_visits: Range | null; confidence: Confidence['level'] } | null;
  created_at: string;
  updated_at: string;
};
export type ScenarioList = { items: Scenario[] };

/** One stop in the weekly pattern that forecasts carry forward. */
export type ScheduleSlot = {
  truck_id: string;
  location_id: string;
  weekday: Weekday;
  start_time: string | null;
  end_time: string | null;
  /** Share of recent weeks with this stop, 0 to 1. */
  share: number;
};
export type Missing = { weeks: number; stops: number };
export type Schedule = { slots: ScheduleSlot[]; missing: Missing };
export type ScenarioPreview = { summary: string[]; slots: ScheduleSlot[]; confidence: Confidence; missing: Missing };

/** One typical week. */
export type WeeklyForecast = {
  revenue_cents: Range | null;
  stops: Range;
  orders: Range | null;
  /** Every order counts as one visit, so this equals orders. Null with a single location. */
  regular_visits: Range | null;
  /** Sales lost because the truck could not serve everyone. */
  unmet_revenue_cents: Range | null;
};
/** Share of today's regulars still coming after 4 and 12 weeks. 1 is the same number as today. */
export type Retention = { '4': Range | null; '12': Range | null };
export type Forecast = { weekly: WeeklyForecast; retention: Retention };

export type LocationEffect = {
  location_id: string;
  name: string;
  /** Average week over the 12 weeks. Zero means the schedule has no stop there. */
  baseline: { revenue_cents: Range | null; orders: Range | null };
  scenario: { revenue_cents: Range | null; orders: Range | null };
  delta: { revenue_cents: Range | null; orders: Range | null };
  effect: 'gains' | 'loses' | 'unchanged';
};

export type Limitation = { code: string; message: string };

export type CalibrationSummary = {
  run_at: string;
  holdout_weeks: number;
  /** Shares, so 0.12 is 12%. Null when there was nothing to score. */
  mape_revenue: number | null;
  mape_stops: number | null;
  mape_regular_visits: number | null;
  coverage_p10_p90: number | null;
  bias: number | null;
  data_stops_used: number;
  data_locations_used: number;
  status: 'learning' | 'basic' | 'ready' | 'stale';
};

/** One rough, wide figure for how many people the regulars are. Always label it a guess. */
export type RegularsEstimate = { estimated: Range; is_guess: true };

/**
 * Repeat visits and regulars measured from card codes over the 8 weeks to the latest stop.
 * A regular here came on 3 or more different days. `not_enough` says why there is no figure.
 */
export type CardRegulars =
  | { status: 'not_enough'; reason: string }
  | {
    status: 'ok';
    from: string;
    to: string;
    stops: number;
    stops_with_cards: number;
    card_sales: number;
    /** Share of orders that carry a card code. Null when no order counts were logged. */
    card_share: number | null;
    /** Regulars among people who pay with a card that has a code. */
    paying_by_card: Range;
    /** All regulars, allowing for those who pay another way. Null when too few sales carry a code. */
    all_customers: Range | null;
    /** Share of card visits by someone who had already come in these weeks, 0 to 1. */
    repeat_visit_share: Range;
    /** How often each card-paying regular comes. Null when there are very few of them. */
    visits_per_4_weeks: Range | null;
    /** Card-paying regulars against the 8 weeks before: -0.1 is 10% fewer. Null without 16 weeks of card codes. */
    change: Range | null;
    assumptions: string[];
  };

/**
 * One week's sales over every simulated draw and week, the same draws as `weekly.revenue_cents`.
 * Bin i runs from start_cents + i * bin_cents up to the next one. Each array sums to 1.
 */
export type WeeklyDistribution = { bin_cents: number; start_cents: number; baseline: number[]; scenario: number[] };

export type Narrative = { text: string; source: 'llm' | 'template' };

export type Result = {
  id: string;
  scenario_id: string;
  created_at: string;
  weeks: number;
  draws: number;
  changes: ScenarioChange[];
  summary: string[];
  confidence: Confidence;
  data_state: 'basic' | 'ready';
  stale: boolean;
  stale_message: string | null;
  baseline: Forecast;
  scenario: Forecast;
  /** Scenario minus today's schedule, per average week. */
  delta: {
    revenue_cents: Range | null;
    stops: Range;
    orders: Range | null;
    regular_visits: Range | null;
    retention: Retention;
  };
  /**
   * Share (0 to 1) of paired simulations where average weekly sales with the change beat today's
   * schedule. Ties count half. Null without sales figures, and on results made before it was added.
   */
  better_share: number | null;
  /** Null when `better_share` is. */
  weekly_distribution: WeeklyDistribution | null;
  /** Empty with a single location. */
  by_location: LocationEffect[];
  regulars_estimate: RegularsEstimate | null;
  calibration: CalibrationSummary;
  limitations: Limitation[];
  assumptions: string[];
  narrative: Narrative;
  disclaimer: string;
  /** Share of model runs where the change beat today's schedule on weekly sales, 0 to 1. Null in results made before this was kept. */
  better_share: number | null;
  /** How often each weekly sales total came up, in equal steps from `start_cents`. Null like `better_share`. */
  weekly_distribution: { bin_cents: number; start_cents: number; baseline: number[]; scenario: number[] } | null;
};

/** What the model expected one week to take. `week` is its Monday, YYYY-MM-DD. */
export type WeekRange = Range & { week: string };
export type WeeklySales = {
  /**
   * The backtest weeks behind mape_revenue and coverage_p10_p90, with what happened. Each is the
   * 7 days around that Monday, ending on the weekday of the last stop fitted.
   */
  past: (WeekRange & { actual_cents: number })[];
  /** The coming 12 weeks if the current schedule carries on. */
  next: WeekRange[];
};

/** What the model currently knows, for the home screen and the Scenarios list. */
export type ModelStatus = {
  data_state: 'learning' | 'basic' | 'ready' | null;
  missing: Missing;
  stale: boolean;
  stale_message: string | null;
  /** False when stops have changed since the last calibration. Call refresh then. */
  up_to_date: boolean;
  calibration: CalibrationSummary | null;
  regulars_estimate: RegularsEstimate | null;
  came_last_4_weeks: Range | null;
  /** Null without a calibration or sales figures, and until a calibration made before this was added is redone. */
  weekly_sales: WeeklySales | null;
  /** Null when no card visits are kept. Measured, so prefer it over regulars_estimate when `ok`. */
  card_regulars: CardRegulars | null;
  limitations: Limitation[];
  assumptions: string[];
  simple_averages: {
    stops: number;
    revenue_per_stop_cents: number | null;
    orders_per_stop: number | null;
  };
  /** Sales by week (`week` is its Monday): what the model expected in the weeks it was tested on, and the weeks ahead if nothing changes. */
  weekly_sales: {
    past: { week: string; actual_cents: number; p10: number; p50: number; p90: number }[];
    next: { week: string; p10: number; p50: number; p90: number }[];
  } | null;
  run: Run | null;
};
