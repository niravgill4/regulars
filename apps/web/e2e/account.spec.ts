// Downloading everything, deleting everything, and what may leave the app.
import { readFileSync } from 'node:fs';
import { expect, test } from './town';
import { account } from './account-server';
import { checkAt, SIZES } from './checks';
import { setUp, signIn, synced } from './helpers';

test('says what is stored, and deleting it clears this device', async ({ page }) => {
  await setUp(page);
  const server = await account(page);
  await page.goto('/settings');
  await expect(page.getByText('Signed in as owner@example.com')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Download' })).toHaveAttribute('href', '/api/account/export');
  await page.getByRole('button', { name: 'Delete everything' }).click();
  const group = page.getByRole('region', { name: 'Delete everything' });
  await expect(group.getByRole('listitem')).toHaveText(['110 logged stops, from Jul 2, 2026 to Dec 27, 2026', '2 locations', '1 truck', '3 saved plans and their forecasts', 'The account for owner@example.com']);
  await expect(page.getByRole('button', { name: 'Keep it all' })).toBeFocused();

  // Changing your mind sends nothing.
  await page.getByRole('button', { name: 'Keep it all' }).click();
  await expect(group.getByRole('listitem')).toHaveCount(0);
  expect(server.sent).toEqual([]);

  // No answer: nothing on this device goes, and it says so.
  await page.getByRole('button', { name: 'Delete everything' }).click();
  server.down.add('delete');
  await page.getByRole('button', { name: 'Yes, delete everything' }).click();
  await expect(group.getByText('it may not be deleted')).toBeVisible();
  await expect(page.getByRole('button', { name: /Riverside Brewery/ })).toBeVisible();

  server.down.clear();
  await page.evaluate(() => localStorage.setItem('regulars-runs', '["a-plan"]'));
  await page.getByRole('button', { name: 'Yes, delete everything' }).click();
  await expect(page).toHaveURL(/\/welcome$/);
  await expect(page.getByText('Everything was deleted.')).toBeVisible();
  expect(server.sent).toEqual([{ confirm: true }]);
  const left = await page.evaluate(() => new Promise<string>((done) => {
    const open = indexedDB.open('regulars');
    open.onsuccess = () => {
      const names = [...open.result.objectStoreNames], tx = open.result.transaction(names), found: unknown[] = [];
      for (const name of names) { const all = tx.objectStore(name).getAll(); all.onsuccess = () => found.push(...(all.result as unknown[])); }
      tx.oncomplete = () => { open.result.close(); done(JSON.stringify(found)); };
    };
  }));
  expect(left).not.toMatch(/Riverside|Taco Norte/);
  expect(await page.evaluate(() => localStorage.getItem('regulars-runs'))).toBe('[]');
});

test('a privacy switch saves at once, and goes back when it can’t', async ({ page }) => {
  await setUp(page);
  const server = await account(page);
  await page.goto('/settings');
  const weather = page.getByRole('switch', { name: 'Look up the weather for my stops' });
  await expect(page.getByText('No language model is set up yet')).toBeVisible();
  await expect(weather).toBeChecked();
  await weather.click();
  await expect(weather).not.toBeChecked();
  await expect.poll(() => server.sent).toEqual([{ weather_lookup: false }]);
  server.down.add('save');
  await weather.click();
  await expect(page.getByText('Couldn’t save that.')).toBeVisible();
  await expect(weather).not.toBeChecked();
});

test('offline, and back again', async ({ page, context }) => {
  await setUp(page);
  await account(page);
  await page.goto('/settings');
  await expect(page.getByRole('link', { name: 'Download' })).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByRole('switch').first()).toBeDisabled();
  await context.setOffline(false);
  await expect(page.getByRole('switch').first()).toBeEnabled();
});

test('downloads, switches and deletes for real', async ({ page }) => {
  const email = await signIn(page);
  await setUp(page, { signedIn: true });
  await synced(page);
  await page.goto('/settings');
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();

  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^regulars-export-\d{4}-\d\d-\d\d\.zip$/);
  expect(readFileSync(await file.path()).subarray(0, 2).toString()).toBe('PK');

  const weather = page.getByRole('switch', { name: 'Look up the weather for my stops' });
  const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.ok());
  await weather.click();
  await saved;
  await page.reload();
  await expect(weather).not.toBeChecked();

  await page.getByRole('button', { name: 'Delete everything' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: '1 location' })).toBeVisible();
  await page.getByRole('button', { name: 'Yes, delete everything' }).click();
  await expect(page).toHaveURL(/\/welcome$/);
  expect(await page.evaluate(async () => (await fetch('/api/account/data')).status)).toBe(401);
  // The same address starts over, with nothing left.
  await signIn(page, email);
  await expect(page.getByLabel('Truck name')).toBeVisible();
});

for (const size of SIZES) test(`every state at ${size.width}px`, async ({ page, isMobile }) => {
  test.skip(isMobile, 'sets its own sizes');
  test.setTimeout(60_000);
  const check = checkAt(size);
  await setUp(page);
  const server = await account(page, { businesses: ['Taco Norte', 'Taco Sur'], card_visits: 1240 });
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Delete everything' }).click();
  await check(page, 'settings-delete');
  for (const call of ['data', 'privacy'] as const) server.down.add(call);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(3);
  await check(page, 'settings-unreachable');
  server.down.clear();
  for (let left = 3; left > 0; left = await page.getByRole('button', { name: 'Try again' }).count()) {
    await page.getByRole('button', { name: 'Try again' }).first().click();
    await expect.poll(() => page.getByRole('button', { name: 'Try again' }).count()).toBeLessThan(left);
  }
  await expect(page.getByRole('switch')).toHaveCount(2);
});
