// Every screen and state, at both phone widths and on a desktop:
// no accessibility violations, nothing wider than the screen, no targets too small.
import { expect, test } from './town';
import { checkAt, SIZES } from './checks';
import { fillStop, logged, newEmail, setUp, signIn, synced } from './helpers';
import { addPlans, logHistory, whatIf } from './what-if-server';

test.skip(({ isMobile }) => isMobile, 'sets its own sizes');
test.setTimeout(90_000);

for (const size of SIZES) test.describe(`${size.width}px`, () => {
  const check = checkAt(size);
  test.use({ viewport: size });
test('welcome and setup', async ({ page }) => {
  await page.goto('/welcome');
  await check(page, 'welcome');
  await page.getByRole('button', { name: 'Send me a link' }).click();
  await check(page, 'welcome-error');
  await page.getByLabel('Email').fill(newEmail());
  await page.getByRole('button', { name: 'Send me a link' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await check(page, 'welcome-sent');
  await page.goto('/sign-in/verify');
  await expect(page.getByRole('heading', { name: 'This link no longer works' })).toBeVisible();
  await check(page, 'verify-expired');
  await signIn(page);
  await expect(page.getByLabel('Truck name')).toBeVisible();
  await check(page, 'setup-1');
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await expect(page.getByRole('heading', { name: 'Your locations' })).toBeVisible();
  await page.getByRole('button', { name: 'Save location' }).click();
  await check(page, 'setup-2');
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await expect(page.getByRole('heading', { name: 'Your history' })).toBeVisible();
  await check(page, 'setup-3');
});

test('map, sales, sheets, planner, analytics and settings', async ({ page }) => {
  await setUp(page, { location: 'Riverside Brewery and Taproom on the Green' });
  await check(page, 'map-empty');
  await page.goto('/sales');
  await expect(page.getByText('No stops yet.')).toBeVisible();
  await check(page, 'sales-empty');
  for (const [back, sales, orders] of [[0, '1240', '86'], [1, '980.50', '71'], [7, '1105', '80'], [8, '1390', '97']] as const) {
    await page.getByRole('button', { name: 'Log sales' }).click();
    await fillStop(page, { sales, orders, back });
  }
  await page.getByRole('button', { name: 'Log sales' }).click();
  await expect(page.getByText('You already logged')).toBeVisible();
  await check(page, 'log-duplicate');
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Edit weather' }).click();
  await sheet.getByRole('button', { name: 'Edit sold out' }).click();
  await sheet.getByRole('switch').check();
  await check(page, 'log-open-rows');
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  await check(page, 'log-unsaved');
  await sheet.getByRole('button', { name: 'Close without saving' }).click();
  await expect(page.getByText('Saved.')).toHaveCount(0, { timeout: 10_000 });
  await check(page, 'sales');
  await logged(page, '$1,240').click();
  await check(page, 'edit-stop');
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  // Closing a sheet steps back in history. Faster than any tap, goto() would race with that.
  await expect.poll(() => page.evaluate(() => Boolean((window.history.state as { sheet?: boolean } | null)?.sheet))).toBe(false);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'This week so far' })).toBeVisible();
  await check(page, 'map-learning');
  await page.goto('/planner');
  await expect(page.getByText(/Log 16 more stops/)).toBeVisible();
  await check(page, 'planner-learning');
  await page.goto('/analytics');
  await expect(page.getByText(/Log 16 more stops/)).toBeVisible();
  await check(page, 'analytics-learning');
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Locations' })).toBeVisible();
  await check(page, 'settings');
  await page.getByRole('button', { name: /Riverside/ }).click();
  await check(page, 'edit-location');
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Edit truck' }).click();
  await sheet.getByRole('button', { name: 'Add another truck' }).click();
  await sheet.getByLabel('Most orders').first().fill('lots');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await check(page, 'edit-truck-errors');
});

test('loading and unreachable', async ({ page }) => {
  await setUp(page);
  const release: (() => void)[] = [];
  await page.route('**/api/**', (r) => new Promise<void>((done) => release.push(() => { void r.abort().then(done, done); })));
  await page.evaluate(() => new Promise<void>((done) => {
    const open = indexedDB.open('regulars');
    open.onsuccess = () => {
      const tx = open.result.transaction('kv', 'readwrite');
      const get = tx.objectStore('kv').get('snapshot');
      get.onsuccess = () => tx.objectStore('kv').put({ ...get.result, pulledAt: null, stops: [] }, 'snapshot');
      tx.oncomplete = () => done();
    };
  }));
  await page.goto('/sales');
  await expect(page.getByRole('status', { name: 'Loading your stops' })).toBeVisible();
  await check(page, 'sales-loading');
  await page.goto('/');
  await expect(page.getByRole('status', { name: 'Loading your week' })).toBeVisible();
  await check(page, 'map-loading');
  await expect.poll(() => release.length).toBeGreaterThan(0);
  release.forEach((fn) => fn());
  await expect(page.getByText('Can’t reach Regulars right now.')).toBeVisible();
  await check(page, 'map-unreachable');
});

test('forecasts', async ({ page }) => {
  await setUp(page, { location: 'Riverside Brewery and Taproom on the Green' });
  await synced(page);
  await expect.poll(() => page.evaluate(async () => ((await (await fetch('/api/vendors')).json()) as { items: unknown[] }).items.length)).toBe(1);
  await logHistory(page);
  const server = await whatIf(page, { ends: 'going' });
  await page.goto('/analytics');
  await expect(page.getByText('60 to 210')).toBeVisible();
  await page.getByText('See the figures').click();
  await check(page, 'analytics');
  await page.goto('/');
  const list = page.getByRole('region', { name: 'This week' });
  await expect(page.locator('.pin')).toHaveCount(2);
  await check(page, 'map');
  await list.getByRole('button', { name: /Office Park/ }).last().click();
  await expect(page.getByRole('heading', { name: 'Every stop' })).toBeVisible();
  await check(page, 'map-location');

  await page.goto('/planner');
  await expect(page.getByText('off by about 12%', { exact: false })).toBeVisible();
  await check(page, 'planner');
  await page.getByRole('button', { name: 'Add a stop' }).click();
  await page.getByRole('button', { name: 'Add to the plan' }).click();
  await check(page, 'planner-stop');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.getByLabel('Thursday, where to go').selectOption({ label: 'Office Park' });
  await page.getByRole('radio', { name: 'Stay home' }).check();
  server.refuse['/preview'] = { status: 400, code: 'invalid_request', message: 'Check the changes.', fields: { 'changes.0': 'There is no Thursday stop there any more.' } };
  await page.getByRole('button', { name: 'Run forecast' }).click();
  await expect(page.getByText('There is no Thursday stop there any more.').first()).toBeVisible();
  await check(page, 'planner-errors');
  server.refuse = {};
  await page.getByRole('button', { name: 'Run forecast' }).click();
  await expect(page.getByText('Simulating 12 weeks', { exact: false })).toBeVisible();
  await check(page, 'planner-running');
  server.ends = 'done';
  await expect(page.getByRole('heading', { name: 'Change in weekly sales' })).toBeVisible({ timeout: 15_000 });
  await page.getByText('What it assumes').click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await check(page, 'planner-results');
  await page.goto('/planner/compare');
  await expect(page.getByRole('heading', { name: 'Where the change comes from' })).toBeVisible();
  await check(page, 'compare-one');
  addPlans(server);
  await page.goto('/planner/compare');
  await expect(page.getByText('comes out ahead', { exact: false })).toBeVisible();
  await check(page, 'compare');
  await page.goto('/planner/compare?with=' + [server.scenarios[0]!, server.scenarios[3]!].map((s) => s.id).join());
  await expect(page.getByText('No forecast yet.')).toBeVisible();
  await check(page, 'compare-not-run');
  await page.goto(`/planner?id=${server.scenarios.at(-1)!.id}`);
  await expect(page.getByRole('heading', { name: 'Change in weekly sales' })).toBeVisible();
  // Large figures, and nothing that needs order counts or a second location.
  server.result = {
    delta: { revenue_cents: { p10: -1234500, p50: -98700, p90: 1100200 }, stops: { p10: 0, p50: 0, p90: 0 }, orders: null, regular_visits: null, retention: { '4': null, '12': null } },
    by_location: [], regulars_estimate: null, better_share: null, weekly_distribution: null, stale: true, stale_message: 'Your last data is from 2026-11-20; results may be out of date.',
  };
  await page.reload();
  await expect(page.getByText('results may be out of date', { exact: false })).toBeVisible();
  await check(page, 'planner-results-sparse');
  server.byName = {};
  await page.goto('/planner/compare');
  await expect(page.getByText('results may be out of date', { exact: false })).toBeVisible();
  await check(page, 'compare-sparse');
  await page.goto(`/planner?id=${server.scenarios.at(-1)!.id}`);
  server.refuse['/result'] = 'down';
  await page.reload();
  await expect(page.getByText('Couldn’t load the results.')).toBeVisible();
  await check(page, 'planner-results-unreachable');
  server.refuse = { '/schedule': 'down', '/scenarios': 'down', '/model': 'down' };
  await page.goto('/planner');
  await expect(page.getByText('Couldn’t load your schedule.')).toBeVisible();
  await check(page, 'planner-unreachable');
  await page.goto('/analytics');
  await expect(page.getByText('Forecasts need a connection')).toBeVisible();
  await check(page, 'analytics-unreachable');
});
});

test('pages say no other site may frame them', async ({ request }) => {
  const headers = (await request.get('/welcome')).headers();
  expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(headers['x-content-type-options']).toBe('nosniff');
});
