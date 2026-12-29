// Regulars measured from card codes, through the API with the real forecast engine. Needs uv.
import { createHash, randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { stops, visits } from '../src/db/schema.ts';
import { localEngine, type Engine } from '../src/engine/run.ts';
import { loadFixtures, readFixture } from '../src/fixtures.ts';
import { seedVendor, setup } from './helpers.ts';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const brewery = readFixture('brewery-event');
const base = `/api/vendors/${brewery.vendor.id}`;
/** 40 people who come often, among people who come once. */
const REGULARS = 40;

/** The fixtures, and what the engine was asked each time. */
async function world() {
  const real = localEngine();
  const asked: Record<string, any>[] = [];
  const engine: Engine = (request) => { asked.push(request); return real(request); };
  const t = await setup({ engine });
  await loadFixtures(t.app, { cookie: await t.cookie() });
  const model = async () => (await t.call('GET', `${base}/model`)).body;

  /** Card sales at the stops since a date, as an import with "keep card visits" would leave them. */
  async function keepCards(perStop: number, since = '2026-11-01', until = '2026-12-31') {
    const rows = (await t.db.select().from(stops).where(eq(stops.vendor_id, brewery.vendor.id)))
      .filter((s) => !s.cancelled && s.date >= since && s.date <= until).sort((a, b) => (a.date + a.id).localeCompare(b.date + b.id));
    const code = (name: string) => createHash('sha256').update(name).digest('hex');
    let turn = 0;
    const kept = rows.flatMap((stop, i) => Array.from({ length: perStop }, (_, j) => ({
      id: randomUUID(), vendor_id: brewery.vendor.id as string, stop_id: stop.id, amount_cents: 1200,
      timestamp: `${stop.date}T12:00:00-06:00`,
      // The first ten sales of a stop are regulars taking turns, the rest are new people.
      customer_key: j < 10 ? code(`regular ${turn++ % REGULARS}`) : code(`once ${i} ${j}`),
    })));
    await t.db.insert(visits).values(kept);
    return kept;
  }
  return { ...t, asked, model, keepCards };
}

describe('regulars from card codes', () => {
  it('adds them beside the rough guess, and takes them away when the card data is deleted', async () => {
    const w = await world();
    const id = randomUUID();
    await w.call('POST', `${base}/model/refresh`, { id });
    const { runNextJob } = await import('../src/jobs/worker.ts');
    while (await runNextJob(w.deps));
    const without = await w.model();
    expect(without.card_regulars).toBeNull();
    expect(without.regulars_estimate.is_guess).toBe(true);

    await w.keepCards(20);
    const withCards = await w.model();
    expect(withCards.card_regulars).toMatchObject({ status: 'ok', to: '2026-12-27' });
    const { paying_by_card, all_customers, card_share, repeat_visit_share } = withCards.card_regulars;
    expect(paying_by_card.p10).toBeLessThanOrEqual(REGULARS);
    expect(paying_by_card.p90).toBeGreaterThanOrEqual(REGULARS);
    expect(card_share).toBeGreaterThan(0);
    expect(card_share).toBeLessThan(1);
    if (all_customers) expect(all_customers.p50).toBeGreaterThanOrEqual(paying_by_card.p50);
    expect(repeat_visit_share.p50).toBeGreaterThan(0);
    // The rough guess is the model's own and does not move.
    expect(withCards.regulars_estimate).toEqual(without.regulars_estimate);

    await w.call('DELETE', `${base}/card-visits`);
    expect((await w.model()).card_regulars).toBeNull();
  });

  it('tells the engine who is the same person as whom, and nothing else about a card', async () => {
    const w = await world();
    const kept = await w.keepCards(12);
    await w.model();
    const request = w.asked.at(-1)!;
    const sent = JSON.stringify(request);
    for (const row of kept.slice(0, 50)) expect(sent).not.toContain(row.customer_key);
    expect(request.card_visits.flatMap((row: any) => row.cards)).toHaveLength(kept.length);
    expect(request.untyped_cards).toEqual([]);
  });

  it('says what is missing when there are too few card sales', async () => {
    const w = await world();
    await w.keepCards(2);
    const model = await w.model();
    expect(model.card_regulars).toMatchObject({ status: 'not_enough' });
    expect(model.card_regulars.reason).toContain('card sales');
  });

  it('says so when the only card codes are old', async () => {
    const w = await world();
    await w.keepCards(20, '2026-01-01', '2026-08-31');
    const model = await w.model();
    expect(model.card_regulars).toMatchObject({ status: 'not_enough' });
    expect(model.card_regulars.reason).toContain('no card codes');
  });

  it('marks codes from a file with no card type, which are shared more', async () => {
    const t = await setup({ engine: async () => { throw new Error('not used'); } });
    const u = await seedVendor(t.call);
    const content = ['Date,Time,Gross Sales,Transaction ID,PAN Suffix', '2026-12-01,11:45,10.00,A,9731'].join('\n');
    await t.call('POST', `${u.base}/imports/commit`, { content, days: { '2026-12-01': u.location.id }, save_cards: true });
    const data = (await t.call('GET', `${u.base}/card-visits`)).body;
    expect(data.sample[0].customer_key).toMatch(/^last4:[0-9a-f]{64}$/);
  });
});
