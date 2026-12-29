// What changes once the app is on the internet: who may sign in, which host names answer,
// and how the sign-in email leaves. See docs/HOSTING.md.
import { describe, expect, it, vi } from 'vitest';
import { readSettings } from '../src/config.ts';
import { resendEmailSender } from '../src/email/sender.ts';
import { hostedEngine } from '../src/engine/hosted.ts';
import type { EngineError } from '../src/engine/types.ts';
import { setup, tokenIn } from './helpers.ts';

const ME = 'owner@example.com';
const STRANGER = 'stranger@example.com';
const CARD_KEY = 'k'.repeat(32);
const HOSTED = { APP_URL: 'https://regulars.example', OWNER_EMAILS: ME, RESEND_API_KEY: 'key', CARD_KEY };

describe('who may sign in', () => {
  const only = () => setup({ allowedEmails: new Set([ME]) });

  it('gives a stranger the same answer, but sends and stores nothing', async () => {
    const { send, query, outbox } = await only();
    const res = await send('POST', '/api/auth/link', { email: STRANGER });
    expect([res.status, res.body]).toEqual([202, { sent: true }]);
    expect(outbox).toHaveLength(0);
    expect(await query('select * from sign_in_links')).toEqual([]);
  });

  it('lets the owner in, however the address is typed', async () => {
    const { send, signIn, outbox } = await only();
    await signIn(' Owner@Example.com ');
    expect(outbox).toHaveLength(1);
    expect((await send('GET', '/api/auth/session')).status).toBe(401);
  });

  it('refuses a link and a session for an address that was removed from the list', async () => {
    const allowedEmails = new Set([ME]);
    const { send, signIn, outbox } = await setup({ allowedEmails });
    const cookie = await signIn(ME);
    await send('POST', '/api/auth/link', { email: ME });
    allowedEmails.delete(ME);
    expect((await send('GET', '/api/auth/session', undefined, { cookie })).status).toBe(401);
    expect((await send('POST', '/api/auth/verify', { token: tokenIn(outbox.at(-1)!) })).status).toBe(400);
  });
});

describe('which host names answer', () => {
  it('answers on the web address as well as this computer, and nowhere else', async () => {
    const { send } = await setup({ appUrl: 'https://regulars.example' });
    expect((await send('GET', '/health', undefined, { host: 'regulars.example' })).status).toBe(200);
    expect((await send('GET', '/health')).status).toBe(200);
    expect((await send('GET', '/health', undefined, { host: 'evil.example' })).status).toBe(403);
  });
});

describe('settings', () => {
  it('needs nothing on your own computer, and lets anyone sign in there', () => {
    expect(readSettings({})).toEqual({ appUrl: 'http://localhost:3000', allowedEmails: null, resend: null, cardKey: null });
  });

  it('reads the owner list and the email key on the web', () => {
    expect(readSettings({ ...HOSTED, OWNER_EMAILS: ' Owner@Example.com, two@example.com ' })).toEqual({
      appUrl: 'https://regulars.example',
      allowedEmails: new Set([ME, 'two@example.com']),
      resend: { apiKey: 'key', from: 'Regulars <onboarding@resend.dev>' },
      cardKey: CARD_KEY,
    });
  });

  it('refuses to start on the web without an owner, an email key, a card key or https', () => {
    expect(() => readSettings({ ...HOSTED, CARD_KEY: 'short' })).toThrow('CARD_KEY');
    expect(() => readSettings({ ...HOSTED, OWNER_EMAILS: ' ' })).toThrow('OWNER_EMAILS');
    expect(() => readSettings({ ...HOSTED, RESEND_API_KEY: '' })).toThrow('RESEND_API_KEY');
    expect(() => readSettings({ ...HOSTED, APP_URL: 'http://regulars.example' })).toThrow('https');
    expect(() => readSettings({ ...HOSTED, OWNER_EMAILS: 'not-an-address' })).toThrow('OWNER_EMAILS');
  });
});

describe('sending the email', () => {
  const mail = { to: ME, subject: 'Hello', text: 'https://regulars.example/sign-in/verify#token=secret' };

  it('hands the message to Resend, with a time limit', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response('{"id":"1"}', { status: 200 }));
    await resendEmailSender({ apiKey: 'key', from: 'Regulars <a@example.com>' }, fetcher).send(mail);
    const [url, init] = fetcher.mock.calls[0]!;
    expect(url).toBe('https://api.resend.com/emails');
    expect(init!.method).toBe('POST');
    expect(new Headers(init!.headers).get('authorization')).toBe('Bearer key');
    expect(JSON.parse(init!.body as string)).toEqual({ from: 'Regulars <a@example.com>', ...mail });
    expect(init!.signal).toBeInstanceOf(AbortSignal);
  });

  it('fails with the status only, never the message or the link', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(`no: ${mail.to} ${mail.text}`, { status: 403 }));
    const error = await resendEmailSender({ apiKey: 'key', from: 'a@example.com' }, fetcher).send(mail).catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).name).toBe('ResendError 403');
    expect(String(error)).not.toMatch(/secret|owner@/);
  });
});

describe('the forecast engine on the web', () => {
  const URL_ = 'https://engine.internal/';
  const answering = (status: number, body: unknown) => vi.fn<typeof fetch>(async () => new Response(
    typeof body === 'string' ? body : JSON.stringify(body), { status }));
  const failure = (engine: ReturnType<typeof hostedEngine>) => engine({ command: 'plan' }).catch((e: EngineError) => e);

  it('posts the request and returns the answer, with a time limit', async () => {
    const fetcher = answering(200, { slots: [] });
    expect(await hostedEngine(URL_, fetcher)({ command: 'plan', as_of: '2026-12-29' })).toEqual({ slots: [] });
    const [url, init] = fetcher.mock.calls[0]!;
    expect([url, init!.method]).toEqual([URL_, 'POST']);
    expect(JSON.parse(init!.body as string)).toEqual({ command: 'plan', as_of: '2026-12-29' });
    expect(init!.signal).toBeInstanceOf(AbortSignal);
  });

  it('keeps why the engine said no', async () => {
    const change = await failure(hostedEngine(URL_, answering(400, { error: { code: 'invalid_change', message: 'No such stop.', index: 1 } })));
    expect(change).toMatchObject({ code: 'invalid_change', message: 'No such stop.', detail: { index: 1 } });
    const missing = { weeks: 2, stops: 6 };
    const early = await failure(hostedEngine(URL_, answering(422, { error: { code: 'not_enough_data', message: 'Not yet.', missing } })));
    expect(early).toMatchObject({ code: 'not_enough_data', detail: { missing } });
  });

  it('calls any other answer a failure, and no answer unavailable', async () => {
    expect(await failure(hostedEngine(URL_, answering(502, '<html>')))).toMatchObject({ code: 'failed' });
    expect(await failure(hostedEngine(URL_, async () => { throw new TypeError('fetch failed'); })))
      .toMatchObject({ code: 'unavailable' });
    expect(await failure(hostedEngine(undefined))).toMatchObject({ code: 'unavailable' });
  });
});
