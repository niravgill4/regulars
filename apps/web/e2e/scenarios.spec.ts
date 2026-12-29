import { expect, test, type Page } from './town';
import { setUp, synced } from './helpers';
import { logHistory, whatIf, type WhatIf } from './what-if-server';

async function ready(page: Page, start: Partial<WhatIf> = {}) {
  await setUp(page);
  await synced(page);
  await expect.poll(() => page.evaluate(async () => ((await (await fetch('/api/vendors')).json()) as { items: unknown[] }).items.length)).toBe(1);
  await logHistory(page);
  const server = await whatIf(page, start);
  await page.goto('/planner');
  await expect(page.getByRole('heading', { name: 'Plan your week' })).toBeVisible();
  return server;
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const day = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const moveThursday = (page: Page) => page.getByLabel('Thursday, where to go').selectOption({ label: 'Office Park' });
const change = (page: Page) => page.getByRole('region', { name: 'Change in weekly sales' });

test('move a day, run it and read the results', async ({ page }) => {
  const server = await ready(page);
  await expect(page.getByText(/^Estimated sales, week of/)).toBeVisible();
  await expect(button(page, 'Run forecast')).toBeDisabled();
  await moveThursday(page);
  await expect(day(page, 'Thursday').getByText('Instead of Riverside Brewery')).toBeVisible();
  await button(page, 'Run forecast').click();
  await expect(page.getByText('Simulating 12 weeks, 500 times.')).toBeVisible();
  await expect(change(page).getByText('−$180 to +$60')).toBeVisible({ timeout: 15_000 });
  await expect(change(page).getByText('30 of 100')).toBeVisible();
  await expect(change(page).getByRole('img')).toBeVisible();
  await expect(page.getByText('off by about 12% on average')).toBeVisible();
  await expect(page.getByText('This is not financial, legal, or business advice.')).toBeVisible();
  await expect(page.getByText('60 to 210')).toBeVisible();
  expect(server.sent.filter((s) => s.path.endsWith('/run'))).toHaveLength(1);
  await expect(page.getByRole('region', { name: 'Saved plans' }).getByRole('button', { name: /Office Park.*−\$180 to \+\$60/ })).toBeVisible();
});

test('leaving during a run: any screen says when it is ready, even after a reload', async ({ page }) => {
  const server = await ready(page, { ends: 'going' });
  await moveThursday(page);
  await button(page, 'Run forecast').click();
  await expect(page.getByText('Simulating 12 weeks, 500 times.')).toBeVisible();
  await page.goto('/sales');
  server.ends = 'done';
  await expect(page.getByText(/Office Park.*” is ready\./)).toBeVisible({ timeout: 15_000 });
  await button(page, 'See it').click();
  await expect(change(page)).toBeVisible();
});

test('undo a day, reset the board, and mistakes are explained where they are', async ({ page }) => {
  const server = await ready(page);
  await moveThursday(page);
  await page.getByLabel('Tuesday, where to go').selectOption({ label: 'Stay home' });
  await button(page, 'Undo, put Thursday back as it was').click();
  await expect(page.getByLabel('Thursday, where to go').locator('option:checked')).toHaveText('Riverside Brewery');
  await button(page, 'Reset').click();
  await expect(button(page, 'Run forecast')).toBeDisabled();

  await moveThursday(page);
  server.refuse['/preview'] = { status: 400, code: 'invalid_request', message: 'Check the changes.', fields: { 'changes.0': 'There is no Thursday stop there any more.' } };
  await button(page, 'Run forecast').click();
  await expect(day(page, 'Thursday').getByText('There is no Thursday stop there any more.')).toBeVisible();
  server.refuse['/preview'] = 'down';
  await button(page, 'Run forecast').click();
  await expect(page.getByText('Couldn’t reach Regulars. Check your connection and try again.')).toBeVisible();
  server.refuse = {};
  await button(page, 'Save plan').click();
  await expect(page).toHaveURL(/id=/);
  await page.reload();
  await expect(page.getByLabel('Thursday, where to go').locator('option:checked')).toHaveText('Office Park');
  expect(server.sent.some((s) => s.path.endsWith('/run'))).toBe(false);
});

test('drag a location from the map onto a day', async ({ page, isMobile }) => {
  test.skip(isMobile, 'a phone has the list on each day instead');
  await ready(page);
  await page.locator('.pin', { hasText: 'Office Park' }).dragTo(day(page, 'Thursday'));
  await expect(day(page, 'Thursday').getByText('Instead of Riverside Brewery')).toBeVisible();
});

test('a new stop, new hours, prices and rain all reach the forecast', async ({ page }) => {
  const server = await ready(page);
  await button(page, 'Add a stop').click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Add to the plan' }).click();
  await expect(sheet.getByText('Pick a day.')).toBeVisible();
  await sheet.getByRole('radio', { name: 'Sat' }).check();
  await sheet.getByLabel('Location').selectOption({ label: 'Office Park' });
  await sheet.getByRole('button', { name: 'Add to the plan' }).click();
  await expect(day(page, 'Saturday').getByText('Never tried on a Saturday')).toBeVisible();
  await page.getByRole('button', { name: /edit Thursday at Riverside Brewery/ }).click();
  await sheet.getByLabel('End').fill('22:00');
  await sheet.getByRole('button', { name: 'Update the plan' }).click();
  await page.getByRole('radio', { name: '+10%' }).check();
  await page.getByRole('radio', { name: 'Stay home' }).check();
  await button(page, 'Save plan').click();
  await expect.poll(() => server.sent.find((s) => s.method === 'POST' && s.path === '/scenarios')).toBeTruthy();
  const { changes } = server.sent.find((s) => s.method === 'POST' && s.path === '/scenarios')!.body as { changes: { type: string }[] };
  expect(changes.map((c) => c.type)).toEqual(['change_hours', 'add_stop', 'change_prices', 'skip_weather_days']);
});

test('a failed run, a refused run, renaming, changing a finished plan and deleting', async ({ page }) => {
  const server = await ready(page, { ends: 'failed' });
  await moveThursday(page);
  await button(page, 'Run forecast').click();
  await expect(page.getByText('The simulation stopped partway.', { exact: false })).toBeVisible({ timeout: 15_000 });
  server.refuse['/run'] = { status: 429, code: 'daily_limit', message: 'You’ve run 20 simulations today. Try again tomorrow.' };
  await button(page, 'Run forecast').click();
  await expect(page.getByText('You’ve run 20 simulations today.', { exact: false })).toBeVisible();
  server.refuse = {}; server.ends = 'done';
  await button(page, 'Run forecast').click();
  await expect(change(page)).toBeVisible({ timeout: 15_000 });

  // A new name alone must not throw the result away.
  await button(page, 'Rename').click();
  await page.getByLabel('Name of this plan').fill('Thursday test');
  await button(page, 'Save').click();
  await expect(change(page)).toBeVisible();
  expect(server.sent.find((s) => s.method === 'PATCH')!.body).toEqual({ name: 'Thursday test' });

  // Changing a finished plan makes a new one, so its results are kept.
  const saved = page.getByRole('region', { name: 'Saved plans' }).getByRole('button');
  await expect(saved).toHaveCount(1);
  await page.getByRole('radio', { name: '+5%' }).check();
  await button(page, 'Save plan').click();
  await expect(saved).toHaveCount(2);
  await saved.filter({ hasText: 'Thursday test' }).click();
  await expect(change(page)).toBeVisible();
  await button(page, 'Delete').click();
  await button(page, 'Delete plan').click();
  await expect(saved).toHaveCount(1);
  await expect(saved.filter({ hasText: 'Thursday test' })).toHaveCount(0);
});

test('Analytics shows the forecast, the model’s record and a rough count of regulars', async ({ page }) => {
  await ready(page);
  await page.goto('/analytics');
  await expect(page.getByText('Actual results fell inside the predicted range 7 out of 8 weeks.')).toBeVisible();
  await expect(page.getByText('60 to 210')).toBeVisible();
  await expect(page.getByText('rough guess from sales totals')).toBeVisible();
  await expect(page.getByText('Forecast range, if nothing changes')).toBeVisible();
  await page.getByText('See the figures').click();
  await expect(page.getByRole('region', { name: 'Sales by week' }).getByText('Ahead')).toHaveCount(12);
  await page.getByRole('button', { name: /^Orders/ }).click();
  await expect(page.getByText('Forecast range, if nothing changes')).toHaveCount(0);
});

test('the map: pick a location, choose the weeks, play them back', async ({ page }) => {
  await ready(page);
  await page.goto('/');
  const time = page.getByRole('region', { name: 'Timeline' });
  await time.getByRole('radio', { name: '4 weeks' }).check();
  await expect(time.getByText(/^\$[\d,]+, [78] stops$/)).toBeVisible();
  await page.getByRole('region', { name: 'This week' }).getByRole('button', { name: /Office Park/ }).last().click();
  const panel = page.getByRole('region', { name: 'Office Park' });
  await expect(panel.getByRole('heading', { name: 'Every stop' })).toBeVisible();
  await panel.getByRole('button', { name: 'Close' }).click();
  await expect(panel).toHaveCount(0);
  await time.getByRole('button', { name: 'Play your log week by week' }).click();
  await expect(time.getByRole('button', { name: 'Pause' })).toBeVisible();
});
