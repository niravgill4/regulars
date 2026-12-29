// The words the owner sees for each value the API stores.
import type { ImportField, ImportFormat, Location, Stop } from '@regulars/contracts';

export const LOCATION_TYPES: Record<Location['type'], string> = {
  office: 'Offices', brewery: 'Brewery', event: 'Event', street: 'Street', school: 'School',
  hospital: 'Hospital', construction: 'Construction site', other: 'Other',
};
export const CANCEL_REASONS: Record<NonNullable<Stop['cancel_reason']>, string> = {
  weather: 'Weather', permit: 'Permit', equipment: 'Equipment', low_expected: 'Too quiet to go', other: 'Other',
};
export const CONDITIONS: Record<NonNullable<Stop['weather']['condition']>, string> = {
  clear: 'Clear', cloudy: 'Cloudy', rain: 'Rain', snow: 'Snow', storm: 'Storm', other: 'Other',
};
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const region = (timezone: string) => (/^(America\/(New_York|Chicago|Denver|Phoenix|Los_Angeles|Detroit|Boise|Anchorage|Juneau|Indiana\/.*|Kentucky\/.*|North_Dakota\/.*)|Pacific\/Honolulu|US\/.*)$/.test(timezone) ? 'US' : 'other');
export const usesFahrenheit = (timezone: string) => region(timezone) === 'US';
export const degrees = (c: number, f: boolean) => Math.round(f ? c * 1.8 + 32 : c);

export function weatherText(weather: Stop['weather'], timezone: string) {
  const f = usesFahrenheit(timezone);
  const parts = [
    weather.condition && CONDITIONS[weather.condition],
    weather.temp_c !== null && `${degrees(weather.temp_c, f)}°${f ? 'F' : 'C'}`,
  ].filter(Boolean);
  return parts.length ? parts.join(', ') : null;
}

/** What each column of an imported file can hold. */
export const IMPORT_COLUMNS: Record<ImportField, string> = {
  date: 'Date', time: 'Time', amount: 'Sales amount', order_id: 'Order or receipt number', location: 'Location',
  end_time: 'End time', orders: 'Number of orders', sold_out_at: 'Sold out at', cancelled: 'Cancelled', cancel_reason: 'Why it was cancelled',
  event_flag: 'Event', event_note: 'Event note', notes: 'Notes',
  temp_c: 'Temperature, °C', precip_mm: 'Rain, mm', wind_kph: 'Wind, km/h', condition: 'Sky',
  card_digits: 'Card number, last 4 digits', card_brand: 'Card type',
};
export const IMPORT_SOURCES: Record<ImportFormat, string> = {
  square: 'Square export', toast: 'Toast export', clover: 'Clover export', sumup: 'SumUp export', stops: 'Your own log', generic: 'CSV file',
};

/** Stands under everything the model says (10.6 of the brief). Results carry the server's own copy. */
export const DISCLAIMER = 'Regulars gives estimates based on your own records and a simplified model of customer behavior. Results are ranges, not promises, and can be wrong, especially for new locations or changes outside your past experience. This is not financial, legal, or business advice. Check changes against your own judgment, permits, and local rules before acting.';
