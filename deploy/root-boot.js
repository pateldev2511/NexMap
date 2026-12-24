/* For the website at the root of nexmap.xyz, where the NexMap app used to be.
 *
 * Load it in the <head> of the home page, before anything else, as a plain blocking script:
 *   <script src="/root-boot.js"></script>
 * It does nothing for a new visitor. For someone who used the app at `/`:
 *  - An installed app (home screen, dock) still starts at `/`, so it is sent on to the app. The
 *    app's manifest has the same `id` as before, so browsers that refresh installed apps then
 *    learn the new address.
 *  - Someone the old service worker served gets the app's new worker, which stores the app for
 *    offline use. Otherwise a visit to the website would end their offline use until they next
 *    opened the app. See root-sw.js for how the old worker goes away.
 */
(function () {
  var app = '/app/';
  if (
    navigator.standalone === true ||
    matchMedia('(display-mode: standalone), (display-mode: window-controls-overlay)').matches
  ) {
    location.replace(app + location.search + location.hash);
    return;
  }
  var workers = navigator.serviceWorker;
  if (workers && workers.controller && /^\/sw\.js$/.test(new URL(workers.controller.scriptURL).pathname))
    workers.register(app + 'sw.js', { scope: app }).catch(function () {
      /* offline, or not deployed yet: opening the app does the same */
    });
})();
