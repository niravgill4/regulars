// The only file that talks to the API.
import type { ApiError } from '@regulars/contracts';

export type Reply<T> =
  | { ok: true; data: T }
  /** The API understood the request and refused it. Sending the same thing again will not help. */
  | { ok: false; kind: 'refused'; code: string; message: string; fields?: Record<string, string>; existingId?: string }
  | { ok: false; kind: 'signed-out' }
  /** No answer, or a fault on the other side. Worth trying again. */
  | { ok: false; kind: 'unreachable' };

/** A big sales file is gzipped: the host refuses request bodies over 4.5 MB. */
async function encode(json: string) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (json.length < 1_000_000 || typeof CompressionStream === 'undefined') return { headers, body: json };
  const packed = new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'));
  return { headers: { ...headers, 'content-encoding': 'gzip' }, body: await new Response(packed).blob() };
}

const SHOWN = ['daily_limit', 'engine_unavailable'];

export async function call<T>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown, timeoutMs = 20_000): Promise<Reply<T>> {
  let response: Response;
  try {
    const sent = body === undefined ? null : await encode(JSON.stringify(body));
    response = await fetch(`/api${path}`, {
      method,
      headers: sent?.headers,
      body: sent?.body,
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
