import type { Preset } from './types.ts';

/** Toast's OrderDetails.csv: one row per order. Opened is MM/DD/YYYY HH:MM:SS, and Amount is before tax and tips. */
export const toast: Preset = {
  format: 'toast',
  kind: 'transactions',
  signatures: [['order id', 'order #', 'opened']],
  columns: {
    date: ['opened'],
    amount: ['amount'],
    order_id: ['order id'],
    location: ['location'],
    card_digits: ['last 4 card digits', 'card last 4', 'last 4'],
    card_brand: ['card type', 'card brand'],
  },
  dateOrder: 'mdy',
  skip: [{ headings: ['voided'], values: ['true'], reason: 'Voided order.' }],
};
