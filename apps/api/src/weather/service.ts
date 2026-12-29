import { and, eq } from 'drizzle-orm';
import type { Stop } from '@regulars/contracts';
import { owners, weatherCache } from '../db/schema.ts';
import type { AppDeps } from '../routes/context.ts';
import type { WeatherHour } from './provider.ts';

// About 1 km. A home-based business is not pinpointed to the weather service.
const round = (n: number) => Math.round(n * 100) / 100;

/** WMO weather codes, grouped into the conditions the app shows. */
function condition(code: number): NonNullable<Stop['weather']['condition']> {
  if (code <= 1) return 'clear';
  if (code <= 48) return 'cloudy';
  if (code <= 67 || (code >= 80 && code <= 82)) return 'rain';
  if (code <= 77 || code === 85 || code === 86) return 'snow';
  if (code >= 95) return 'storm';
  return 'other';
}

function summarise(hours: WeatherHour[], start: string | null, end: string | null) {
  const from = start ? Number(start.slice(0, 2)) : 0;
  // An end of 14:00 excludes the 14:00 hour. Stops past midnight are cut off at midnight.
  let to = end ? Math.ceil((Number(end.slice(0, 2)) * 60 + Number(end.slice(3))) / 60) : 24;
  if (to <= from) to = 24;
  const window = hours.slice(from, to);
  const pick = (key: keyof WeatherHour) => window.map((h) => h[key]).filter((v): v is number => v !== null);
  const [temps, rain, wind, codes] = [pick('temp_c'), pick('precip_mm'), pick('wind_kph'), pick('code')];
  if (!temps.length && !rain.length) return null;
  const tenth = (n: number) => Math.round(n * 10) / 10;
  return {
    temp_c: temps.length ? tenth(temps.reduce((a, b) => a + b, 0) / temps.length) : null,
    precip_mm: rain.length ? tenth(rain.reduce((a, b) => a + b, 0)) : null,
    wind_kph: wind.length ? Math.max(...wind) : null,
    condition: codes.length ? condition(Math.max(...codes)) : null,
    weather_source: 'auto' as const,
  };
}

type Query = {
  /** The account asking. Nothing is saved for one that has been deleted. */
  ownerId: string | null;
  lat: number | null; lng: number | null; date: string; timezone: string; start: string | null; end: string | null;
};

/** Returns null whenever weather cannot be filled. Logging a stop never depends on it. */
export async function lookupWeather({ db, weather, now }: AppDeps, query: Query) {
  if (!weather || query.lat === null || query.lng === null) return null;
  const key = { lat: round(query.lat), lng: round(query.lng), date: query.date, timezone: query.timezone };
  try {
    const [cached] = await db.select().from(weatherCache).where(and(
      eq(weatherCache.lat, key.lat), eq(weatherCache.lng, key.lng),
      eq(weatherCache.date, key.date), eq(weatherCache.timezone, key.timezone),
    ));
    let hours = cached?.hours as WeatherHour[] | undefined;
    if (!hours) {
      hours = await weather.fetchDay(key);
      // Today's later hours are still a forecast, so only finished days are kept.
      if (Date.parse(`${key.date}T00:00:00Z`) < now().getTime() - 2 * 86_400_000) {
        const row = { ...key, hours, fetched_at: now().toISOString() };
        // Holding the account row makes this wait for a deletion under way, and then save nothing.
        await db.transaction(async (tx) => {
          const [owner] = await tx.select({ id: owners.id }).from(owners).where(eq(owners.id, query.ownerId ?? '')).for('key share');
          if (owner) await tx.insert(weatherCache).values(row).onConflictDoNothing();
        });
      }
    }
    return summarise(hours, query.start, query.end);
  } catch (error) {
    console.warn('Weather lookup failed:', error instanceof Error ? error.name : 'unknown error');
    return null;
  }
}
