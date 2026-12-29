// Sign-in by emailed link. The session itself is a cookie the browser keeps; see docs/API.md.
import type { Owner } from '@regulars/contracts';
import { call } from './api.ts';

export type Session = { state: 'signed-in'; owner: Owner } | { state: 'signed-out' } | { state: 'unreachable' };
export type AuthResult = { state: 'ok' } | { state: 'refused'; message: string } | { state: 'unreachable' };

export interface AuthClient {
  requestLink(email: string): Promise<AuthResult>;
  verify(token: string): Promise<AuthResult>;
  session(): Promise<Session>;
  signOut(): Promise<AuthResult>;
}

async function post(path: string, body: object): Promise<AuthResult> {
  const reply = await call<unknown>('POST', path, body);
  if (reply.ok) return { state: 'ok' };
  if (reply.kind === 'refused') return { state: 'refused', message: Object.values(reply.fields ?? {})[0] ?? reply.message };
  return reply.kind === 'signed-out' ? { state: 'refused', message: 'Please sign in again.' } : { state: 'unreachable' };
}

export const auth: AuthClient = {
  requestLink: (email) => post('/auth/link', { email }),
  verify: (token) => post('/auth/verify', { token }),
  signOut: () => post('/auth/sign-out', {}),
  async session() {
    const reply = await call<{ owner: Owner }>('GET', '/auth/session');
    if (reply.ok) return { state: 'signed-in', owner: reply.data.owner };
    return { state: reply.kind === 'signed-out' ? 'signed-out' : 'unreachable' };
  },
};
