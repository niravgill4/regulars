import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { StopCreate } from '@regulars/contracts';
import type { Hono } from 'hono';

export const FIXTURES = ['office-lunch', 'brewery-event', 'route-rotating'] as const;
const root = new URL('../../../fixtures/', import.meta.url);
const read = (path: string) => readFileSync(fileURLToPath(new URL(path, root)), 'utf8');

export function readFixture(slug: string) {
  const { vendor, trucks, locations } = JSON.parse(read(`${slug}/vendor.json`));
  const [header, ...lines] = read(`${slug}/stops.csv`).trim().split(/\r?\n/);
  const columns = header!.split(',');
  const stops: StopCreate[] = lines.map((line) => {
    // Fixture values never contain commas. Real imports are the importers package's job.
    const cell = Object.fromEntries(line.split(',').map((value, i) => [columns[i]!, value === '' ? null : value]));
    const number = (key: string) => (cell[key] == null ? null : Number(cell[key]));
    const { temp_c, precip_mm, wind_kph, condition, ...rest } = cell;
    return {
      ...rest,
      gross_sales_cents: number('gross_sales_cents'),
      transactions_count: number('transactions_count'),
      cancelled: cell.cancelled === 'true',
      weather: { temp_c: number('temp_c'), precip_mm: number('precip_mm'), wind_kph: number('wind_kph'), condition },
    } as StopCreate;
  });
  return { vendor, trucks, locations, stops };
}

/** `headers` carries the session of the owner who will own the vendors. */
export async function loadFixtures(app: Hono, headers: Record<string, string>) {
  const results = [];
  for (const slug of FIXTURES) {
    const { vendor, trucks, locations, stops } = readFixture(slug);
    const tally = { slug, vendorId: vendor.id as string, created: 0, unchanged: 0 };
    const post = async (path: string, body: unknown) => {
      const res = await app.request(`http://localhost${path}`, {
        method: 'POST', headers: { host: 'localhost', 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
      });
      if (res.status === 201) tally.created++;
      else if (res.status === 200) tally.unchanged++;
      else throw new Error(`${slug} ${path}: ${res.status} ${await res.text()}`);
    };
    const base = `/api/vendors/${vendor.id}`;
    await post('/api/vendors', vendor);
    for (const truck of trucks) await post(`${base}/trucks`, truck);
    for (const location of locations) await post(`${base}/locations`, location);
    for (const stop of stops) await post(`${base}/stops`, stop);
    results.push(tally);
  }
  return results;
}
