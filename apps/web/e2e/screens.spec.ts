// Every screen and state, at both phone widths and on a desktop, light and dark:
// no accessibility violations, nothing wider than the screen, no small touch targets.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { fillStop, newEmail, setUp, signIn } from './helpers';

const SIZES = [{ width: 320, height: 640 }, { width: 375, height: 740 }, { width: 1280, height: 800 }];
const shots = process.env.SHOTS;

type Check = (page: Page, name: string) => Promise<void>;
const checkAt = (size: (typeof SIZES)[number]): Check => async (page, name) => {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.setViewportSize(size);
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const where = `${name} ${size.width} ${colorScheme}`;
    const wide = await page.evaluate(() => {
      const scope = document.querySelector('dialog[open]') ?? document.documentElement;
      return [scope, ...scope.querySelectorAll('*')].filter((e) => e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0 && getComputedStyle(e).overflowX === 'auto' || e.getBoundingClientRect().right > window.innerWidth + 1).map((e) => e.outerHTML.slice(0, 120));
    });
    expect(wide, `${where}: too wide`).toEqual([]);
    const small = await page.evaluate(() => [...(document.querySelector('dialog[open]') ?? document).querySelectorAll('button, a, select, input:not([type=radio],[type=checkbox])')]
      .map((e) => ({ r: e.getBoundingClientRect(), html: e.outerHTML.slice(0, 100) })).filter(({ r }) => r.width && (r.height < 44 || r.width < 44)).map((x) => x.html));
    expect(small, `${where}: small target`).toEqual([]);
    const { violations } = await new AxeBuilder({ page: page as never }).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 120)).join(' | ')}`), where).toEqual([]);
    if (shots) await page.screenshot({ path: `${shots}/${where.replaceAll(' ', '-')}.png` });
  }
};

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

test('home, stops, sheets, scenarios and settings', async ({ page }) => {
  await setUp(page, { location: 'Riverside Brewery and Taproom on the Green' });
  await check(page, 'home-empty');
  await page.goto('/stops');
  await expect(page.getByText('No stops yet.')).toBeVisible();
  await check(page, 'stops-empty');
  for (const [back, sales, orders] of [[0, '1240', '86'], [1, '980.50', '71'], [7, '1105', '80'], [8, '1390', '97']] as const) {
    await page.getByRole('button', { name: 'Log a stop' }).click();
    await fillStop(page, { sales, orders, back });
  }
  await page.getByRole('button', { name: 'Log a stop' }).click();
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
  await check(page, 'stops');
  await page.getByRole('button', { name: /\$1,240/ }).click();
  await check(page, 'edit-stop');
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  // Closing a sheet steps back in history. Faster than any tap, goto() would race with that.
  await expect.poll(() => page.evaluate(() => Boolean((window.history.state as { sheet?: boolean } | null)?.sheet))).toBe(false);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'This week' })).toBeVisible();
  await check(page, 'home');
  await page.goto('/scenarios');
  await expect(page.getByText(/more stops to unlock/)).toBeVisible();
  await check(page, 'scenarios');
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Locations' })).toBeVisible();
  await check(page, 'settings');
  await page.getByRole('button', { name: /Riverside/ }).click();
  await check(page, 'edit-location');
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
  await page.goto('/stops');
  await expect(page.getByRole('status', { name: 'Loading your stops' })).toBeVisible();
  await check(page, 'stops-loading');
  await page.goto('/');
  await expect(page.getByRole('status', { name: 'Loading your week' })).toBeVisible();
  await check(page, 'home-loading');
  await expect.poll(() => release.length).toBeGreaterThan(0);
  release.forEach((fn) => fn());
  await expect(page.getByText('Can’t reach Regulars right now.')).toBeVisible();
  await check(page, 'home-unreachable');
});
});
