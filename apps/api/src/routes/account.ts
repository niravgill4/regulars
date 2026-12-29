// The signed-in account: what is stored, downloading it, deleting it, and privacy settings. See docs/API.md.
import { asc, count, countDistinct, eq, max, min } from 'drizzle-orm';
import { Hono } from 'hono';
import { deleteCookie } from 'hono/cookie';
import { accountDelete, privacyPatch, type AccountData, type PrivacySettings } from '@regulars/contracts';
import { locations, owners, scenarios, stops, trucks, vendors, visits } from '../db/schema.ts';
import { eraseAccount } from '../lib/erase.ts';
import { parse } from '../lib/errors.ts';
import { exportFiles } from '../lib/export.ts';
import { privacyOf } from '../lib/privacy.ts';
import { zip } from '../lib/zip.ts';
import { body, SESSION_COOKIE, type AppDeps } from './context.ts';

const CHUNK = 64 * 1024;

export function accountRoutes({ db, now, llm, appUrl }: AppDeps) {
  const settings = async (ownerId: string): Promise<PrivacySettings> =>
    ({ ...await privacyOf(db, ownerId), ai_summaries_configured: llm !== null });

  return new Hono()
    .use('*', async (c, next) => {
      await next();
      c.res.headers.set('Cache-Control', 'no-store');
    })
    .get('/data', async (c) => {
      const { id, email } = c.get('owner');
      const mine = eq(vendors.owner_id, id);
      const names = await db.select({ name: vendors.name }).from(vendors).where(mine).orderBy(asc(vendors.name), asc(vendors.id));
      const [fleet] = await db.select({ n: count() }).from(trucks).innerJoin(vendors, eq(vendors.id, trucks.vendor_id)).where(mine);
      const [places] = await db.select({ n: count() }).from(locations).innerJoin(vendors, eq(vendors.id, locations.vendor_id)).where(mine);
      const [logged] = await db.select({ n: count(), first: min(stops.date), last: max(stops.date) })
        .from(stops).innerJoin(vendors, eq(vendors.id, stops.vendor_id)).where(mine);
      const [plans] = await db.select({ n: count() }).from(scenarios).innerJoin(vendors, eq(vendors.id, scenarios.vendor_id)).where(mine);
      const [cards] = await db.select({ n: countDistinct(visits.id) }).from(visits).innerJoin(vendors, eq(vendors.id, visits.vendor_id)).where(mine);
      return c.json<AccountData>({
        email, businesses: names.map((v) => v.name), trucks: fleet!.n, locations: places!.n, stops: logged!.n,
        first_stop: logged!.first, last_stop: logged!.last, plans: plans!.n, card_visits: cards!.n,
      });
    })
    .get('/export', async (c) => {
      const at = now();
      const packed = zip(await exportFiles(db, c.get('owner').id), at);
      // Sent in pieces: Vercel refuses a plain answer over 4.5 MB, but not a streamed one.
      let sent = 0;
      const stream = new ReadableStream<Uint8Array>({
        pull(out) {
          if (sent >= packed.length) return out.close();
          out.enqueue(packed.subarray(sent, sent += CHUNK));
        },
      });
      return new Response(stream, {
        headers: {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="regulars-export-${at.toISOString().slice(0, 10)}.zip"`,
        },
      });
    })
    .post('/delete', async (c) => {
      parse(accountDelete, await body(c));
      await eraseAccount(db, c.get('owner'));
      deleteCookie(c, SESSION_COOKIE, { path: '/', httpOnly: true, sameSite: 'Lax', secure: appUrl.startsWith('https:') });
      return c.body(null, 204);
    })
    .get('/privacy', async (c) => c.json(await settings(c.get('owner').id)))
    .patch('/privacy', async (c) => {
      const input = parse(privacyPatch, await body(c));
      const { id } = c.get('owner');
      if (Object.keys(input).length) await db.update(owners).set(input).where(eq(owners.id, id));
      return c.json(await settings(id));
    });
}
