// On Vercel the API runs here, at the web app's own address. On your own computer next.config.ts
// passes /api to the API process instead, so this is not reached.
import { hostedApp } from '@regulars/api/hosted';

// The longest the free plan allows: a simulation carries on here after the answer has gone.
export const maxDuration = 300;

let app: ReturnType<typeof hostedApp> | undefined;
// Made on the first request: the build has no database or secrets to make it with.
const handle = (request: Request) => (app ??= hostedApp()).fetch(request);

export { handle as GET, handle as POST, handle as PATCH, handle as PUT, handle as DELETE };
