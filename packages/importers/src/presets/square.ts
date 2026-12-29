import type { Preset } from './types.ts';

/**
 * Square Dashboard "Transactions CSV" export, one row per payment. The "Items detail" export has the same
 * date, time, gross sales and transaction id headings, so it is read too (one row per item, added up by order).
 * Headings written from memory, not checked against a real file.
 */
export const square: Preset = {
  format: 'square',
  kind: 'transactions',
  signatures: [['date', 'time', 'time zone', 'gross sales', 'transaction id']],
  columns: {
    date: ['date'],
    time: ['time'],
    amount: ['gross sales'],
    order_id: ['transaction id', 'payment id'],
    location: ['location', 'device name'],
    card_digits: ['pan suffix'],
    card_brand: ['card brand'],
  },
  dateOrder: 'mdy',
  refunds: { headings: ['event type'], values: ['refund'] },
};
