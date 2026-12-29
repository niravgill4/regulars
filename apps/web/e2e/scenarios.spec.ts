import { expect, test, type Page } from '@playwright/test';
import { setUp, synced } from './helpers';
import { logHistory, whatIf, type WhatIf } from './what-if-server';

async function ready(page: Page, start: Partial<WhatIf> = {}) {
  await setUp(page);
  await synced(page);
  await expect.poll(() => page.evaluate(async () => ((await (await fetch('/api/vendors')).json()) as { items: unknown[] }).items.length)).toBe(1);
  await logHistory(page);
  const server = await whatIf(page, start);
  await page.goto('/scenarios');
  await expect(page.getByRole('link', { name: 'New scenario' })).toBeVisible();
  return server;
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function buildMove(page: Page) {
  await page.getByRole('link', { name: 'New scenario' }).click();
  await page.getByRole('checkbox', { name: /Move a stop/ }).check();
  await button(page, 'Next').click();
  await page.getByLabel('Which stop?').selectOption({ label: 'Thursday, Riverside Brewery' });
  await page.getByLabel('Move it to').selectOption({ label: 'Office Park' });
  await button(page, 'Next').click();
  await expect(page.getByRole('heading', { name: 'Check it and run' })).toBeVisible();
}

test('build a move, run it and read the results', async ({ page }) => {
  const server = await ready(page);
  await buildMove(page);
  await expect(page.getByText('Move Thu from Riverside Brewery to Office Park.')).toBeVisible();
  await expect(page.getByLabel('Name')).toHaveValue('Move Thursday to Office Park');
  await button(page, 'Run simulation').click();
  await expect(page.getByText('Simulating 12 weeks, 500 times.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Weekly sales' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('−$180 to +$60', { exact: true })).toBeVisible();
  await expect(page.getByText('off by about 12% on average')).toBeVisible();
  await expect(page.getByText('This is not financial, legal, or business advice.')).toBeVisible();
  await expect(page.getByText('60 to 210')).toBeVisible();
  expect(server.sent.filter((s) => s.path.endsWith('/run'))).toHaveLength(1);
  await page.getByRole('link', { name: 'Scenarios' }).first().click();
  await expect(page.getByRole('link', { name: /Move Thursday to Office Park.*−\$180 to \+\$60/ })).toBeVisible();
});

test('leaving during a run: any screen says when it is ready, even after a reload', async ({ page }) => {
  const server = await ready(page, { ends: 'going' });
  await buildMove(page);
  await button(page, 'Run simulation').click();
  await expect(page.getByText('Simulating 12 weeks, 500 times.')).toBeVisible();
  await page.goto('/stops');
  server.ends = 'done';
  await expect(page.getByText('“Move Thursday to Office Park” is ready.')).toBeVisible({ timeout: 15_000 });
  await button(page, 'See it').click();
  await expect(page.getByRole('heading', { name: 'Weekly sales' })).toBeVisible();
});

test('the back button goes back one step, and mistakes are explained where they are', async ({ page }) => {
  const server = await ready(page);
  await page.getByRole('link', { name: 'New scenario' }).click();
  await expect(button(page, 'Next')).toBeDisabled();
  await page.getByRole('checkbox', { name: /Drop a stop/ }).check();
  await page.getByRole('checkbox', { name: /Change prices/ }).check();
  await button(page, 'Next').click();
  await button(page, 'Next').click();
  await expect(page.getByText('Pick a stop.')).toBeVisible();
  await expect(page.getByText('Enter a number like 10.')).toBeVisible();
  await expect(page.getByLabel('Which stop?')).toBeFocused();
  await page.goBack();
  await expect(page.getByRole('checkbox', { name: /Drop a stop/ })).toBeChecked();
  await button(page, 'Next').click();
  await page.getByLabel('Which stop?').selectOption({ label: 'Tuesday, Office Park' });
  await page.getByLabel('By how much?').fill('10');
  server.refuse['/preview'] = { status: 400, code: 'invalid_request', message: 'Check the changes.', fields: { 'changes.0': 'There is no Tuesday stop there any more.' } };
  await button(page, 'Next').click();
  await expect(page.getByRole('group', { name: 'Drop a stop' }).getByText('There is no Tuesday stop there any more.')).toBeVisible();
  server.refuse['/preview'] = 'down';
  await button(page, 'Next').click();
  await expect(page.getByText('Couldn’t reach Regulars. Check your signal and try again.')).toBeVisible();
  server.refuse = {};
  await button(page, 'Next').click();
  await expect(page.getByRole('heading', { name: 'Check it and run' })).toBeVisible();
  await button(page, 'Save without running').click();
  await expect(page.getByText('Not run yet.', { exact: false })).toBeVisible();
});

test('a new place can be added while building', async ({ page }) => {
  await ready(page);
  await page.getByRole('link', { name: 'New scenario' }).click();
  await page.getByRole('checkbox', { name: /Add a stop/ }).check();
  await button(page, 'Next').click();
  await button(page, 'Add a new location').click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Name', { exact: true }).fill('Harbor Lot');
  await sheet.getByRole('radio', { name: 'Street' }).check();
  await sheet.getByRole('button', { name: 'Save location' }).click();
  await expect(sheet).toBeHidden();
  await page.getByLabel('Where?').selectOption({ label: 'Harbor Lot' });
  await expect(page.getByText('You haven’t logged a stop there yet')).toBeVisible();
});

test('a failed run, a refused run, renaming, duplicating and deleting', async ({ page }) => {
  const server = await ready(page, { ends: 'failed' });
  await buildMove(page);
  await button(page, 'Run simulation').click();
  await expect(page.getByText('The simulation stopped partway.', { exact: false })).toBeVisible({ timeout: 15_000 });
  server.refuse['/run'] = { status: 429, code: 'daily_limit', message: 'You’ve run 20 simulations today. Try again tomorrow.' };
  await button(page, 'Run again').click();
  await expect(page.getByText('You’ve run 20 simulations today.', { exact: false })).toBeVisible();
  server.refuse = {}; server.ends = 'done';
  await button(page, 'Run again').click();
  await expect(page.getByRole('heading', { name: 'Weekly sales' })).toBeVisible({ timeout: 15_000 });

  // A new name alone must not throw the result away.
  await page.getByRole('link', { name: 'Change it' }).click();
  await button(page, 'Next').click();
  await button(page, 'Next').click();
  await page.getByLabel('Name').fill('Thursday test');
  await button(page, 'Save without running').click();
  await expect(page.getByRole('heading', { name: 'Thursday test' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Weekly sales' })).toBeVisible();
  expect(server.sent.find((s) => s.method === 'PATCH')!.body).toEqual({ name: 'Thursday test' });

  await button(page, 'Duplicate').click();
  await expect(page.getByRole('heading', { name: 'What do you want to test?' })).toBeVisible();
  await page.goto('/scenarios');
  await page.getByRole('link', { name: /Thursday test \(copy\)/ }).click();
  await button(page, 'Delete').click();
  await button(page, 'Delete scenario').click();
  await expect(page).toHaveURL(/\/scenarios$/);
  await expect(page.getByRole('link', { name: /Thursday test/ })).toHaveCount(1);
});

test('home shows the model’s record and a rough count of regulars', async ({ page }) => {
  await ready(page);
  await page.goto('/');
  await expect(page.getByText('Actual results fell inside the predicted range 7 out of 8 weeks.')).toBeVisible();
  await expect(page.getByText('60 to 210')).toBeVisible();
  await expect(page.getByText('A rough guess.', { exact: false })).toBeVisible();
});
