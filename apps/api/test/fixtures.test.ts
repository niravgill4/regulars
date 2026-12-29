import { describe, expect, it } from 'vitest';
import { FIXTURES, loadFixtures, readFixture } from '../src/fixtures.ts';
import { setup } from './helpers.ts';

const weeks = (dates: string[]) => (Date.parse(dates.at(-1)!) - Date.parse(dates[0]!)) / (7 * 86_400_000);

describe('synthetic vendors', () => {
  it('load through the API, and loading again adds nothing', async () => {
    const { app, call, cookie } = await setup();
    const headers = { cookie: await cookie() };
    const first = await loadFixtures(app, headers);
    const again = await loadFixtures(app, headers);
    expect(again.map((r) => [r.created, r.unchanged])).toEqual(first.map((r) => [0, r.created]));
    for (const [i, slug] of FIXTURES.entries()) {
      const res = await call('GET', `/api/vendors/${first[i]!.vendorId}/stops?limit=1000`);
      expect(res.body.total).toBe(readFixture(slug).stops.length);
    }
    // Hundreds of requests: about 4 seconds alone, and past the usual 5 when the other test files run beside it.
  }, 30_000);

  // Part 6.3 thresholds: each vendor exists to exercise a different data state.
  it.each([
    ['office-lunch', 2, 12, 30],
    ['brewery-event', 4, 12, 30],
  ])('%s has enough history to fit', (slug, places, minWeeks, minStops) => {
    const { locations, stops } = readFixture(slug);
    const ran = stops.filter((s) => !s.cancelled);
    expect(locations).toHaveLength(places);
    expect(ran.length).toBeGreaterThanOrEqual(minStops);
    expect(weeks(ran.map((s) => s.date).sort())).toBeGreaterThanOrEqual(minWeeks - 1);
  });

  it('route-rotating is still in the learning state', () => {
    const { locations, stops } = readFixture('route-rotating');
    expect(locations).toHaveLength(6);
    expect(stops.length).toBeLessThan(20);
    expect(weeks(stops.map((s) => s.date).sort())).toBeLessThan(8);
  });
});
