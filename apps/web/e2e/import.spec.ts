// Importing sales: from choosing a file to stops on the Stops screen, and what can go wrong on the way.
import { expect, test, type Page } from '@playwright/test';
import { checkAt, SIZES } from './checks';
import { addLocation, fillStop, isoDay, setUp, synced } from './helpers';

const upload = (page: Page, content: string | Buffer, name = 'sales.csv') =>
  page.getByLabel('Sales file').setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(content as string) });
const open = async (page: Page) => {
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Import sales' }).click();
  await expect(page.getByRole('heading', { name: 'Import sales' })).toBeVisible();
};
const add = (page: Page, count: string) => page.getByRole('button', { name: `Add ${count}`, exact: true });
const found = (page: Page, label: string) => page.getByRole('listitem').filter({ hasText: label });
const stopsOnServer = (page: Page) => page.evaluate(async () => {
  const { items } = await (await fetch('/api/vendors')).json() as { items: { id: string }[] };
  return ((await (await fetch(`/api/vendors/${items[0]!.id}/stops?limit=1000`)).json()) as { total: number }).total;
});
const us = (back: number) => { const [y, m, d] = isoDay(back).split('-'); return `${m}/${d}/${y}`; };
/** A Square-like export: two sales a day, all under one register name. */
const square = (days: number[], register = 'Register 1', card = false) => [
  `Date,Time,Time Zone,Gross Sales,Transaction ID,Location${card ? ',Card Brand,PAN Suffix' : ''}`,
  ...days.flatMap((back) => ['17:10:00', '19:40:00'].map((time, i) => `${us(back)},${time},Central Time (US & Canada),$${100 + back}.50,t${back}-${i},${register}${card ? `,Visa,${4000 + i}` : ''}`)),
].join('\n');
const log = (rows: string[]) => ['date,location,start_time,end_time,gross_sales,orders,sold_out_at,cancelled,cancel_reason,event_flag,event_note,notes', ...rows].join('\n');

test('a Square file: match the register, set the days by weekday, change one, then add', async ({ page }) => {
  await setUp(page);
  await synced(page);
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Add a location' }).click();
  await addLocation(page, 'Office Park', 'Offices');
  await open(page);
  await upload(page, square(Array.from({ length: 21 }, (_, i) => i + 1)));

  await expect(page.getByText('days need a location')).toBeVisible();
  await page.getByRole('button', { name: 'Match the places' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('What Register 1 means').selectOption('It changes by day');
  await sheet.getByRole('button', { name: 'Use these places' }).click();

  await page.getByRole('button', { name: 'Say where you were' }).click();
  await expect(sheet.getByText('21 of 21 days still to set')).toBeVisible();
  for (const select of await sheet.getByLabel(/^Every /).all()) await select.selectOption('Riverside Brewery');
  await expect(sheet.getByText('Every day is set')).toBeVisible();
  const single = sheet.getByRole('region', { name: 'Day by day' }).getByRole('combobox');
  await single.first().selectOption('Office Park');
  await single.nth(1).selectOption('Leave it out');
  await single.nth(2).selectOption('Pick one');
  await expect(sheet.getByText('1 of 21 days still to set')).toBeVisible();
  await sheet.getByRole('button', { name: 'Use these locations' }).click();

  await expect(page.getByText('1 day with no location will be left behind.')).toBeVisible();
  expect(await stopsOnServer(page)).toBe(0);
  await add(page, '19 stops').click();
  await expect(page.getByRole('heading', { name: 'Added' })).toBeVisible();
  await expect(page.getByText('1 day was left behind with no location.')).toBeVisible();
  expect(await stopsOnServer(page)).toBe(19);
  await page.getByRole('button', { name: 'See your stops' }).click();
  await expect(page.getByRole('button', { name: /Office Park/ })).toHaveCount(1);
  await expect(page.getByRole('button', { name: /Riverside Brewery.*2 orders/ })).toHaveCount(18);
});

test('days can use the guesses, but only after the owner says so', async ({ page }) => {
  await setUp(page);
  await open(page);
  await upload(page, square([1, 2, 3], ''));
  await page.getByRole('button', { name: 'Say where you were' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText('3 of 3 days still to set')).toBeVisible();
  await sheet.getByRole('button', { name: 'Use our guess for 3 days' }).click();
  await expect(sheet.getByText('Every day is set')).toBeVisible();
  // Closing without saving must not keep them.
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  await sheet.getByRole('button', { name: 'Close without saving' }).click();
  await expect(page.getByText('3 of 3 days still to set')).toBeVisible();
  await page.getByRole('button', { name: 'Say where you were' }).click();
  await sheet.getByRole('button', { name: 'Use our guess for 3 days' }).click();
  await sheet.getByRole('button', { name: 'Use these locations' }).click();
  await expect(add(page, '3 stops')).toBeEnabled();
});

test('the counts: new, already logged, different, unreadable and skipped, with reasons', async ({ page }) => {
  await setUp(page);
  await page.getByRole('button', { name: 'Log today’s stop' }).click();
  await fillStop(page, { sales: '640', orders: '40', back: 1 });
  await page.getByRole('button', { name: /Log (today’s|another) stop/ }).click();
  await fillStop(page, { sales: '500', orders: '30', back: 2 });
  await open(page);
  await upload(page, log([
    `${isoDay(1)},Riverside Brewery,,,640,40,,,,,,`, `${isoDay(2)},Riverside Brewery,,,555,33,,,,,,`,
    `${isoDay(3)},Riverside Brewery,,,700,50,,,,,,`, `${isoDay(4)},Riverside Brewery,,,lots,50,,,,,,`,
  ]));
  await expect(add(page, '1 stop')).toBeEnabled();
  for (const [label, count] of [['New stops', '1'], ['Already logged', '1'], ['Logged with different numbers', '1'], ['Rows we couldn’t read', '1'], ['Rows skipped on purpose', '0']] as const) {
    await expect(found(page, label)).toContainText(count);
  }
  await page.getByRole('button', { name: /Rows we couldn’t read/ }).click();
  await expect(page.getByText('The amount could not be read.')).toBeVisible();
  await expect(page.getByText('Row 5', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Logged with different numbers/ }).click();
  await expect(page.getByText('You logged $500')).toBeVisible();
  await add(page, '1 stop').click();
  await expect(page.getByRole('heading', { name: 'Added' })).toBeVisible();
  // The same file again adds nothing.
  await page.getByRole('button', { name: 'Import another file' }).click();
  await upload(page, log([`${isoDay(3)},Riverside Brewery,,,700,50,,,,,,`]));
  await expect(page.getByText('Everything in this file is already logged.')).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('link', { name: 'Stops' }).click();
  await expect(page.getByRole('button', { name: /\$500/ })).toBeVisible();
});

test('unknown columns: the owner picks them, and can say there is no location column', async ({ page }) => {
  await setUp(page);
  await open(page);
  await upload(page, `When,Took,Site\n${isoDay(2)},$310.50,Van\n${isoDay(3)},$290,Van`);
  await expect(page.getByRole('heading', { name: 'We couldn’t find the date or the sales amount' })).toBeVisible();
  await page.getByRole('button', { name: 'Pick the columns' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Use these columns' }).click();
  await expect(sheet.getByText('Pick a column.')).toHaveCount(2);
  await sheet.getByLabel('Date').selectOption('When');
  await expect(sheet.getByText(`In your file: ${isoDay(2)}`)).toBeVisible();
  await sheet.getByLabel('Sales amount').selectOption('Took');
  await sheet.getByRole('button', { name: 'Use these columns' }).click();
  await page.getByRole('button', { name: /Places in your file/ }).click();
  await sheet.getByLabel('What Van means').selectOption('Riverside Brewery');
  await sheet.getByRole('button', { name: 'Use these places' }).click();
  await expect(add(page, '2 stops')).toBeEnabled();

  await page.getByRole('button', { name: /Columns we’re using/ }).click();
  await sheet.getByLabel('Location').selectOption('No column');
  await sheet.getByRole('button', { name: 'Use these columns' }).click();
  await expect(page.getByRole('button', { name: /Places in your file/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Say where you were' })).toBeVisible();

  // One row per stop, not per sale.
  await page.getByRole('button', { name: /Columns we’re using/ }).click();
  await sheet.getByRole('radio', { name: 'One whole stop' }).check();
  await sheet.getByRole('button', { name: 'Use these columns' }).click();
  await expect(page.getByText(/^Your own log/)).toBeVisible();
});

test('a date that reads two ways is asked about before anything is added', async ({ page }) => {
  await setUp(page);
  await open(page);
  await upload(page, 'date,gross_sales,location\n3/4/2025,500,Riverside Brewery\n5/6/2025,600,Riverside Brewery');
  const question = page.getByRole('group', { name: 'Is 3/4/2025 in your file March 4 or April 3?' });
  await add(page, '2 stops').click();
  await expect(question.getByText('Pick one so the days are right.')).toBeVisible();
  await question.getByRole('radio', { name: 'April 3' }).check();
  await expect(page.getByText(/Apr 3, 2025 to Jun 5, 2025/)).toBeVisible();
  await add(page, '2 stops').click();
  await expect(page.getByRole('heading', { name: 'Added' })).toBeVisible();
});

test('a name in the file can become a new location, sent before the file is read again', async ({ page }) => {
  await setUp(page, { location: null });
  await open(page);
  await upload(page, log([`${isoDay(3)},Library lot,11:30,14:00,543,41,,no,,none,,`]));
  await page.getByRole('button', { name: 'Match the places' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Add it as a new location' }).click();
  await expect(sheet.getByLabel('Name', { exact: true })).toHaveValue('Library lot');
  await sheet.getByRole('radio', { name: 'Street' }).check();
  await sheet.getByRole('button', { name: 'Save location' }).click();
  await expect(sheet.getByLabel('What Library lot means').locator('option:checked')).toHaveText('Library lot');
  await sheet.getByRole('button', { name: 'Use these places' }).click();
  await add(page, '1 stop').click();
  await expect(page.getByRole('heading', { name: 'Added' })).toBeVisible();
});

test('with two trucks, it asks which one', async ({ page }) => {
  await setUp(page);
  await synced(page);
  await page.evaluate(async () => {
    const { items } = await (await fetch('/api/vendors')).json() as { items: { id: string }[] };
    await fetch(`/api/vendors/${items[0]!.id}/trucks`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: crypto.randomUUID(), name: 'Taco Sur' }) });
  });
  // A fresh page starts with a pull.
  await page.goto('/import');
  await expect(page.getByRole('radio', { name: 'Taco Sur' })).toBeVisible();
  await page.getByRole('button', { name: 'Choose a file' }).click();
  await expect(page.getByText('Pick a truck first.')).toBeVisible();
  await page.getByRole('radio', { name: 'Taco Sur' }).check();
  await upload(page, log([`${isoDay(3)},Riverside Brewery,,,543,41,,,,,,`]));
  await add(page, '1 stop').click();
  await expect(page.getByRole('heading', { name: 'Added' })).toBeVisible();
  await page.getByRole('button', { name: 'See your stops' }).click();
  await expect(page.getByRole('button', { name: /Riverside Brewery.*Taco Sur/ })).toBeVisible();
});

test('files that cannot be used say why, and an Excel CSV keeps its accents', async ({ page }) => {
  await setUp(page);
  await open(page);
  await upload(page, Buffer.from([0x50, 0x4b, 3, 4, 20, 0]), 'sales.xlsx');
  await expect(page.getByRole('alert').filter({ hasText: 'save the sheet as CSV' })).toBeVisible();
  await upload(page, 'date,gross_sales');
  await expect(page.getByRole('alert').filter({ hasText: 'The file has no rows under its headings.' })).toBeVisible();
  await upload(page, 'a'.repeat(15_000_001));
  await expect(page.getByRole('alert').filter({ hasText: 'We can read about 15 MB' })).toBeVisible();
  await upload(page, Buffer.from(`date,gross_sales,location\n${isoDay(2)},500,Café Olé`, 'latin1'));
  await page.getByRole('button', { name: 'Match the places' }).click();
  await expect(page.getByRole('dialog').getByText('Café Olé', { exact: true })).toBeVisible();
});

test('offline and unreachable: nothing is lost, and leaving keeps the file', async ({ page, context }) => {
  await setUp(page);
  await synced(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.goto('/import');
  await expect(page.getByText('You’re offline.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Choose a file' })).toBeDisabled();
  await context.setOffline(false);
  await page.route('**/imports/preview', (r) => r.abort());
  await upload(page, log([`${isoDay(3)},Riverside Brewery,,,543,41,,,,,,`]));
  await expect(page.getByText('Can’t reach Regulars right now.')).toBeVisible();
  await page.unroute('**/imports/preview');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(add(page, '1 stop')).toBeEnabled();

  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Import sales' }).click();
  await expect(page.getByText('sales.csv')).toBeVisible();
  // The file is checked again on the way back. Go offline only once that has finished.
  await expect(add(page, '1 stop')).toBeEnabled();
  await context.setOffline(true);
  await expect(page.getByText('You’re offline. Nothing can be added right now.')).toBeInViewport();
  await expect(add(page, '1 stop')).toBeDisabled();
  await context.setOffline(false);
  // The server stores the stops, but its answer never arrives.
  await page.route('**/imports/commit', async (r) => { await r.fetch(); await r.abort(); });
  await add(page, '1 stop').click();
  await expect(page.getByText('We lost the connection while adding your stops.')).toBeVisible();
  await page.getByRole('button', { name: 'Check again' }).click();
  await expect(page.getByText('Everything in this file is already logged.')).toBeVisible();
});

test('a location made offline is sent before the file is checked', async ({ page, context }) => {
  await setUp(page, { location: null });
  await synced(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Add a location' }).click();
  await addLocation(page, 'Pier 4', 'Street');
  await open(page);
  await context.setOffline(false);
  await upload(page, log([`${isoDay(3)},Pier 4,,,543,41,,,,,,`]));
  await expect(add(page, '1 stop')).toBeEnabled();
});

test('card visits: off unless ticked, shown as stored, and deleted for good', async ({ page }) => {
  await setUp(page);
  await synced(page);
  const kept = () => page.evaluate(async () => {
    const { items } = await (await fetch('/api/vendors')).json() as { items: { id: string }[] };
    return ((await (await fetch(`/api/vendors/${items[0]!.id}/card-visits`)).json()) as { visits: number }).visits;
  });
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByText('Nothing kept.')).toBeVisible();
  const file = square([1, 2, 3], 'Riverside Brewery', true);
  await open(page);
  await upload(page, file);
  const box = page.getByRole('checkbox', { name: /Keep 6 card visits too/ });
  await expect(box).not.toBeChecked();
  await add(page, '3 stops').click();
  await expect(page.getByRole('heading', { name: 'Added' })).toBeVisible();
  expect(await kept()).toBe(0);

  // The stops are in already. The codes can still be kept.
  await page.getByRole('button', { name: 'Import another file' }).click();
  await upload(page, file);
  await expect(page.getByText('Everything in this file is already logged.')).toBeVisible();
  await box.check();
  await page.getByRole('button', { name: 'Keep 6 card visits', exact: true }).click();
  await expect(page.getByText(/^6 card visits kept/)).toBeVisible();
  expect(await kept()).toBe(6);

  await page.getByRole('button', { name: 'See your stops' }).click();
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByText(/6 card sales with 2 different codes/)).toBeVisible();
  await expect(page.getByText(/^Code /)).toHaveCount(5);
  await page.getByRole('button', { name: 'Delete card visits' }).click();
  await expect(page.getByText('Your stops and sales stay.')).toBeVisible();
  await page.getByRole('button', { name: 'Keep them' }).click();
  expect(await kept()).toBe(6);
  await page.getByRole('button', { name: 'Delete card visits' }).click();
  await page.getByRole('button', { name: 'Delete them' }).click();
  await expect(page.getByText('Nothing kept.')).toBeVisible();
  expect(await kept()).toBe(0);
  expect(await stopsOnServer(page)).toBe(3);
});

test('setup leads to the import and back', async ({ page }) => {
  await setUp(page);
  await page.goto('/setup');
  await page.getByRole('button', { name: /Import a sales export/ }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Download the sheet' }).click()]);
  expect(download.suggestedFilename()).toBe('regulars-log.csv');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your history' })).toBeVisible();
});

test('a 15 MB file gets through', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the size does not depend on the screen');
  test.setTimeout(120_000);
  await setUp(page);
  await open(page);
  const pad = 'x'.repeat(200);
  const lines = Array.from({ length: 62_000 }, (_, i) => `${isoDay(1 + (i % 300))},12:${String(i % 60).padStart(2, '0')},4.50,o${i},${pad}`);
  const content = ['date,time,amount,order id,note', ...lines].join('\n');
  expect(content.length).toBeGreaterThan(14_000_000);
  const started = Date.now();
  await upload(page, content);
  await expect(page.getByText('300 of 300 days still to set')).toBeVisible({ timeout: 60_000 });
  console.log(`${(content.length / 1e6).toFixed(1)} MB previewed in ${Date.now() - started} ms`);
});

test.describe('how it looks', () => {
  test.skip(({ isMobile }) => isMobile, 'sets its own sizes');
  test.setTimeout(120_000);
  for (const size of SIZES) test(`import at ${size.width}px`, async ({ page }) => {
    const check = checkAt(size);
    await page.setViewportSize(size);
    await setUp(page, { location: 'Riverside Brewery and Taproom on the Green' });
    await open(page);
    await check(page, 'import-choose');
    await upload(page, 'When,Took\n2026-01-02,5');
    await expect(page.getByRole('button', { name: 'Pick the columns' })).toBeEnabled();
    await check(page, 'import-missing');
    await page.getByRole('button', { name: 'Pick the columns' }).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('button', { name: 'Use these columns' }).click();
    await check(page, 'import-columns');
    await sheet.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('button', { name: 'Choose a different file' }).click();

    let release = () => {};
    const held = new Promise<void>((done) => { release = done; });
    await page.route('**/imports/preview', async (r) => { await held; await r.fallback(); });
    await upload(page, square(Array.from({ length: 45 }, (_, i) => i + 1), 'Taco Norte Main Register Number One', true), 'transactions-2026-very-long-file-name-from-the-dashboard.csv');
    await expect(page.getByRole('status', { name: 'Checking your file' })).toBeVisible();
    await check(page, 'import-loading');
    release();
    await page.getByRole('button', { name: 'Match the places' }).click();
    await check(page, 'import-places');
    await sheet.getByLabel(/What Taco Norte/).selectOption('It changes by day');
    await sheet.getByRole('button', { name: 'Use these places' }).click();
    await page.getByRole('button', { name: 'Say where you were' }).click();
    await check(page, 'import-days');
    await sheet.getByLabel(/^Every /).first().selectOption({ index: 1 });
    await sheet.getByRole('button', { name: 'Use these locations' }).click();
    await expect(page.getByText(/will be left behind/)).toBeVisible();
    await page.getByRole('button', { name: /New stops/ }).click();
    await page.getByRole('checkbox', { name: /card visits too/ }).check();
    await check(page, 'import-review');
    await page.route('**/imports/commit', (r) => r.abort());
    await page.getByRole('button', { name: /^Add \d+ stops$/ }).click();
    await expect(page.getByText('We lost the connection')).toBeInViewport();
    await check(page, 'import-lost');
    await page.unroute('**/imports/commit');
    await page.getByRole('button', { name: 'Check again' }).click();
    await page.getByRole('button', { name: /^Add \d+ stops$/ }).click();
    await expect(page.getByRole('heading', { name: 'Added' })).toBeVisible();
    await check(page, 'import-done');
    await page.getByRole('button', { name: 'See your stops' }).click();
    await page.getByRole('link', { name: 'Settings' }).click();
    await page.getByRole('button', { name: 'Delete card visits' }).click();
    await check(page, 'settings-cards');
  });
});
