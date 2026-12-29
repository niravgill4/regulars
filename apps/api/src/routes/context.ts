import type { Context } from 'hono';
import { getCookie } from 'hono/cookie';
import { and, eq } from 'drizzle-orm';
import type { Owner } from '@regulars/contracts';
import { sessionOwner } from '../auth.ts';
import type { Db } from '../db/client.ts';
import { vendors } from '../db/schema.ts';
import type { EmailSender } from '../email/sender.ts';
import type { Engine } from '../engine/types.ts';
import { HttpError, notFound } from '../lib/errors.ts';
import type { LlmClient } from '../narrative/llm.ts';
import type { WeatherProvider } from '../weather/provider.ts';

export type AppDeps = {
  db: Db;
  weather: WeatherProvider | null;
  now: () => Date;
  email: EmailSender;
  /** Secret for scrambling card digits. Kept outside the database, so a copy of the database cannot be unscrambled. */
  cardKey: string;
  /** Where the web app runs. Sign-in links point here. */
  appUrl: string;
  /** Keeps work going after the answer, on a host that would otherwise pause. */
  background?: (work: Promise<unknown>) => void;
  /** The only addresses that may sign in, lower case. Anyone may when there is no list. */
  allowedEmails?: ReadonlySet<string> | null;
  /** The forecast engine (engine/run.ts). */
  engine: Engine;
  /** Writes result summaries. Null without LLM settings: the template is used. */
  llm: LlmClient | null;
  /** Parameter draws per calibration. Tests use fewer than the default 500. */
  draws?: number;
};

export const mayEnter = ({ allowedEmails }: AppDeps, email: string) => !allowedEmails || allowedEmails.has(email);

export const SESSION_COOKIE = 'regulars_session';

declare module 'hono' {
  interface ContextVariableMap {
    /** Set on every /api route except the ones that are open in app.ts. */
    owner: Owner;
  }
}

export async function requireOwner(deps: AppDeps, c: Context): Promise<Owner> {
  const token = getCookie(c, SESSION_COOKIE);
  const owner = token ? await sessionOwner(deps.db, token, deps.now()) : undefined;
  if (!owner || !mayEnter(deps, owner.email)) throw new HttpError(401, 'unauthorized', 'Sign in to continue.');
  return owner;
}

export async function body(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new HttpError(400, 'invalid_request', 'The request was not valid JSON.');
  }
}

/** The one place a request is tied to a vendor. Another owner's vendor looks the same as a missing one. */
export async function requireVendor(db: Db, c: Context) {
  const [vendor] = await db.select().from(vendors)
    .where(and(eq(vendors.id, c.req.param('vendorId') ?? ''), eq(vendors.owner_id, c.get('owner').id)));
  if (!vendor) throw notFound('vendor');
  return vendor;
}
