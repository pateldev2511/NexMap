// Sets the theme before the first paint, so a dark page never flashes white.
// A plain file because the Content-Security-Policy allows no inline scripts, and
// blocking because the app itself loads later. It mirrors resolvedTheme() in
// src/lib/settings.ts (settings.test.ts checks they agree); main.tsx applies the rest.
(function () {
  var theme = null;
  try {
    theme = localStorage.getItem('nexmap.theme');
  } catch (e) {
    /* storage blocked: the default theme */
  }
  if (theme === 'system')
    theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.dataset.theme = theme === 'dark' ? 'dark' : 'light';
})();

// Heals a start that went wrong. During a deploy the page can name a file its server doesn't
// have yet, and /assets/ is cached for a year, wrong answer included, so a plain reload would
// fail again. Fetch the file past the cache, then start over: a few times at most, and never
// once the app is running, where a reload could cost someone their work.
(function () {
  // This file sits beside assets/, wherever the app is hosted.
  var here = document.currentScript;
  var assets = new URL('assets/', here ? here.src : location.origin).href;
  var busy = false;
  addEventListener(
    'error',
    function (e) {
      var el = e.target;
      var url = el && (el.tagName === 'SCRIPT' ? el.src : el.tagName === 'LINK' ? el.href : '');
      var root = document.getElementById('root');
      if (busy || !url || url.indexOf(assets) !== 0) return;
      if (root && root.childElementCount > 0) return;
      var tries;
      try {
        tries = Number(sessionStorage.getItem('nexmap.heal')) || 0;
        if (tries >= 4) return;
        sessionStorage.setItem('nexmap.heal', String(tries + 1));
      } catch (err) {
        return; // can't count, so don't risk reloading forever
      }
      busy = true;
      var again = function () {
        location.reload();
      };
      setTimeout(function () {
        fetch(url, { cache: 'reload' }).then(again, again);
      }, tries * 2000);
    },
    true,
  );
})();
