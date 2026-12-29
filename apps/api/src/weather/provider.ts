import { z } from 'zod';

export type WeatherHour = { temp_c: number | null; precip_mm: number | null; wind_kph: number | null; code: number | null };
export type WeatherQuery = { lat: number; lng: number; date: string; timezone: string };
export type WeatherProvider = { fetchDay: (query: WeatherQuery) => Promise<WeatherHour[]> };

const series = z.array(z.number().nullable()).length(24);
const response = z.object({
  hourly: z.object({ temperature_2m: series, precipitation: series, wind_speed_10m: series, weather_code: series }),
});

// The archive runs a few days behind, so recent days come from the forecast service.
const ARCHIVE_LAG_DAYS = 7;

/** Open-Meteo. The free service is for non-commercial use only; see docs/DECISIONS.md. */
export function openMeteo({ fetch: get = fetch, now = () => new Date(), timeoutMs = 1500 } = {}): WeatherProvider {
  return {
    async fetchDay({ lat, lng, date, timezone }) {
      const age = (now().getTime() - Date.parse(`${date}T00:00:00Z`)) / 86_400_000;
      const url = new URL(age > ARCHIVE_LAG_DAYS
        ? 'https://archive-api.open-meteo.com/v1/archive'
        : 'https://api.open-meteo.com/v1/forecast');
      url.search = new URLSearchParams({
        latitude: String(lat), longitude: String(lng), start_date: date, end_date: date, timezone,
        hourly: 'temperature_2m,precipitation,wind_speed_10m,weather_code',
      }).toString();
      const res = await get(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) throw new Error(`Weather service answered ${res.status}`);
      const { hourly } = response.parse(await res.json());
      return hourly.temperature_2m.map((temp_c, h) => ({
        temp_c, precip_mm: hourly.precipitation[h]!, wind_kph: hourly.wind_speed_10m[h]!, code: hourly.weather_code[h]!,
      }));
    },
  };
}
