import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { UpdateToast } from './ui/UpdateToast';
import { ErrorBoundary } from './ui/shell/ErrorBoundary';
import { installNetGuard } from './lib/netguard';
import { isNewerBuild } from './lib/newerBuild';
import { installInputDebugLogger } from './input/debugLog';
import { installSettings } from './lib/settings';
import './styles/global.css';

// Enforce the local-first promise in production: trap any accidental network egress
// before the app mounts. Dev is left alone so Vite's HMR websocket keeps working.
if (import.meta.env.PROD) {
  installNetGuard(window as unknown as Parameters<typeof installNetGuard>[0]);
}

// Dev-only input recorder (?debug=input) — captures real-device wheel/pointer
// traces for src/input/__fixtures__/ (fixture-provenance rule). Never in prod.
if (import.meta.env.DEV) {
  installInputDebugLogger();
}

// Theme, accent, text size and the rest, before anything is drawn.
installSettings();

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('Root element #root not found');

createRoot(rootEl).render(
  <StrictMode>
    <ErrorBoundary label="NexMap" viewport>
      <App />
    </ErrorBoundary>
    {/* Beside App, not inside it: worker status can arrive on any screen. */}
    <UpdateToast />
  </StrictMode>,
);

// Offline support (Phase 7). Register only in production builds — the dev server
// must not be intercepted by a cached app shell.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const base = import.meta.env.BASE_URL;
  const ours = new URL(`${base}sw.js`, location.origin).href;
  // A page loaded without this app's own worker is a first visit (or storage was cleared):
  // once the worker has precached the build, say that offline use is ready. The worker that
  // served the app at `/` before it moved to `/app/` doesn't count.
  const firstVisit = navigator.serviceWorker.controller?.scriptURL !== ours;
  navigator.serviceWorker.addEventListener('message', (e: MessageEvent<{ type?: string }>) => {
    if (firstVisit && e.data?.type === 'nexmap:offline-ready') {
      window.dispatchEvent(new CustomEvent('nexmap:offline-ready'));
    }
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(ours, { scope: base })
      .then((reg) => {
        // When an updated worker installs while a previous one already controls the page,
        // surface a "new version available" prompt (see UpdateToast), unless the page is
        // that version already and only the worker was behind.
        reg.addEventListener('updatefound', () => {
          const next = reg.installing;
          if (!next) return;
          next.addEventListener('statechange', () => {
            if (next.state !== 'installed' || !reg.active) return;
            const script = document.querySelector<HTMLScriptElement>('script[type="module"][src]');
            void isNewerBuild(base, script?.src ?? import.meta.url).then((newer) => {
              if (newer) window.dispatchEvent(new CustomEvent('nexmap:update-available'));
            });
          });
        });
      })
      .catch(() => {
        /* offline support unavailable — app still works online */
      });
    // Someone who only ever opens /app/ would keep the old worker at `/`, which nothing else
    // would ask to update: ask, so it is replaced by the one that retires it (deploy/root-sw.js).
    if (base !== '/')
      navigator.serviceWorker
        .getRegistration('/')
        .then((old) => old?.update())
        .catch(() => {
          /* offline, or the site has none */
        });
  });
}
