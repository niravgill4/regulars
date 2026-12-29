import { expect, type Page } from '@playwright/test';

/** Signed-out browser to an empty home screen, by way of all three setup steps. */
export async function setUp(page: Page, { location = 'Riverside Brewery' as string | null } = {}) {
  await page.goto('/setup');
  await page.getByLabel('Truck name').fill('Taco Norte');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('heading', { name: 'Your locations' })).toBeVisible();
  if (location) {
    await addLocation(page, location);
    await page.getByRole('button', { name: 'Next' }).click();
  } else await page.getByRole('button', { name: 'Skip for now' }).click();
  await page.getByRole('button', { name: 'Start fresh' }).click();
  await expect(page.getByRole('button', { name: 'Log today’s stop' })).toBeVisible();
}

export async function addLocation(page: Page, name: string, type = 'Brewery') {
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByRole('radio', { name: type }).check();
  await page.getByLabel('Start').fill('17:00');
  await page.getByLabel('End').fill('21:00');
  await page.getByRole('button', { name: 'Save location' }).click();
}

export const isoDay = (back: number) => {
  const local = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' });
  return local.format(Date.now() - back * 86_400_000);
};

export async function fillStop(page: Page, { sales, orders, back = 0 }: { sales: string; orders?: string; back?: number }) {
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Sales').fill(sales);
  if (orders) await sheet.getByLabel('Orders').fill(orders);
  if (back) {
    await sheet.getByRole('button', { name: 'Edit date' }).click();
    await sheet.getByLabel('Date', { exact: true }).fill(isoDay(back));
  }
  await sheet.getByRole('button', { name: 'Save stop' }).click();
  await expect(sheet).toBeHidden();
}

export const synced = (page: Page) => expect(page.getByText('Waiting to sync')).toHaveCount(0);
