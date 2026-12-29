import { randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { appOrigin } from '../src/config.ts';
import { localEmailSender } from '../src/email/sender.ts';
import { FIXTURES } from '../src/fixtures.ts';
import { seed } from '../src/seed.ts';
import { seedVendor, setup, tokenIn } from './helpers.ts';

const EMAIL = 'sam@example.com';
const later = (ms: number, from: Date) => new Date(from.getTime() + ms);
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

describe('asking for a sign-in link', () => {
  it('emails a link to the web app, and answers the same for a new or known address', async () => {
    const { send, signIn, outbox } = await setup();
    const fresh = await send('POST', '/api/auth/link', { email: EMAIL });
    await signIn(EMAIL);
    const known = await send('POST', '/api/auth/link', { email: EMAIL });
    expect([fresh.status, fresh.body]).toEqual([202, { sent: true }]);
    expect([known.status, known.body]).toEqual([202, { sent: true }]);
    expect(outbox[0]!.to).toBe(EMAIL);
    expect(outbox[0]!.text).toMatch(/http:\/\/localhost:3000\/sign-in\/verify#token=[\w-]{43}/);
  });

  it('keeps only a hash of the link token', async () => {
    const { send, query, outbox } = await setup();
    await send('POST', '/api/auth/link', { email: EMAIL });
    const rows = JSON.stringify(await query('select * from sign_in_links'));
    expect(rows).toContain(EMAIL);
    expect(rows).not.toContain(tokenIn(outbox[0]!));
  });

  it('rejects something that is not an email address', async () => {
    const { send, outbox } = await setup();
    for (const body of [{ email: 'sam' }, {}, { email: `${'a'.repeat(250)}@example.com` }]) {
      const res = await send('POST', '/api/auth/link', body);
      expect(res.status).toBe(400);
      expect(res.body.error.fields).toHaveProperty('email');
    }
    expect(outbox).toHaveLength(0);
  });

  it('sends at most five links to one address in 15 minutes', async () => {
    const { send, clock, outbox } = await setup();
    const ask = (email: string) => send('POST', '/api/auth/link', { email });
    for (let i = 0; i < 5; i++) expect((await ask(EMAIL)).status).toBe(202);
    const sixth = await ask(' SAM@example.com ');
    expect(sixth.status).toBe(429);
    expect(sixth.body.error.code).toBe('too_many_requests');
    expect((await ask('other@example.com')).status).toBe(202);
    clock.now = later(16 * MINUTE, clock.now);
    expect((await ask(EMAIL)).status).toBe(202);
    expect(outbox).toHaveLength(7);
  });

  it('says so when the email cannot be sent, and does not count the attempt', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { send, query } = await setup({ email: { send: async () => { throw new Error(`no route to ${EMAIL}`); } } });
    const res = await send('POST', '/api/auth/link', { email: EMAIL });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('email_failed');
    expect(await query('select * from sign_in_links')).toEqual([]);
    expect(JSON.stringify(log.mock.calls)).not.toContain(EMAIL);
    log.mockRestore();
  });
});

describe('opening the link', () => {
  const linkFor = async (app: Awaited<ReturnType<typeof setup>>, email = EMAIL) => {
    await app.send('POST', '/api/auth/link', { email });
    return tokenIn(app.outbox.at(-1)!);
  };

  it('signs the owner in with a cookie that scripts cannot read', async () => {
    const app = await setup();
    const res = await app.send('POST', '/api/auth/verify', { token: await linkFor(app) });
    expect(res.status).toBe(200);
    expect(res.body.owner).toEqual({ id: expect.any(String), email: EMAIL });
    const cookie = res.headers.get('set-cookie')!;
    expect(cookie).toMatch(/^regulars_session=[\w-]{43};/);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Path=/');
    expect(cookie).toContain(`Max-Age=${90 * 24 * 60 * 60}`);
    expect(cookie).not.toContain('Secure');
    const session = await app.send('GET', '/api/auth/session', undefined, { cookie: cookie.split(';')[0]! });
    expect(session.body).toEqual(res.body);
    const stored = JSON.stringify(await app.query('select * from sessions'));
    expect(stored).not.toContain(cookie.split(';')[0]!.split('=')[1]!);
  });

  it('marks the cookie Secure when the web app is served over https', async () => {
    const app = await setup({ appUrl: 'https://regulars.example' });
    const res = await app.send('POST', '/api/auth/verify', { token: await linkFor(app) });
    expect(res.headers.get('set-cookie')).toContain('Secure');
  });

  it('works once', async () => {
    const app = await setup();
    const token = await linkFor(app);
    expect((await app.send('POST', '/api/auth/verify', { token })).status).toBe(200);
    const again = await app.send('POST', '/api/auth/verify', { token });
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe('invalid_link');
    expect(again.headers.get('set-cookie')).toBeNull();
  });

  it('cancels the other links sent to the same address', async () => {
    const app = await setup();
    const first = await linkFor(app);
    const second = await linkFor(app);
    await app.send('POST', '/api/auth/verify', { token: second });
    expect((await app.send('POST', '/api/auth/verify', { token: first })).status).toBe(400);
  });

  it('stops working after 15 minutes', async () => {
    const app = await setup();
    const early = await linkFor(app, 'early@example.com');
    const late = await linkFor(app);
    app.clock.now = later(15 * MINUTE - 1000, app.clock.now);
    expect((await app.send('POST', '/api/auth/verify', { token: early })).status).toBe(200);
    app.clock.now = later(1000, app.clock.now);
    expect((await app.send('POST', '/api/auth/verify', { token: late })).body.error.code).toBe('invalid_link');
  });

  it('refuses a made-up token', async () => {
    const { send } = await setup();
    expect((await send('POST', '/api/auth/verify', { token: 'nope' })).body.error.code).toBe('invalid_link');
    expect((await send('POST', '/api/auth/verify', {})).status).toBe(400);
  });

  it('gives one account per email address', async () => {
    const { send, signIn, query } = await setup();
    const a = await signIn(EMAIL);
    const b = await signIn('Sam@Example.com');
    const who = async (cookie: string) => (await send('GET', '/api/auth/session', undefined, { cookie })).body.owner.id;
    expect(await who(a)).toBe(await who(b));
    expect(await query('select * from owners')).toHaveLength(1);
  });
});

describe('sessions', () => {
  it('end after 90 days', async () => {
    const { send, signIn, clock } = await setup();
    const cookie = await signIn(EMAIL);
    clock.now = later(90 * DAY - 1000, clock.now);
    expect((await send('GET', '/api/auth/session', undefined, { cookie })).status).toBe(200);
    clock.now = later(1000, clock.now);
    expect((await send('GET', '/api/auth/session', undefined, { cookie })).status).toBe(401);
  });

  it('end on sign out, without ending the owner’s other devices', async () => {
    const { send, signIn } = await setup();
    const phone = await signIn(EMAIL);
    const laptop = await signIn(EMAIL);
    const out = await send('POST', '/api/auth/sign-out', {}, { cookie: phone });
    expect(out.status).toBe(204);
    expect(out.headers.get('set-cookie')).toContain('Max-Age=0');
    expect((await send('GET', '/api/vendors', undefined, { cookie: phone })).status).toBe(401);
    expect((await send('GET', '/api/vendors', undefined, { cookie: laptop })).status).toBe(200);
    expect((await send('POST', '/api/auth/sign-out', {})).status).toBe(204);
  });

  // Walks the route table, so a route added later is covered without editing this test.
  it('are required by every API route except the sign-in ones', async () => {
    const { app, send } = await setup();
    const open = ['/api/auth/link', '/api/auth/verify', '/api/auth/sign-out'];
    const guarded = app.routes.filter((r) => r.method !== 'ALL' && r.path.startsWith('/api/') && !open.includes(r.path));
    expect(guarded.length).toBeGreaterThan(15);
    for (const { method, path } of guarded) {
      const url = path.replace(/:\w+/g, () => randomUUID());
      for (const cookie of ['', 'regulars_session=forged']) {
        const res = await send(method, url, method === 'GET' || method === 'DELETE' ? undefined : {}, { cookie });
        expect([res.status, res.body?.error.code], `${method} ${path}`).toEqual([401, 'unauthorized']);
      }
    }
  });
});

describe('owners only reach their own data', () => {
  async function twoOwners() {
    const app = await setup();
    const mine = await seedVendor(app.call);
    const stop = mine.stop();
    await app.call('POST', `${mine.base}/stops`, stop);
    const cookie = await app.signIn('intruder@example.com');
    const intruder: typeof app.call = (method, path, body) => app.send(method, path, body, { cookie });
    return { ...app, mine, stop, intruder };
  }

  it('lists only the owner’s vendors', async () => {
    const { intruder, call } = await twoOwners();
    expect((await intruder('GET', '/api/vendors')).body.items).toEqual([]);
    const theirs = await seedVendor(intruder);
    expect((await intruder('GET', '/api/vendors')).body.items.map((v: any) => v.id)).toEqual([theirs.vendor.id]);
    expect((await call('GET', '/api/vendors')).body.items).toHaveLength(1);
  });

  it('answers not found for every read and write under another owner’s vendor', async () => {
    const { intruder, call, mine, stop } = await twoOwners();
    const { base, location, truck } = mine;
    const attempts: [string, string, unknown?][] = [
      ['GET', base], ['PATCH', base, { name: 'Mine now' }],
      ['GET', `${base}/trucks`], ['POST', `${base}/trucks`, { id: randomUUID(), name: 'x' }],
      ['GET', `${base}/trucks/${truck.id}`], ['PATCH', `${base}/trucks/${truck.id}`, { name: 'x' }],
      ['DELETE', `${base}/trucks/${truck.id}`],
      ['GET', `${base}/locations`], ['GET', `${base}/locations/${location.id}`],
      ['PATCH', `${base}/locations/${location.id}`, { name: 'x' }], ['DELETE', `${base}/locations/${location.id}`],
      ['GET', `${base}/stops`], ['POST', `${base}/stops`, mine.stop({ date: '2026-12-22' })],
      ['GET', `${base}/stops/${stop.id}`], ['PATCH', `${base}/stops/${stop.id}`, { gross_sales_cents: 1 }],
      ['DELETE', `${base}/stops/${stop.id}`],
    ];
    for (const [method, path, body] of attempts) {
      const res = await intruder(method, path, body);
      expect([res.status, res.body?.error.code], `${method} ${path}`).toEqual([404, 'not_found']);
    }
    expect((await call('GET', `${base}/stops/${stop.id}`)).body.gross_sales_cents).toBe(54_300);
    expect((await call('GET', `${base}/stops`)).body.total).toBe(1);
  });

  it('leaves another owner’s vendor alone when asked to delete it', async () => {
    const { intruder, call, mine, stop } = await twoOwners();
    // The same answer as deleting something that never existed.
    expect((await intruder('DELETE', mine.base)).status).toBe(204);
    expect((await call('GET', mine.base)).status).toBe(200);
    expect((await call('GET', `${mine.base}/stops/${stop.id}`)).status).toBe(200);
  });

  it('does not hand out a record to someone who resends its create', async () => {
    const { intruder, mine, stop } = await twoOwners();
    const theirs = await seedVendor(intruder);
    for (const [path, body] of [
      ['/api/vendors', mine.vendor],
      [`${theirs.base}/trucks`, mine.truck],
      [`${theirs.base}/locations`, mine.location],
    ] as const) {
      const res = await intruder('POST', path, body);
      expect([res.status, res.body.error.code], path).toEqual([409, 'id_conflict']);
    }
    const resent = await intruder('POST', `${theirs.base}/stops`, stop);
    expect([resent.status, resent.body.error.code]).toEqual([409, 'id_conflict']);
  });

  it('hides vendors that have no owner', async () => {
    const { call, query, mine } = await twoOwners();
    await query('update vendors set owner_id = null');
    expect((await call('GET', '/api/vendors')).body.items).toEqual([]);
    expect((await call('GET', mine.base)).status).toBe(404);
    expect((await call('POST', '/api/vendors', mine.vendor)).status).toBe(409);
  });

  it('does not show the owner id in vendor responses', async () => {
    const { call, mine } = await twoOwners();
    for (const res of [await call('GET', mine.base), await call('POST', '/api/vendors', mine.vendor), await call('PATCH', mine.base, { name: 'n' })]) {
      expect(res.body).not.toHaveProperty('owner_id');
    }
  });
});

describe('local email sender', () => {
  it('writes each message to the outbox and prints the link without the address', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'outbox-'));
    const lines: string[] = [];
    const sender = localEmailSender(dir, (line) => lines.push(line));
    await sender.send({ to: EMAIL, subject: 'Sign in', text: 'Open http://localhost:3000/sign-in/verify#token=abc' });
    await sender.send({ to: EMAIL, subject: 'Sign in', text: 'Again' });
    const files = readdirSync(dir);
    expect(files).toHaveLength(2);
    expect(files.map((f) => readFileSync(join(dir, f), 'utf8')).join()).toContain(`To: ${EMAIL}`);
    expect(lines.join('\n')).toContain('http://localhost:3000/sign-in/verify#token=abc');
    expect(lines.join('\n')).not.toContain(EMAIL);
    rmSync(dir, { recursive: true });
  });
});

describe('seeding the synthetic vendors', () => {
  it('gives them to the named address, including ones made before sign-in', async () => {
    const { db, query, clock, send, signIn } = await setup();
    const deps = { db, weather: null, now: () => clock.now, appUrl: 'http://localhost:3000', cardKey: 'test-card-key', email: { send: async () => {} } };
    await seed(deps, 'demo@example.com');
    await query('update vendors set owner_id = null');
    await seed(deps, 'Sam@Example.com');
    const res = await send('GET', '/api/vendors', undefined, { cookie: await signIn(EMAIL) });
    expect(res.body.items).toHaveLength(FIXTURES.length);
    expect(await query('select * from sessions')).toHaveLength(1);
  });
});

describe('APP_URL', () => {
  it('becomes the origin that links point to, and is refused at start-up if it is not a web address', () => {
    expect(appOrigin(undefined)).toBe('http://localhost:3000');
    expect(appOrigin('https://regulars.example/app/')).toBe('https://regulars.example');
    for (const bad of ['localhost:3000', 'regulars.example', 'ftp://regulars.example']) {
      expect(() => appOrigin(bad), bad).toThrow('APP_URL');
    }
  });
});
