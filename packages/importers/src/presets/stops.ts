import type { Preset } from './types.ts';

/** The owner's own log: one row per stop. See template.ts. */
export const stops: Preset = {
  format: 'stops',
  kind: 'stops',
  signatures: [['date', 'gross_sales'], ['date', 'gross_sales_cents']],
  columns: {
    date: ['date'],
    location: ['location', 'location_name', 'location_id'],
    time: ['start_time', 'start time', 'start'],
    end_time: ['end_time', 'end time', 'end'],
    amount: ['gross_sales', 'gross_sales_cents', 'gross sales', 'sales'],
    orders: ['orders', 'transactions_count', 'order count'],
    sold_out_at: ['sold_out_at', 'sold out at'],
    cancelled: ['cancelled', 'canceled'],
    cancel_reason: ['cancel_reason', 'cancel reason'],
    event_flag: ['event_flag', 'event'],
    event_note: ['event_note', 'event note'],
    notes: ['notes', 'note'],
    temp_c: ['temp_c'],
    precip_mm: ['precip_mm'],
    wind_kph: ['wind_kph'],
    condition: ['condition'],
  },
};
