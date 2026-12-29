import type { Preset } from './types.ts';

/** SumUp dashboard sales or transaction report: one row per item, Price (Gross) is the line total. */
export const sumup: Preset = {
  format: 'sumup',
  kind: 'transactions',
  signatures: [['transaction id', 'price (gross)'], ['transaction id', 'payment method', 'status']],
  columns: {
    date: ['date'],
    time: ['time'],
    amount: ['price (gross)', 'total', 'amount (gross)', 'amount'],
    order_id: ['transaction id'],
    card_digits: ['last 4 digits', 'card last 4 digits'],
    card_brand: ['card type'],
  },
  dateOrder: 'dmy',
  skip: [{ headings: ['status'], values: ['failed', 'cancelled', 'pending', 'declined'], reason: 'Payment did not go through.' }],
  refunds: { headings: ['type', 'transaction type'], values: ['refund', 'chargeback'] },
};
