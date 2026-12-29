import { describe, expect, it, vi } from 'vitest';
import { openMeteo, type WeatherProvider } from '../src/weather/provider.ts';
import { seedVendor, setup } from './helpers.ts';

// Hours 11, 12 and 13 fall inside an 11:30-14:00 stop.
const day = Array.from({ length: 24 }, (_, h) => ({
  temp_c: h, precip_mm: h === 12 || h === 13 ? 1.5 : h === 20 ? 40 : 0, wind_kph: h === 13 ? 22 : 10, code: h === 12 ? 61 : 3,
}));
const fake = () => {
  const fetchDay = vi.fn<WeatherProvider['fetchDay']>(async () => day);
  return { fetchDay };
};

describe('weather auto-fill', () => {
  it('summarises the service hours only, and sends rounded coordinates', async () => {
    const weather = fake();
    const { call } = await setup({ weather });
    const { base, stop } = await seedVendor(call);
    const res = await call('POST', `${base}/stops`, stop());
    expect(res.body.weather).toEqual({ temp_c: 12, precip_mm: 3, wind_kph: 22, condition: 'rain', source: 'auto' });
    expect(weather.fetchDay).toHaveBeenCalledWith({ lat: 41.88, lng: -87.63, date: '2026-12-21', timezone: 'America/Chicago' });
  });

  it('caches one day per place', async () => {
    const weather = fake();
    const { call } = await setup({ weather });
    const { base, stop } = await seedVendor(call);
    await call('POST', `${base}/stops`, stop());
    await call('POST', `${base}/stops`, stop({ start_time: '17:00', end_time: '20:00' }));
    expect(weather.fetchDay).toHaveBeenCalledTimes(1);
  });

  it("keeps the owner's own weather, including after a later edit", async () => {
    const weather = fake();
    const { call } = await setup({ weather });
    const { base, stop } = await seedVendor(call);
    const body = stop({ weather: { precip_mm: 0, condition: 'clear' } });
    expect((await call('POST', `${base}/stops`, body)).body.weather).toMatchObject({ condition: 'clear', source: 'manual' });
    const moved = await call('PATCH', `${base}/stops/${body.id}`, { date: '2026-12-20' });
    expect(moved.body.weather).toMatchObject({ condition: 'clear', source: 'manual' });
    expect(weather.fetchDay).not.toHaveBeenCalled();
  });

  it('refreshes automatic weather when the stop moves to another day', async () => {
    const weather = fake();
    const { call } = await setup({ weather });
    const { base, stop } = await seedVendor(call);
    const body = stop();
    await call('POST', `${base}/stops`, body);
    await call('PATCH', `${base}/stops/${body.id}`, { date: '2026-12-20' });
    expect(weather.fetchDay).toHaveBeenCalledTimes(2);
  });

  it('still saves the stop when the weather service fails', async () => {
    const { call } = await setup({ weather: { fetchDay: async () => { throw new Error('offline'); } } });
    const { base, stop } = await seedVendor(call);
    const res = await call('POST', `${base}/stops`, stop());
    expect(res.status).toBe(201);
    expect(res.body.weather.source).toBeNull();
  });
});

describe('Open-Meteo provider', () => {
  const hourly = {
    time: Array.from({ length: 24 }, (_, h) => `2026-12-21T${String(h).padStart(2, '0')}:00`),
    temperature_2m: Array(24).fill(1), precipitation: Array(24).fill(0),
    wind_speed_10m: Array(24).fill(5), weather_code: Array(24).fill(0),
  };
  const run = async (date: string) => {
    const get = vi.fn<typeof fetch>(async () => Response.json({ hourly }));
    const hours = await openMeteo({ fetch: get, now: () => new Date('2026-12-29T12:00:00Z') })
      .fetchDay({ lat: 41.88, lng: -87.63, date, timezone: 'America/Chicago' });
    return { url: new URL(String(get.mock.calls[0]![0])), hours };
  };

  it('uses the archive for old dates and the forecast service for recent ones', async () => {
    const old = await run('2026-11-02');
    expect(old.url.host).toBe('archive-api.open-meteo.com');
    expect(old.url.searchParams.get('start_date')).toBe('2026-11-02');
    expect((await run('2026-12-28')).url.host).toBe('api.open-meteo.com');
  });

  it('returns 24 hours in local time', async () => {
    const { hours, url } = await run('2026-12-21');
    expect(url.searchParams.get('timezone')).toBe('America/Chicago');
    expect(hours).toHaveLength(24);
    expect(hours[0]).toEqual({ temp_c: 1, precip_mm: 0, wind_kph: 5, code: 0 });
  });
});

describe('a create resent while the first is still waiting for weather', () => {
  it('saves one stop and answers both', async () => {
    const slow: WeatherProvider = { fetchDay: () => new Promise((resolve) => setTimeout(() => resolve(day), 20)) };
    const { call } = await setup({ weather: slow });
    const { base, stop } = await seedVendor(call);
    const body = stop();
    const answers = await Promise.all([call('POST', `${base}/stops`, body), call('POST', `${base}/stops`, body)]);
    expect(answers.map((a) => a.status).sort()).toEqual([200, 201]);
    expect((await call('GET', `${base}/stops`)).body.total).toBe(1);
  });
});
