// The service worker. It keeps the app itself on the phone so it opens with no signal.
// It never touches /api: the owner's data lives in the browser's database (lib/db.ts).
export const dynamic = 'force-static';

const PAGES = ['/', '/stops', '/scenarios', '/scenarios/new', '/scenarios/view', '/settings', '/welcome', '/setup', '/import'];

const source = (build: string) => `
const CACHE = 'regulars-${build}';
const PAGES = ${JSON.stringify(PAGES)};
const EXTRA = ['/manifest.webmanifest', '/icon-192.png'];

const filesIn = (text) => [...new Set(text.match(/\\/_next\\/static\\/[^"'\\\\\\s)<>?]+/g) || [])];

async function install() {
  const cache = await caches.open(CACHE);
  const files = new Set();
  await Promise.all(PAGES.map(async (page) => {
    const response = await fetch(page, { cache: 'reload' });
    if (!response.ok) throw new Error('Could not store ' + page);
    filesIn(await response.clone().text()).forEach((f) => files.add(f));
    await cache.put(page, response);
  }));
  for (const file of [...files]) {
    const response = await fetch(file);
    if (!response.ok) continue;
    if (file.endsWith('.css')) {
      const text = await response.clone().text();
      for (const [, url] of text.matchAll(/url\\(["']?([^"')]+)/g)) {
        const path = new URL(url, new URL(file, location.origin)).pathname;
        if (path.startsWith('/_next/static/') && /latin-(ext-)?wght-normal/.test(path)) files.add(path);
      }
    }
    await cache.put(file, response);
  }
  await Promise.all([...files, ...EXTRA].map(async (file) => {
    if (await cache.match(file)) return;
    const response = await fetch(file);
    if (response.ok) await cache.put(file, response);
  }));
}

self.addEventListener('install', (event) => event.waitUntil(install().then(() => self.skipWaiting())));
self.addEventListener('activate', (event) => event.waitUntil((async () => {
  // Keep the previous build too: a page opened before the update may still ask for its files.
  const old = (await caches.keys()).filter((k) => k.startsWith('regulars-') && k !== CACHE).sort();
  await Promise.all(old.slice(0, -1).map((k) => caches.delete(k)));
  await self.clients.claim();
})()));

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    if (!PAGES.includes(url.pathname)) return;
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        // On a weak signal, use the stored page instead of waiting.
        const response = await fetch(request, { signal: AbortSignal.timeout(3000) });
        if (response.ok) return response;
      } catch {}
      return (await cache.match(url.pathname)) || fetch(request);
    })());
    return;
  }
  if (url.pathname.startsWith('/_next/static/') || EXTRA.includes(url.pathname)) {
    event.respondWith((async () => {
      const hit = await caches.match(request, { ignoreSearch: true });
      if (hit) return hit;
      const response = await fetch(request);
      if (response.ok) (await caches.open(CACHE)).put(request, response.clone());
      return response;
    })());
  }
});
`;

export const GET = () =>
  new Response(source(process.env.BUILD_ID!), { headers: { 'content-type': 'text/javascript', 'cache-control': 'no-cache' } });
