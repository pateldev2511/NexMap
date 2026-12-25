/* NexMap service worker (Phase 7) — offline support.
 * NexMap never makes network requests for project data, so caching the app is
 * enough to run fully offline. Lifecycle:
 *  - Install precaches the page and every file of this build (PRECACHE is filled in
 *    by the build, see vite.config.ts), so the first visit alone makes both designers
 *    and every export work offline, lazy chunks included. If any file fails, install
 *    fails and the browser retries on a later visit; a half-filled cache is never
 *    promoted to "ready offline".
 *  - Activate drops caches of older workers and build files this build no longer
 *    ships, then tells open pages that offline use is ready.
 * Strategy per request:
 *  - Page navigations → network-first, so every deploy reaches returning visitors on
 *    their next load. The last good page is kept as the offline app shell.
 *  - Hashed build assets (/assets/*) → cache-first. Their names change with their
 *    content, so a cached copy is never stale.
 *  - Everything else (icons, manifest) → stale-while-revalidate.
 * The worker looks after one folder: the one it is served from (`/`, or `/app/` on
 * nexmap.xyz, where the rest of the site is not the app's). It never answers for, stores or
 * deletes anything outside it.
 * An HTML response is only ever cached for a navigation: the host answers a missing
 * asset with the SPA's index.html (status 200), and caching that as a script or
 * stylesheet would break the app on every later load. */
// Bump to drop every entry cached by an older worker. Not `nexmap-v…`: that belongs to the
// worker that ran at `/` before the app moved to `/app/`, and deploy/root-sw.js deletes it.
const CACHE = 'nexmap-app-v1';
const SHELL = new URL('./', self.location.href).pathname; // this folder, and the page in it
const PRECACHE = []; // build files, filled in at build time

const isHtml = (res) => (res.headers.get('content-type') || '').includes('text/html');

/** A response worth keeping: a success, and HTML only for a page. */
const cacheable = (req, res) => !!res && res.ok && (req.mode === 'navigate') === isHtml(res);

const offline = () => new Response('Offline', { status: 503, statusText: 'Offline' });

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const stored = async () => new Set((await cache.keys()).map((r) => new URL(r.url).pathname));
      const before = await stored(); // of the build that is in use, whose worker needs it
      const files = [SHELL, ...PRECACHE];
      const done = await Promise.allSettled(
        files.map(async (path) => {
          // `reload` skips the HTTP cache so a stale copy can't be pinned here.
          const res = await fetch(path, { cache: 'reload' });
          const page = path === SHELL;
          if (!res.ok || page !== isHtml(res)) throw new Error(`Precache failed: ${path}`);
          await cache.put(path, res);
        }),
      );
      // Believe what is in the cache, not what was put there: in WebKit, files left by an
      // install that failed go missing, and putting them again says it worked and does nothing.
      // Taking them out first helps, so a failed install leaves none behind.
      const now = await stored();
      const failed = done.find((d) => d.status === 'rejected');
      if (failed || !files.every((path) => now.has(path))) {
        await Promise.all(files.filter((path) => !before.has(path)).map((path) => cache.delete(path)));
        throw failed ? failed.reason : new Error('Precache failed: the browser did not keep it');
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Drop this app's old caches; others on the origin belong to other pages. Below `/`,
      // `nexmap-v…` may still be serving someone at `/`, so it is left to root-sw.js.
      const old = SHELL === '/' ? /^nexmap-(app-)?v\d+$/ : /^nexmap-app-v\d+$/;
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE && old.test(k)).map((k) => caches.delete(k)));
      // Drop build files the current build no longer ships, so the cache doesn't
      // grow with every deploy. Skipped when the list is empty (an unbuilt worker).
      if (PRECACHE.length) {
        const keep = new Set(PRECACHE);
        const cache = await caches.open(CACHE);
        for (const req of await cache.keys()) {
          const path = new URL(req.url).pathname;
          if (path.startsWith(`${SHELL}assets/`) && !keep.has(path)) await cache.delete(req);
        }
      }
      await self.clients.claim();
      for (const client of await self.clients.matchAll({ type: 'window' })) {
        client.postMessage({ type: 'nexmap:offline-ready' });
      }
    })(),
  );
});

async function page(req, cache) {
  try {
    const res = await fetch(req);
    if (cacheable(req, res)) {
      await cache.put(SHELL, res.clone());
      return res;
    }
    // A server error is no better than the last good shell.
    if (!res.ok) return (await cache.match(SHELL)) || res;
    return res;
  } catch {
    return (await cache.match(SHELL)) || offline();
  }
}

async function asset(req, cache) {
  const cached = await cache.match(req);
  if (cached) return cached;
  try {
    const res = await fetch(req);
    if (cacheable(req, res)) await cache.put(req, res.clone());
    return res;
  } catch {
    return offline();
  }
}

async function staleWhileRevalidate(event, req, cache) {
  const cached = await cache.match(req);
  const network = fetch(req)
    .then(async (res) => {
      if (cacheable(req, res)) await cache.put(req, res.clone());
      return res;
    })
    .catch(() => null);
  if (cached) {
    event.waitUntil(network);
    return cached;
  }
  return (await network) || offline();
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(SHELL)) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      if (req.mode === 'navigate') return page(req, cache);
      if (url.pathname.startsWith(`${SHELL}assets/`)) return asset(req, cache);
      return staleWhileRevalidate(event, req, cache);
    })(),
  );
});
