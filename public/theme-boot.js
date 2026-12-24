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
