import type { Preset } from './types.ts';

/** Any sales file. The owner corrects the guesses on the mapping step. */
export const generic: Preset = {
  format: 'generic',
  kind: 'transactions',
  signatures: [],
  columns: {
    date: ['date', 'transaction date', 'sale date', 'order date', 'timestamp', 'date time', 'datetime', 'created at'],
    time: ['time', 'transaction time', 'sale time'],
    amount: ['amount', 'total', 'gross sales', 'gross', 'sales', 'price', 'order total', 'total amount'],
    order_id: ['order id', 'transaction id', 'receipt number', 'receipt no', 'order number', 'order #', 'invoice number'],
    location: ['location', 'location name', 'device', 'device name', 'register', 'site'],
    card_digits: ['pan suffix', 'last 4 card digits', 'last 4 digits', 'card last 4', 'last 4', 'last4'],
    card_brand: ['card brand', 'card type'],
  },
};
