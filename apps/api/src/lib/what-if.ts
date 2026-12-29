// Turns stored rows and engine output into the shapes in packages/contracts/src/scenarios.ts.
import type { Limitation, Run, ScenarioChange, ScheduleSlot, CalibrationSummary, Weekday } from '@regulars/contracts';
import type { calibrationRecords, jobs } from '../db/schema.ts';

export const DISCLAIMER = 'Regulars gives estimates based on your own records and a simplified model of customer behavior. '
  + 'Results are ranges, not promises, and can be wrong, especially for new locations or changes outside your past '
  + 'experience. This is not financial, legal, or business advice. Check changes against your own judgment, permits, '
  + 'and local rules before acting.';

const LIMITATIONS: Record<string, string> = {
  single_location: 'You have one location, so there are no figures for regular visits or for trade-offs between places.',
  revenue_only: 'No order counts were logged, so the model was fitted on sales alone.',
  no_sales_figures: 'No sales figures were logged, so money is not forecast.',
  missing_weather: 'Some stops have no weather recorded. They are treated as dry.',
  location_without_history: 'One of your locations has no stops yet.',
  no_backtest: 'There is not enough history to test the model on past weeks.',
  ranges_widened: 'The model was too sure of itself on your past weeks, so its ranges have been widened.',
  fit_not_settled: 'The model could not settle on a fit. Treat the figures with extra care.',
  high_error: 'The model was often far off on your past weeks.',
};
export const limitations = (codes: string[]): Limitation[] => codes.map((code) => ({ code, message: LIMITATIONS[code] ?? code }));

const DAYS: Record<Weekday, string> = {
  Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday',
};

/** One plain sentence for a change. slots is today's weekly pattern: a moved stop keeps its hours. */
export function describeChange(change: ScenarioChange, name: (id: string) => string, slots: ScheduleSlot[]) {
  switch (change.type) {
    case 'move_stop': {
      const slot = slots.find((s) => s.location_id === change.from_location && s.weekday === change.weekday
        && (!change.truck_id || s.truck_id === change.truck_id));
      const hours = slot?.start_time && slot.end_time ? `, ${slot.start_time} to ${slot.end_time}` : '';
      return `Move ${DAYS[change.weekday]} from ${name(change.from_location)} to ${name(change.to_location)}${hours}`;
    }
    case 'add_stop':
      return `Add a ${DAYS[change.weekday]} stop at ${name(change.location_id)}, ${change.start} to ${change.end}`;
    case 'drop_stop':
      return `Drop the ${DAYS[change.weekday]} stop at ${name(change.location_id)}`;
    case 'change_hours':
      return `Change ${DAYS[change.weekday]} hours at ${name(change.location_id)} to ${change.start} to ${change.end}`;
    case 'change_prices':
      return `${change.percent > 0 ? 'Raise' : 'Lower'} prices by ${Math.abs(change.percent)}%`;
    case 'skip_weather_days':
      return `Stay home when more than ${change.threshold_mm} mm of rain is expected`;
  }
}

export type JobRow = typeof jobs.$inferSelect;

const STATUS_LINE = {
  waiting: 'Waiting to start',
  learning: 'Learning from your past stops',
  simulating: 'Simulating the next 12 weeks',
  writing: 'Writing the summary',
};

export function toRun(job: JobRow): Run {
  const step = job.status === 'queued' ? 'waiting' : job.status === 'running' ? (job.step ?? 'waiting') : null;
  const error = job.status === 'failed'
    ? { code: job.error_code ?? 'engine_failed', message: job.error_message ?? 'The simulation could not finish.' } : null;
  return {
    id: job.id, status: job.status, step, error,
    message: step ? STATUS_LINE[step] : (error?.message ?? 'Done'),
    created_at: job.created_at, finished_at: job.finished_at,
  };
}

export function toCalibration(row: Pick<typeof calibrationRecords.$inferSelect, keyof CalibrationSummary>): CalibrationSummary {
  const { run_at, holdout_weeks, mape_revenue, mape_stops, mape_regular_visits, coverage_p10_p90, bias,
    data_stops_used, data_locations_used, status } = row;
  return {
    run_at, holdout_weeks, mape_revenue, mape_stops, mape_regular_visits, coverage_p10_p90, bias,
    data_stops_used, data_locations_used, status,
  };
}
