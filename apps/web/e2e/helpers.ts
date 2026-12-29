import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, type Page } from './town';

const OUTBOX = fileURLToPath(new URL('../../api/data/outbox/', import.meta.url));

/** The link in the newest message saved for this address. Local builds save email instead of sending it. */
export function linkFor(email: string): string {
  const mail = readdirSync(OUTBOX).sort().reverse().map((f) => readFileSync(OUTBOX + f, 'utf8')).find((text) => text.startsWith(`To: ${email}\n`));
  return mail!.match(/https?:\/\/\S+/)![0];
}
export const newEmail = () => `${crypto.randomUUID()}@example.com`;

/** The whole way in: ask for a link, open it, sign in. Ends on the first setup step for a new owner. */
export async function signIn(page: Page, email = newEmail()) {
  await page.goto('/welcome');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send me a link' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await page.goto(linkFor(email));
  await page.getByRole('button', { name: 'Sign in' }).click();
  return email;
}

/** A new owner, from the welcome screen to an empty map. */
export async function setUp(page: Page, { location = 'Riverside Brewery' as string | null, signedIn = false } = {}) {
  if (!signedIn) await signIn(page);
  await page.getByLabel('Truck name').fill('Taco Norte');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('heading', { name: 'Your locations' })).toBeVisible();
  if (location) {
    await addLocation(page, location);
    await page.getByRole('button', { name: 'Next' }).click();
  } else await page.getByRole('button', { name: 'Skip for now' }).click();
  await page.getByRole('button', { name: 'Start fresh' }).click();
  await expect(page.getByRole('button', { name: 'Log today’s sales' })).toBeVisible();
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

/** A logged stop on the Sales page: a line on a phone, a table row on a desktop. */
export const logged = (page: Page, text: string | RegExp) => page.locator('main').locator('li button, tr:has(button)').filter({ hasText: text });
/** A day with sales on the map's week panel. */
export const dayWith = (page: Page, text: string) => page.getByRole('region', { name: 'This week' }).getByRole('button', { name: new RegExp(`${text.replace('$', '\\$')}\\b.*Edit`) });

export const synced = (page: Page) => expect(page.getByText('Waiting to sync')).toHaveCount(0);
