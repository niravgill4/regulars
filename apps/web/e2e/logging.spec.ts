import { expect, test } from './town';
import { addLocation, dayWith, fillStop, isoDay, linkFor, logged, newEmail, setUp, signIn, synced } from './helpers';

test('signing in: a bad address, a used link, and the token leaving the address bar', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/welcome/);
  await page.getByRole('button', { name: 'Send me a link' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Enter your email' })).toBeVisible();
  const email = await signIn(page);
  await expect(page.getByRole('heading', { name: 'Your truck' })).toBeVisible();
  const link = linkFor(email);
  await page.goto(link);
  await expect.poll(() => page.url()).not.toContain('token');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'This link no longer works' })).toBeVisible();
});

test('signed out: the log is kept, and sent after signing back in', async ({ page, context }) => {
  await setUp(page);
  const email = await page.evaluate(async () => ((await (await fetch('/api/auth/session')).json()) as { owner: { email: string } }).owner.email);
  await synced(page);
  await context.clearCookies();
  await page.getByRole('button', { name: 'Log today’s sales' }).click();
  await fillStop(page, { sales: '640' });
  await expect(page.getByText('You’re signed out.')).toBeVisible();
  await page.getByRole('button', { name: 'Sign in' }).click();
  await signIn(page, email);
  await expect(dayWith(page, '$640')).toBeVisible();
  await synced(page);
  await expect(page.getByText('You’re signed out.')).toHaveCount(0);
});

test('a second owner on the same phone never gets the first one\'s stops', async ({ page, context }) => {
  await setUp(page);
  await synced(page);
  await context.clearCookies();
  await page.getByRole('button', { name: 'Log today’s sales' }).click();
  await fillStop(page, { sales: '640' });
  await expect(page.getByText('You’re signed out.')).toBeVisible();
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'This device has someone else’s stops' })).toBeVisible();
  await page.getByRole('button', { name: 'Delete it and continue' }).click();
  await expect(page.getByRole('heading', { name: 'Your truck' })).toBeVisible();
  expect(await page.evaluate(async () => (await (await fetch('/api/vendors')).json()) as unknown)).toEqual({ items: [] });
});

test('signing out clears the phone, and signing in brings everything back', async ({ page }) => {
  await setUp(page);
  await page.getByRole('button', { name: 'Log today’s sales' }).click();
  await fillStop(page, { sales: '640' });
  await synced(page);
  const email = await page.evaluate(async () => ((await (await fetch('/api/auth/session')).json()) as { owner: { email: string } }).owner.email);
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/welcome/);
  await signIn(page, email);
  await expect(dayWith(page, '$640')).toBeVisible();
});

test('log today, see it on the map page and the Sales page, edit it, and it survives a reload', async ({ page }) => {
  await setUp(page);
  await page.getByRole('button', { name: 'Log today’s sales' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Save stop' }).click();
  await expect(page.getByRole('dialog').getByText('Enter the sales for this stop')).toBeVisible();
  await fillStop(page, { sales: '1,240.50', orders: '86' });
  await expect(page.getByText('Saved.')).toBeVisible();
  await expect(dayWith(page, '$1,241')).toBeVisible();
  await synced(page);
  await page.reload();
  await page.getByRole('link', { name: 'Sales', exact: true }).click();
  await expect(logged(page, /Riverside Brewery.*86/)).toContainText('$1,240.50');
  await logged(page, 'Riverside Brewery').click();
  await page.getByRole('dialog').getByLabel('Sales').fill('900');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(logged(page, '$900')).toBeVisible();
  await page.getByRole('link', { name: 'Map' }).click();
  await expect(page.getByText('Log 19 more stops, over at least 7 more weeks, to unlock forecasts.')).toBeVisible();
});

test('a week of stops logged offline is kept through a reload and sent later', async ({ page, context }) => {
  await setUp(page);
  await synced(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.getByRole('link', { name: 'Sales', exact: true }).click();
  await expect(page.getByText('No stops yet.')).toBeVisible();
  for (let back = 0; back < 7; back++) {
    await page.getByRole('button', { name: 'Log sales' }).click();
    await fillStop(page, { sales: String(500 + back), orders: '40', back });
  }
  await expect(page.getByText('Saved on this device, will sync when online.').first()).toBeVisible();
  await expect(page.getByText('Waiting to sync')).toHaveCount(7);

  await page.reload();
  await expect(page.getByText('Waiting to sync')).toHaveCount(7);
  await page.getByRole('link', { name: 'Map' }).click();
  await expect(page.getByRole('heading', { name: 'This week so far' })).toBeVisible();
  await page.getByRole('link', { name: 'Sales', exact: true }).click();
  await expect(page.getByText('Waiting to sync')).toHaveCount(7);

  await context.setOffline(false);
  await synced(page);
  const vendorId = await page.evaluate(async () => ((await (await fetch('/api/vendors')).json()) as { items: { id: string }[] }).items.map((v) => v.id));
  const counts = await Promise.all(vendorId.map(async (id) => ((await (await page.request.get(`/api/vendors/${id}/stops`)).json()) as { total: number }).total));
  expect(counts).toContain(7);
});

test('setup itself works offline once the app has been opened', async ({ page, context }) => {
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Your truck' })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await setUp(page, { signedIn: true });
  await page.getByRole('button', { name: 'Log today’s sales' }).click();
  await fillStop(page, { sales: '700' });
  await expect(page.getByText(/changes waiting/)).toBeVisible();
  await context.setOffline(false);
  await synced(page);
  await expect(page.getByText(/changes waiting/)).toHaveCount(0);
});

test('cancelled stops, a second visit the same day, and unsaved work', async ({ page }) => {
  await setUp(page);
  await page.getByRole('button', { name: 'Log today’s sales' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('switch', { name: 'Cancelled?' }).check();
  await expect(sheet.getByLabel('Sales')).toBeHidden();
  await sheet.getByRole('radio', { name: 'Weather' }).check();
  await sheet.getByRole('button', { name: 'Save cancelled stop' }).click();
  await expect(page.getByRole('button', { name: /cancelled\. Edit/ })).toBeVisible();

  await page.getByRole('button', { name: 'Log another stop' }).click();
  await expect(sheet.getByText('You already logged Riverside Brewery for today.')).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Save stop' })).toBeDisabled();
  await sheet.getByLabel('Start').fill('11:00');
  await sheet.getByLabel('Sales').fill('300');
  await page.goBack();
  await expect(sheet.getByText('You haven’t saved this yet.')).toBeVisible();
  await sheet.getByRole('button', { name: 'Keep editing' }).click();
  await sheet.getByRole('button', { name: 'Save stop' }).click();
  await expect(sheet).toBeHidden();
  await page.getByRole('link', { name: 'Sales', exact: true }).click();
  await expect(logged(page, '$300')).toBeVisible();
  await expect(logged(page, 'Cancelled')).toBeVisible();
});

test('the back button closes a sheet and stays on the page', async ({ page }) => {
  await setUp(page);
  await page.getByRole('link', { name: 'Sales', exact: true }).click();
  // The page shows a few milliseconds before the address changes. No person is that fast, but a test is.
  await expect(page).toHaveURL(/sales/);
  await page.getByRole('button', { name: 'Log sales' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page).toHaveURL(/sales/);
});

test('with no location yet, logging starts by adding one', async ({ page }) => {
  await setUp(page, { location: null });
  await page.getByRole('button', { name: 'Log today’s sales' }).click();
  await addLocation(page, 'Office Park', 'Offices');
  await expect(page.getByRole('dialog').getByRole('radio', { name: 'Office Park' })).toBeChecked();
  await fillStop(page, { sales: '410', orders: '30' });
  await page.getByRole('link', { name: 'Sales', exact: true }).click();
  await expect(logged(page, 'Office Park')).toBeVisible();
});

test('delete with undo, and filters', async ({ page, isMobile }) => {
  await setUp(page);
  await page.getByRole('link', { name: 'Sales', exact: true }).click();
  for (const back of [0, 35]) {
    await page.getByRole('button', { name: 'Log sales' }).click();
    await fillStop(page, { sales: String(100 + back), back });
  }
  const today = logged(page, '$100');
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
  await expect(logged(page, '$135')).toHaveCount(0);
});

test('a server that is down is not the same as lost work', async ({ page }) => {
  await setUp(page);
  await synced(page);
  await page.route('**/api/**', (r) => r.fulfill({ status: 500, body: 'Internal Server Error' }));
  await page.getByRole('button', { name: 'Log today’s sales' }).click();
  await fillStop(page, { sales: '50' });
  await expect(page.getByText('Can’t reach Regulars right now.')).toBeVisible();
  await page.unroute('**/api/**');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Can’t reach Regulars right now.')).toHaveCount(0);
  await synced(page);
});

test('a general area never saves what was typed, for a new spot or an old one', async ({ page }) => {
  await page.route('https://nominatim.openstreetmap.org/**', (r) => r.fulfill({ json: [{ display_name: '12 Oak Street, Springfield', lat: '41.89237', lon: '-87.64518' }] }));
  await setUp(page);
  await synced(page);
  const saved = () => page.evaluate(async () => {
    const items = async (path: string) => ((await (await fetch(`/api/vendors${path}`)).json()) as { items: Record<string, unknown>[] }).items;
    const [place] = await items(`/${(await items(''))[0]!.id as string}/locations`);
    return { address: place!.address, area_only: place!.area_only, lat: place!.lat, lng: place!.lng };
  });
  const sheet = page.getByRole('dialog');
  const edit = async () => { await page.goto('/settings'); await page.getByRole('button', { name: /Riverside/ }).click(); };
  const find = async () => { await sheet.getByRole('button', { name: 'Find it' }).click(); await sheet.getByRole('button', { name: '12 Oak Street, Springfield' }).click(); };
  await edit();
  await sheet.getByLabel('Address (optional)').fill('12 Oak Street');
  await find();
  await sheet.getByRole('button', { name: 'Save location' }).click();
  await expect.poll(saved).toEqual({ address: '12 Oak Street, Springfield', area_only: false, lat: 41.89237, lng: -87.64518 });

  await edit();
  await sheet.getByLabel('Keep a general area only').check();
  await expect(sheet.getByText('We don’t save what you type here.')).toBeVisible();
  await sheet.getByRole('button', { name: 'Save location' }).click();
  await expect.poll(saved).toEqual({ address: null, area_only: true, lat: 41.89, lng: -87.65 });

  await edit();
  await sheet.getByLabel('Neighborhood or area (optional)').fill('12 Oak Street');
  await find();
  await sheet.getByLabel('Name', { exact: true }).fill('Riverside Home');
  await sheet.getByRole('button', { name: 'Save location' }).click();
  await expect(page.getByRole('button', { name: /Riverside Home/ })).toBeVisible();
  await synced(page);
  expect(await saved()).toEqual({ address: null, area_only: true, lat: 41.89, lng: -87.65 });
});

test('an address typed before the page has finished loading still works', async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((done) => { release = done; });
  await page.route('**/_next/static/**/*.js*', async (r) => { await held; await r.continue(); });
  await page.goto('/welcome', { waitUntil: 'commit' });
  await page.getByLabel('Email').fill(newEmail());
  release();
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Send me a link' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
});

test('every page has its own title', async ({ page }) => {
  await page.goto('/welcome');
  await expect(page).toHaveTitle('Sign in | Regulars');
  await setUp(page);
  await expect(page).toHaveTitle('Regulars');
  for (const name of ['Planner', 'Analytics', 'Sales', 'Settings']) {
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name }).click();
    await expect(page).toHaveTitle(`${name} | Regulars`);
  }
  await page.goto('/planner/compare');
  await expect(page).toHaveTitle('Compare plans | Regulars');
});
