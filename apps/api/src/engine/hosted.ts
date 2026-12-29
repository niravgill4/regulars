// The engine on the web: a Python service only this app can reach (vercel.json, packages/forecast/app.py).
import { EngineError, engineFailure, type Engine } from './types.ts';

/** url is ENGINE_URL, which Vercel sets from the binding in vercel.json. */
export function hostedEngine(url: string | undefined, send: typeof fetch = fetch, timeoutMs = 280_000): Engine {
  return async (request) => {
    if (!url) throw new EngineError('unavailable', 'The forecast engine has no address.');
    let res: Response;
    try {
      res = await send(url, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      if ((error as Error).name === 'TimeoutError') throw new EngineError('failed', 'The forecast engine took too long.');
      throw new EngineError('unavailable', 'The forecast engine could not be reached.');
    }
    const body: any = await res.json().catch(() => undefined);
    if (res.ok && body !== undefined) return body;
    throw body?.error ? engineFailure(body) : new EngineError('failed', `The forecast engine answered ${res.status}.`);
  };
}
