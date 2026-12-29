// Stands in for the what-if endpoints (docs/API.md), so the screens can be tested in every state
// without waiting for a simulation. Everything else still goes to the real API.
import type { Page, Route } from '@playwright/test';
import type { ModelStatus, Range, Result, Run, Scenario, ScenarioChange, ScheduleSlot } from '@regulars/contracts';

const r = (p10: number, p50: number, p90: number): Range => ({ p10, p50, p90 });
const calibration = {
  run_at: '2026-12-29T00:00:00Z', holdout_weeks: 8, mape_revenue: 0.12, mape_stops: 0.05, mape_regular_visits: 0.1, coverage_p10_p90: 0.875, bias: 0.02,
  data_stops_used: 24, data_locations_used: 2, status: 'basic' as const,
};
const WEEK = { revenue_cents: r(212000, 251000, 298000), stops: r(2, 3, 3), orders: r(161, 188, 221), regular_visits: r(161, 188, 221), unmet_revenue_cents: r(0, 3000, 9000) };

/** Mondays from `from` weeks after the coming one, so negative numbers are past weeks. */
const monday = (from: number) => {
  const day = new Date();
  day.setUTCDate(day.getUTCDate() + ((8 - day.getUTCDay()) % 7) + from * 7);
  return day.toISOString().slice(0, 10);
};
const weeklySales = () => ({
  // Eight weeks back, one of them (the third) above its range: 7 of 8, as coverage_p10_p90 says.
  past: [228000, 261000, 312000, 240000, 219000, 282000, 255000, 247000].map((actual_cents, i) => ({ week: monday(i - 8), actual_cents, ...r(212000, 251000, 298000) })),
  next: Array.from({ length: 12 }, (_, i) => ({ week: monday(i), ...r(212000, 251000, 298000) })),
});
/** A bell shape with a range's own middle and spread, in 36 bins from $1,500 to $3,300. */
const shares = ({ p10, p50, p90 }: Range) => {
  const weights = Array.from({ length: 36 }, (_, i) => {
    const x = 150000 + i * 5000 + 2500;
    return Math.exp(-0.5 * ((x - p50) / (((x < p50 ? p50 - p10 : p90 - p50)) / 1.2816)) ** 2);
  });
  const total = weights.reduce((a, b) => a + b, 0);
  return weights.map((w) => w / total);
};
const CHANGED_REVENUE = r(195000, 247000, 303000);

export type WhatIf = {
  /** How runs end. 'going' never ends. */
  ends: 'done' | 'failed' | 'going';
  model: Partial<ModelStatus>;
  result: Partial<Result>;
  /** Answer these paths with an error, or 'down' for no answer. */
  refuse: Record<string, { status: number; code: string; message: string; fields?: Record<string, string> } | 'down'>;
  scenarios: Scenario[];
  sent: { method: string; path: string; body: unknown }[];
  /** What one plan's result says, by the plan's name. Goes over `result`. */
  byName: Record<string, Partial<Result>>;
  /** Puts a saved plan on the server. Place 0 is where Thursdays are spent now, place 1 is Office Park on Tuesdays. */
  add: (name: string, changes: (places: string[]) => ScenarioChange[], status?: 'done' | 'draft') => Scenario;
};

export async function whatIf(page: Page, start: Partial<WhatIf> = {}): Promise<WhatIf> {
  const state: WhatIf = { ends: 'done', model: {}, result: {}, refuse: {}, scenarios: [], sent: [], byName: {}, add: () => { throw new Error('not ready'); }, ...start };
  const polls = new Map<string, number>();
  const vendor = await page.evaluate(async () => ((await (await fetch('/api/vendors')).json()) as { items: { id: string }[] }).items[0]!.id);
  const locations = async () => page.evaluate(async (v) => ((await (await fetch(`/api/vendors/${v}/locations`)).json()) as { items: { id: string; name: string }[] }).items, vendor);
  const truck = await page.evaluate(async (v) => ((await (await fetch(`/api/vendors/${v}/trucks`)).json()) as { items: { id: string }[] }).items[0]!.id, vendor);
  const places = (await locations()).sort((a) => (a.name === 'Office Park' ? 1 : -1));
  const slots: ScheduleSlot[] = [
    { truck_id: truck, location_id: places[0]!.id, weekday: 'Thu', start_time: '17:00', end_time: '21:00', share: 1 },
    { truck_id: truck, location_id: places[1]!.id, weekday: 'Tue', start_time: '11:30', end_time: '14:00', share: 0.9 },
  ];
  const name = (id: string) => places.find((p) => p.id === id)?.name ?? 'A new place';
  const say = (c: ScenarioChange) => (c.type === 'move_stop' ? `Move ${c.weekday} from ${name(c.from_location)} to ${name(c.to_location)}.` : c.type === 'change_prices' ? `Raise prices by ${c.percent}%.` : c.type === 'drop_stop' ? `Stop going to ${name(c.location_id)} on ${c.weekday}.` : c.type);
  const run = (status: Run['status'], message: string): Run => ({ id: crypto.randomUUID(), status, message, step: 'simulating', error: status === 'failed' ? { code: 'engine_failed', message: 'The simulation stopped partway. Try running it again.' } : null, created_at: '2026-12-29T00:00:00Z', finished_at: null });

  const result = (s: Scenario): Result => ({
    id: s.result_id!, scenario_id: s.id, created_at: '2026-12-29T18:00:00Z', weeks: 12, draws: 500, changes: s.changes, summary: s.summary,
    confidence: { level: 'low', reasons: ['Office Park has too few stops to know well.'] }, data_state: 'basic', stale: false, stale_message: null,
    baseline: { weekly: WEEK, retention: { '4': r(0.9, 0.95, 1), '12': r(0.8, 0.9, 0.98) } },
    scenario: { weekly: { ...WEEK, revenue_cents: CHANGED_REVENUE }, retention: { '4': r(0.82, 0.91, 0.98), '12': r(0.7, 0.85, 0.97) } },
    delta: { revenue_cents: r(-18000, -4000, 6000), stops: r(0, 0, 0), orders: r(-3, -1, 1), regular_visits: r(-3, -1, 1), retention: { '4': r(-0.08, -0.04, 0), '12': r(-0.1, -0.05, 0) } },
    better_share: 0.3, weekly_distribution: { bin_cents: 5000, start_cents: 150000, baseline: shares(WEEK.revenue_cents), scenario: shares(CHANGED_REVENUE) },
    by_location: places.map((p, i) => ({
      location_id: p.id, name: p.name, baseline: { revenue_cents: r(1, 2, 3), orders: null }, scenario: { revenue_cents: r(1, 2, 3), orders: null },
      delta: { revenue_cents: i ? r(82000, 96000, 110000) : r(-112000, -100000, -91000), orders: null }, effect: i ? 'gains' : 'loses',
    })),
    regulars_estimate: { estimated: r(60, 110, 210), is_guess: true }, calibration,
    limitations: [{ code: 'single_group', message: 'Daily totals can’t show how many people are regulars.' }],
    assumptions: ['Between 60% and 90% of the regulars at the old stop follow you to the new one.', 'Prices stay as they are.'],
    narrative: { source: 'template', text: 'Moving Thursday could change weekly sales by −$180 to +$60, most likely −$40.\n\nRiverside loses what it sold on Thursdays, and most of that moves to the new stop.' },
    disclaimer: 'Regulars gives estimates based on your own records and a simplified model of customer behavior. Results are ranges, not promises, and can be wrong, especially for new locations or changes outside your past experience. This is not financial, legal, or business advice. Check changes against your own judgment, permits, and local rules before acting.',
    ...state.result, ...state.byName[s.name],
  });

  const make = (id: string, title: string, changes: ScenarioChange[]): Scenario => ({
    id, vendor_id: vendor, name: title, changes, summary: changes.map(say), status: 'draft', run: null, result_id: null, headline: null, created_at: '2026-12-29T00:00:00Z', updated_at: '2026-12-29T00:00:00Z',
  });
  state.add = (title, changes, status = 'done') => {
    const s = make(crypto.randomUUID(), title, changes(places.map((p) => p.id)));
    if (status === 'done') Object.assign(s, { status, run: run('done', 'Done.'), result_id: crypto.randomUUID(), headline: { revenue_cents: state.byName[title]?.delta?.revenue_cents ?? r(-18000, -4000, 6000), regular_visits: null, confidence: 'low' } });
    state.scenarios.unshift(s);
    return s;
  };

  const answer = async (route: Route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(`/api/vendors/${vendor}`, '');
    const method = request.method();
    const body = request.postDataJSON() as { id: string; name: string; changes: ScenarioChange[] } | null;
    const send = (data: unknown, status = 200) => route.fulfill({ status, json: data });
    if (method !== 'GET') state.sent.push({ method, path, body });
    const refusal = Object.entries(state.refuse).find(([end]) => path.endsWith(end))?.[1];
    if (refusal === 'down') return route.abort();
    if (refusal) return send({ error: { code: refusal.code, message: refusal.message, fields: refusal.fields } }, refusal.status);

    if (path === '/schedule') return send({ slots, missing: { weeks: 0, stops: 0 } });
    if (path === '/model') {
      return send({ data_state: 'basic', missing: { weeks: 0, stops: 0 }, stale: false, stale_message: null, up_to_date: true, calibration, regulars_estimate: { estimated: r(60, 110, 210), is_guess: true },
        came_last_4_weeks: null, weekly_sales: weeklySales(), card_regulars: null, limitations: [], assumptions: [], simple_averages: { stops: 24, revenue_per_stop_cents: 90000, orders_per_stop: 70 }, run: null, ...state.model } satisfies ModelStatus);
    }
    if (path === '/model/refresh') return send(run('queued', 'Reading your newest stops.'), 202);
    if (path === '/scenarios/preview') return send({ summary: body!.changes.map(say), slots, confidence: { level: 'low', reasons: ['Office Park has too few stops to know well.'] }, missing: { weeks: 0, stops: 0 } });
    if (path === '/scenarios' && method === 'GET') return send({ items: state.scenarios });
    if (path === '/scenarios') { const s = make(body!.id, body!.name, body!.changes); state.scenarios.unshift(s); return send(s, 201); }

    const [, , id, action] = path.split('/');
    const s = state.scenarios.find((x) => x.id === id);
    if (!s) return send({ error: { code: 'not_found', message: 'Not found.' } }, 404);
    if (action === 'result') return send(result(s));
    if (action === 'duplicate') { const copy = make(body!.id, body!.name, s.changes); state.scenarios.unshift(copy); return send(copy, 201); }
    if (action === 'run') { s.status = 'queued'; s.run = run('queued', 'Waiting to start.'); polls.set(s.id, 0); return send(s.run, 202); }
    if (method === 'DELETE') { state.scenarios = state.scenarios.filter((x) => x !== s); return route.fulfill({ status: 204 }); }
    if (method === 'PATCH') { Object.assign(s, body, body!.changes ? { status: 'draft', result_id: null, headline: null, summary: body!.changes.map(say) } : {}); return send(s); }
    if (s.status === 'queued' || s.status === 'running') {
      const n = polls.get(s.id)! + 1;
      polls.set(s.id, n);
      s.status = 'running'; s.run = run('running', 'Simulating 12 weeks, 500 times.');
      if (n > 2 && state.ends === 'done') Object.assign(s, { status: 'done', run: run('done', 'Done.'), result_id: crypto.randomUUID(), headline: { revenue_cents: r(-18000, -4000, 6000), regular_visits: r(-3, -1, 1), confidence: 'low' } });
      if (n > 2 && state.ends === 'failed') Object.assign(s, { status: 'failed', run: run('failed', 'Failed.') });
    }
    return send(s);
  };
  await page.route(/\/api\/vendors\/[^/]+\/(schedule|model|scenarios)(\/|$)/, answer);
  return state;
}

/** Enough logged stops for forecasts: 12 weeks at two locations, straight into the API. */
export async function logHistory(page: Page) {
  await page.evaluate(async () => {
    const get = async <T>(path: string) => ((await (await fetch(`/api/vendors${path}`)).json()) as { items: T[] }).items;
    const post = async (path: string, body: object) => { const reply = await fetch(`/api/vendors${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); if (!reply.ok) throw new Error(await reply.text()); };
    const vendor = (await get<{ id: string }>(''))[0]!.id;
    const truck = (await get<{ id: string }>(`/${vendor}/trucks`))[0]!.id;
    await post(`/${vendor}/locations`, { id: crypto.randomUUID(), name: 'Office Park', type: 'office', typical_start: '11:30', typical_end: '14:00', lat: 41.88, lng: -87.63 });
    const places = await get<{ id: string; name: string }>(`/${vendor}/locations`);
    // Both on the map, in the made-up town of town.ts.
    const first = places.find((p) => p.name !== 'Office Park')!;
    const moved = await fetch(`/api/vendors/${vendor}/locations/${first.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lat: 41.892, lng: -87.645 }) });
    if (!moved.ok) throw new Error(await moved.text());
    for (let week = 0; week < 12; week++) {
      for (const [i, place] of places.entries()) {
        await post(`/${vendor}/stops`, {
          id: crypto.randomUUID(), truck_id: truck, location_id: place.id, date: new Date(Date.now() - (week * 7 + i * 2 + 1) * 86_400_000).toISOString().slice(0, 10),
          gross_sales_cents: 90000 + week * 1000, transactions_count: 70 + week,
        });
      }
    }
  });
}

const change = (sales: Range): Partial<Result> => ({ delta: { revenue_cents: sales, stops: r(0, 0, 0), orders: r(-3, -1, 1), regular_visits: r(-3, -1, 1), retention: { '4': r(-0.08, -0.04, 0), '12': r(-0.1, -0.05, 0) } } });
/** Four saved plans, one of them never run: a clear winner, a loser, a long name. */
export const PLANS = { sunday: 'Extra Sunday at Office Park', thursday: 'Thursday off and prices up on every single day of the week', move: 'Thursday at Office Park', draft: 'Not tried yet' };
export function addPlans(server: WhatIf) {
  server.byName = { [PLANS.sunday]: { ...change(r(30000, 52000, 71000)), better_share: 0.99 }, [PLANS.thursday]: { ...change(r(-90000, -70000, -41000)), better_share: 0.01, confidence: { level: 'normal', reasons: [] } } };
  server.add(PLANS.draft, () => [{ type: 'change_prices', percent: 5 }], 'draft');
  server.add(PLANS.move, ([thursdays, office]) => [{ type: 'move_stop', from_location: thursdays!, to_location: office!, weekday: 'Thu' }]);
  server.add(PLANS.thursday, ([thursdays]) => [{ type: 'drop_stop', location_id: thursdays!, weekday: 'Thu' }, { type: 'change_prices', percent: 10 }, { type: 'skip_weather_days', threshold_mm: 5 }]);
  server.add(PLANS.sunday, ([, office]) => [{ type: 'add_stop', location_id: office!, weekday: 'Sun', start: '11:00', end: '15:00' }]);
}
