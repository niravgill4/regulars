import type { Context } from 'hono';
import { eq } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { vendors } from '../db/schema.ts';
import { HttpError, notFound } from '../lib/errors.ts';
import type { WeatherProvider } from '../weather/provider.ts';

export type AppDeps = { db: Db; weather: WeatherProvider | null; now: () => Date };

export async function body(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new HttpError(400, 'invalid_request', 'The request was not valid JSON.');
  }
}

/** The one place a request is tied to a vendor. Sign-in checks belong here when auth is added. */
export function requireVendor(db: Db, c: Context) {
  const vendor = db.select().from(vendors).where(eq(vendors.id, c.req.param('vendorId') ?? '')).get();
  if (!vendor) throw notFound('vendor');
  return vendor;
}
