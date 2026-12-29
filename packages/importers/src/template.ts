/** A starting file for an owner who keeps their own log. Importing it unchanged gives two example stops. */
export const STOPS_TEMPLATE = [
  'date,location,start_time,end_time,gross_sales,orders,sold_out_at,cancelled,cancel_reason,event_flag,event_note,notes',
  '2026-03-02,Library lot,11:30,14:00,543.00,41,,no,,none,,',
  '2026-03-03,Library lot,,,,,,yes,weather,none,,Rained out',
].join('\n') + '\n';
