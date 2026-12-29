import type { NextConfig } from 'next';

// The browser only ever talks to the web app's own address, so the sign-in cookie belongs to one origin.
// On your own computer /api is passed on to the API process. On Vercel app/api serves it.
const api = process.env.API_ORIGIN ?? 'http://127.0.0.1:4000';

export default {
  distDir: process.env.DIST_DIR ?? '.next',
  transpilePackages: ['@regulars/api', '@regulars/contracts', '@regulars/design'],
  env: { BUILD_ID: String(Date.now()) },
  devIndicators: false,
  poweredByHeader: false,
  rewrites: async () => (process.env.VERCEL ? [] : [{ source: '/api/:path*', destination: `${api}/api/:path*` }]),
} satisfies NextConfig;
