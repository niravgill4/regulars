import type { Preset } from './types.ts';

/**
 * Clover's web dashboard Orders report. Order Date holds the time as well as the date.
 * Voided, refunded and unpaid orders are left out.
 */
export const clover: Preset = {
  format: 'clover',
  kind: 'transactions',
  signatures: [['order date', 'order id', 'order total']],
  columns: {
    date: ['order date'],
    amount: ['order total'],
    order_id: ['order id'],
    location: ['device', 'device name'],
  },
  dateOrder: 'mdy',
  skip: [
    { headings: ['order payment state'], values: ['voided'], reason: 'Voided order.' },
    { headings: ['order payment state'], values: ['refunded'], reason: 'Refunded order.' },
    { headings: ['order payment state'], values: ['open'], reason: 'Unpaid order.' },
  ],
};
