import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { LOCAL_HOSTS } from './settings.ts';
import { HttpError } from './lib/errors.ts';
import { gunzip } from './lib/gunzip.ts';
import { accountRoutes } from './routes/account.ts';
import { authRoutes } from './routes/auth.ts';
import { modelRoutes } from './routes/model.ts';
import { scenarioRoutes } from './routes/scenarios.ts';
import { cardVisitRoutes } from './routes/card-visits.ts';
import { importRoutes } from './routes/imports.ts';
import { requireOwner, type AppDeps } from './routes/context.ts';
import { placeRoutes } from './routes/places.ts';
import { stopRoutes } from './routes/stops.ts';
import { vendorRoutes } from './routes/vendors.ts';

export type { AppDeps };

const IMPORT_LIMIT = 40 * 1024 * 1024;
const IMPORT_PATH = /^\/api\/vendors\/[^/]+\/imports\//;
/** The only /api routes that work without a session. */
const OPEN_ROUTES = new Set(['/api/auth/link', '/api/auth/verify', '/api/auth/sign-out']);

export function createApp(deps: AppDeps) {
  const app = new Hono();
  const fail = (error: HttpError) => Response.json(
    { error: { code: error.code, message: error.message, ...error.extra } },
    { status: error.status },
  );

  const webHost = new URL(deps.appUrl).hostname;
  // Only this computer and the app's own web address get answers, so another name pointed at
  // the server is refused. The JSON rule also stops other web pages using an owner's session cookie to write.
  app.use('*', async (c, next) => {
    const host = (c.req.header('host') ?? '').replace(/:\d+$/, '');
    if (!LOCAL_HOSTS.has(host) && host !== webHost) throw new HttpError(403, 'forbidden', 'This API does not answer at that address.');
    const writes = c.req.method === 'POST' || c.req.method === 'PATCH' || c.req.method === 'PUT';
    if (writes && !c.req.header('content-type')?.startsWith('application/json')) {
      throw new HttpError(415, 'unsupported_media_type', 'Send the request as JSON.');
    }
    await next();
  });
  const limit = (maxSize: number) => bodyLimit({ maxSize, onError: () => fail(new HttpError(413, 'too_large', 'That request is too big.')) });
  // Imports carry a whole export file. Everything else is small.
  const small = limit(64 * 1024), file = limit(IMPORT_LIMIT);
  app.use('*', (c, next) => (IMPORT_PATH.test(c.req.path) ? file : small)(c, next));

  app.use('/api/*', async (c, next) => {
    if (!OPEN_ROUTES.has(c.req.path)) c.set('owner', await requireOwner(deps, c));
    await next();
  });
  // Vercel refuses request bodies over 4.5 MB, so the web app gzips big files. This comes after the
  // session check: only an owner can make the server unpack anything.
  app.use('/api/*', async (c, next) => {
    if (IMPORT_PATH.test(c.req.path) && c.req.header('content-encoding') === 'gzip') {
      const headers = new Headers(c.req.raw.headers);
      headers.delete('content-encoding');
      headers.delete('content-length');
      c.req.raw = new Request(c.req.raw.url, { method: c.req.raw.method, headers, body: await gunzip(c.req.raw, IMPORT_LIMIT) });
    }
    await next();
  });

  app.get('/health', (c) => c.json({ status: 'ok', service: 'regulars-api' }));
  app.route('/api/auth', authRoutes(deps));
  app.route('/api/account', accountRoutes(deps));
  app.route('/api/vendors', vendorRoutes(deps));
  app.route('/api/vendors/:vendorId/trucks', placeRoutes(deps, 'truck'));
  app.route('/api/vendors/:vendorId/locations', placeRoutes(deps, 'location'));
  app.route('/api/vendors/:vendorId/stops', stopRoutes(deps));
  app.route('/api/vendors/:vendorId/scenarios', scenarioRoutes(deps));
  app.route('/api/vendors/:vendorId', modelRoutes(deps));
  app.route('/api/vendors/:vendorId/imports', importRoutes(deps));
  app.route('/api/vendors/:vendorId/card-visits', cardVisitRoutes(deps));

  app.notFound(() => fail(new HttpError(404, 'not_found', 'There is nothing at that address.')));
  app.onError((error) => {
    if (error instanceof HttpError) return fail(error);
    // Only the error type: messages from the database can contain addresses or notes.
    console.error('Unhandled error:', error.name, (error as { code?: string }).code ?? '');
    return fail(new HttpError(500, 'internal', 'Something went wrong on our side. Please try again.'));
  });
  return app;
}
