/* Retires the service worker NexMap used to run at the root of nexmap.xyz.
 *
 * Until December 2026 the app itself was served at `/`, with a worker at `/sw.js` that looked
 * after the whole site and answered every page with the app when offline. The app now lives at
 * `/app/` with a worker of its own, and `/` is the website. Browsers of returning visitors still
 * hold the old worker, and the only way to reach it is to publish something else at the address
 * it came from.
 *
 * The website serves this file, unchanged, as `/sw.js`:
 *  - Never delete it, and never answer `/sw.js` with a 404: a browser that can't fetch the new
 *    worker keeps the old one. Someone may come back after years.
 *  - Send it with `Cache-Control: no-cache`, as `text/javascript`.
 *  - Don't register it from any page. Browsers with the old worker fetch it by themselves.
 *
 * What it does, once per browser: takes over from the old worker, deletes the caches that worker
 * made (`nexmap-v1`, `nexmap-v2`) and unregisters itself. It handles no requests, so from then on
 * pages come straight from the network. It touches nothing else: projects are in IndexedDB and
 * settings in localStorage, which the app at `/app/` shares because the origin is the same, and
 * the app's own offline copy is in `nexmap-app-v…`.
 */
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // First, so that a failure below can't leave a worker behind.
      await self.registration.unregister();
      const old = (await caches.keys()).filter((name) => /^nexmap-v\d+$/.test(name));
      await Promise.all(old.map((name) => caches.delete(name)));
    })(),
  );
});
