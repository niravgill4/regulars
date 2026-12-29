// Sign-in client. The API side is built separately; until it is there, every call answers "not-connected"
// and the app runs in its local, single-computer mode.
import { call } from './api.ts';

export type Owner = { id: string; email: string };
export type Session = { state: 'signed-in'; owner: Owner } | { state: 'signed-out' } | { state: 'not-connected' } | { state: 'unreachable' };
export type AuthResult = { state: 'ok' } | { state: 'refused'; message: string } | { state: 'not-connected' } | { state: 'unreachable' };

export interface AuthClient {
  requestLink(email: string): Promise<AuthResult>;
  verify(token: string): Promise<AuthResult>;
  session(): Promise<Session>;
  signOut(): Promise<AuthResult>;
}

const NOT_BUILT = 'not_found';

async function post(path: string, body: object): Promise<AuthResult> {
  const reply = await call<unknown>('POST', path, body);
  if (reply.ok) return { state: 'ok' };
  if (reply.kind === 'refused') {
    if (reply.code === NOT_BUILT) return { state: 'not-connected' };
    return { state: 'refused', message: Object.values(reply.fields ?? {})[0] ?? reply.message };
  }
  return reply.kind === 'signed-out' ? { state: 'refused', message: 'Please sign in again.' } : { state: 'unreachable' };
}

export const auth: AuthClient = {
  requestLink: (email) => post('/auth/link', { email }),
  verify: (token) => post('/auth/verify', { token }),
  signOut: () => post('/auth/sign-out', {}),
  async session() {
    const reply = await call<{ owner: Owner }>('GET', '/auth/session');
    if (reply.ok) return { state: 'signed-in', owner: reply.data.owner };
    if (reply.kind === 'signed-out') return { state: 'signed-out' };
    if (reply.kind === 'refused') return { state: 'not-connected' };
    return { state: 'unreachable' };
  },
};
