import { expect, test } from '@playwright/test';
import { addLocation, fillStop, isoDay, setUp, synced } from './helpers';

test('from the welcome screen into setup, without pretending an email was sent', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/welcome/);
  await page.getByRole('button', { name: 'Send me a link' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Enter your email' })).toBeVisible();
  await page.getByLabel('Email').fill('owner@example.com');
  await page.getByRole('button', { name: 'Send me a link' }).click();
  await expect(page.getByText('no link was sent')).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: /Your truck|Which truck/ })).toBeVisible();
});

test('the three sign-in outcomes, against the agreed API', async ({ page }) => {
  await page.route('**/api/auth/link', (r) => r.fulfill({ status: 202, body: '' }));
  await page.goto('/welcome');
  await page.getByLabel('Email').fill('owner@example.com');
  await page.getByRole('button', { name: 'Send me a link' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();

  await page.route('**/api/auth/verify', (r) => r.fulfill({ status: 400, json: { error: { code: 'invalid_link', message: 'x' } } }));
  await page.goto('/sign-in/verify#token=abc');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'This link no longer works' })).toBeVisible();

  await page.route('**/api/auth/verify', (r) => r.fulfill({ json: { owner: { id: 'o', email: 'owner@example.com' } } }));
  await page.route('**/api/auth/session', (r) => r.fulfill({ json: { owner: { id: 'o', email: 'owner@example.com' } } }));
  await page.route('**/api/vendors', (r) => r.fulfill({ json: { items: [] } }));
  await page.goto('/welcome');
  await page.goto('/sign-in/verify#token=abc');
  await expect.poll(() => page.url()).not.toContain('token');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/setup/);
});

test('log today, see it on home, edit it, and it survives a reload', async ({ page }) => {
  await setUp(page);
  await page.getByRole('button', { name: 'Log today’s stop' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Save stop' }).click();
  await expect(page.getByRole('dialog').getByText('Enter the sales for this stop')).toBeVisible();
  await fillStop(page, { sales: '1,240.50', orders: '86' });
  await expect(page.getByText('Saved.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Riverside Brewery.*\$1,240\.50.*86 orders/ })).toBeVisible();
  await synced(page);
  await page.reload();
  await page.getByRole('button', { name: /Riverside Brewery/ }).click();
  await page.getByRole('dialog').getByLabel('Sales').fill('900');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('button', { name: /\$900/ })).toBeVisible();
  await expect(page.getByText('Log 19 more stops to unlock forecasts.')).toBeVisible();
});

test('a week of stops logged offline is kept through a reload and sent later', async ({ page, context }) => {
  await setUp(page);
  await synced(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.getByRole('link', { name: 'Stops' }).click();
  await expect(page.getByText('No stops yet.')).toBeVisible();
  for (let back = 0; back < 7; back++) {
    await page.getByRole('button', { name: 'Log a stop' }).click();
    await fillStop(page, { sales: String(500 + back), orders: '40', back });
  }
  await expect(page.getByText('Saved on this phone, will sync when online.').first()).toBeVisible();
  await expect(page.getByText('Waiting to sync')).toHaveCount(7);

  await page.reload();
  await expect(page.getByText('Waiting to sync')).toHaveCount(7);
  await page.getByRole('link', { name: 'Home' }).click();
  await expect(page.getByRole('heading', { name: 'This week' })).toBeVisible();
  await page.getByRole('link', { name: 'Stops' }).click();

  await context.setOffline(false);
  await synced(page);
  const vendorId = await page.evaluate(async () => ((await (await fetch('/api/vendors')).json()) as { items: { id: string }[] }).items.map((v) => v.id));
  const counts = await Promise.all(vendorId.map(async (id) => ((await (await page.request.get(`/api/vendors/${id}/stops`)).json()) as { total: number }).total));
  expect(counts).toContain(7);
});

test('setup itself works offline once the app has been opened', async ({ page, context }) => {
  await page.goto('/setup');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await setUp(page);
  await page.getByRole('button', { name: 'Log today’s stop' }).click();
  await fillStop(page, { sales: '700' });
  await expect(page.getByText(/changes waiting/)).toBeVisible();
  await context.setOffline(false);
  await synced(page);
  await expect(page.getByText(/changes waiting/)).toHaveCount(0);
});

test('cancelled stops, a second visit the same day, and unsaved work', async ({ page }) => {
  await setUp(page);
  await page.getByRole('button', { name: 'Log today’s stop' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('switch', { name: 'Cancelled?' }).check();
  await expect(sheet.getByLabel('Sales')).toBeHidden();
  await sheet.getByRole('radio', { name: 'Weather' }).check();
  await sheet.getByRole('button', { name: 'Save cancelled stop' }).click();
  await expect(page.getByRole('button', { name: /Cancelled/ })).toBeVisible();

  await page.getByRole('button', { name: 'Log another stop today' }).click();
  await expect(sheet.getByText('You already logged Riverside Brewery for today.')).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Save stop' })).toBeDisabled();
  await sheet.getByLabel('Start').fill('11:00');
  await sheet.getByLabel('Sales').fill('300');
  await page.goBack();
  await expect(sheet.getByText('You haven’t saved this yet.')).toBeVisible();
  await sheet.getByRole('button', { name: 'Keep editing' }).click();
  await sheet.getByRole('button', { name: 'Save stop' }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('button', { name: /\$300/ })).toBeVisible();
});

test('the back button closes a sheet and stays on the page', async ({ page }) => {
  await setUp(page);
  await page.getByRole('link', { name: 'Stops' }).click();
  await page.getByRole('button', { name: 'Log a stop' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page).toHaveURL(/stops/);
});

test('with no location yet, logging starts by adding one', async ({ page }) => {
  await setUp(page, { location: null });
  await page.getByRole('button', { name: 'Log today’s stop' }).click();
  await addLocation(page, 'Office Park', 'Offices');
  await expect(page.getByRole('dialog').getByRole('radio', { name: 'Office Park' })).toBeChecked();
  await fillStop(page, { sales: '410', orders: '30' });
  await expect(page.getByRole('button', { name: /Office Park/ })).toBeVisible();
});

test('delete with undo, and filters', async ({ page, isMobile }) => {
  await setUp(page);
  await page.getByRole('link', { name: 'Stops' }).click();
  for (const back of [0, 1]) {
    await page.getByRole('button', { name: 'Log a stop' }).click();
    await fillStop(page, { sales: String(100 + back), back });
  }
  const today = page.getByRole('button', { name: /\$100/ });
  if (isMobile) {
    const box = (await today.boundingBox())!;
    const y = box.y + box.height / 2;
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: string, x?: number) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: x === undefined ? [] : [{ x, y }] });
    await touch('touchStart', 330);
    for (const x of [300, 240, 180, 110, 60]) await touch('touchMove', x);
    await touch('touchEnd');
  } else {
    await today.click();
    await page.getByRole('button', { name: 'Delete stop' }).click();
  }
  await expect(today).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(today).toBeVisible();
  await page.getByLabel('Month').selectOption(isoDay(0).slice(0, 7));
  await expect(today).toBeVisible();
});

test('a server that is down is not the same as lost work', async ({ page }) => {
  await setUp(page);
  await synced(page);
  await page.route('**/api/**', (r) => r.fulfill({ status: 500, body: 'Internal Server Error' }));
  await page.getByRole('button', { name: 'Log today’s stop' }).click();
  await fillStop(page, { sales: '50' });
  await expect(page.getByText('Can’t reach Regulars right now.')).toBeVisible();
  await page.unroute('**/api/**');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Can’t reach Regulars right now.')).toHaveCount(0);
  await synced(page);
});
