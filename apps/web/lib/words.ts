// The words the owner sees for each value the API stores.
import type { Location, Stop } from '@regulars/contracts';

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
