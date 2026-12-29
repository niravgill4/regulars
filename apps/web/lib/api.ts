// The only file that talks to the API.
import type { ApiError } from '@regulars/contracts';

export type Reply<T> =
  | { ok: true; data: T }
  /** The API understood the request and refused it. Sending the same thing again will not help. */
  | { ok: false; kind: 'refused'; code: string; message: string; fields?: Record<string, string>; existingId?: string }
  | { ok: false; kind: 'signed-out' }
  /** No answer, or a fault on the other side. Worth trying again. */
  | { ok: false; kind: 'unreachable' };

const SHOWN = ['daily_limit', 'engine_unavailable'];

export async function call<T>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown, timeoutMs = 20_000): Promise<Reply<T>> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
      cache: 'no-store',
    });
  } catch {
    return { ok: false, kind: 'unreachable' };
  }
  if (response.status === 204) return { ok: true, data: undefined as T };
  const json: unknown = await response.json().catch(() => null);
  if (response.ok) return json === null && response.status !== 202 ? { ok: false, kind: 'unreachable' } : { ok: true, data: json as T };
  if (response.status === 401) return { ok: false, kind: 'signed-out' };
  const error = (json as ApiError | null)?.error;
  // A reply that is not in the API's own error shape came from something in between.
  if (!error || response.status >= 500 || response.status === 429) {
    // These say what happened in words meant for the owner, and nothing retries them on its own.
    if (error && (path.startsWith('/auth/') || SHOWN.includes(error.code))) return { ok: false, kind: 'refused', code: error.code, message: error.message, fields: error.fields };
    return { ok: false, kind: 'unreachable' };
  }
  return { ok: false, kind: 'refused', code: error.code, message: error.message, fields: error.fields, existingId: error.existing_id };
}
