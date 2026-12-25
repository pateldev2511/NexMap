/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cspString } from './src/lib/csp.ts';

// Inject the strict CSP <meta> into the PRODUCTION index.html only. The dev server is
// left uncapped so Vite's HMR websocket and React-refresh preamble keep working. This
// is the declarative half of NexMap's local-first guarantee (see src/lib/csp.ts); the
// runtime tripwire in src/lib/netguard.ts is the behavioural half.
function cspPlugin(): Plugin {
  return {
    name: 'nexmap-csp',
    apply: 'build',
    transformIndexHtml() {
      return [
        {
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: cspString() },
          injectTo: 'head-prepend',
        },
      ];
    },
  };
}

// Fill the service worker's precache list with every file this build emits, so one
// online visit makes the whole app (lazy chunks included) available offline. Writing
// the list into sw.js also changes its bytes on every deploy, which is what makes the
// browser install the new worker. Fails the build if public/sw.js loses its marker.
export const PRECACHE_MARKER = 'const PRECACHE = [];';
export function swPrecachePlugin(): Plugin {
  let outDir = 'dist';
  let base = '/';
  let files: string[] = [];
  return {
    name: 'nexmap-sw-precache',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir;
      base = config.base;
    },
    generateBundle(_, bundle) {
      files = Object.keys(bundle).filter((f) => f !== 'index.html' && !f.endsWith('.map'));
    },
    closeBundle() {
      const publicFiles = readdirSync('public').filter((f) => f !== 'sw.js' && !f.startsWith('_'));
      const list = [...files, ...publicFiles].map((f) => `${base}${f}`).sort();
      const swPath = `${outDir}/sw.js`;
      const sw = readFileSync(swPath, 'utf8');
      if (!sw.includes(PRECACHE_MARKER)) throw new Error(`${swPath}: precache marker missing`);
      writeFileSync(
        swPath,
        sw.replace(PRECACHE_MARKER, `const PRECACHE = ${JSON.stringify(list)};`),
      );
      // Hosts read `_headers` only at the root of a site. Below it the file would be served
      // as a page and do nothing; that site's own file needs deploy/app-headers instead.
      if (base !== '/') rmSync(`${outDir}/_headers`, { force: true });
    },
  };
}

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

/**
 * The folder the app is served from. `/` unless NEXMAP_BASE says otherwise; nexmap.xyz uses
 * `/app/` (`npm run build:app`). Always starts and ends with a slash.
 */
export function basePath(value: string | undefined): string {
  const path = `/${value ?? ''}/`.replace(/\/{2,}/g, '/');
  if (!/^\/([\w.~-]+\/)*$/.test(path)) throw new Error(`NEXMAP_BASE must be a path such as /app/, not "${value}"`);
  return path;
}

// https://vite.dev/config/
export default defineConfig({
  base: basePath(process.env.NEXMAP_BASE),
  plugins: [react(), cspPlugin(), swPrecachePlugin()],
  // One version source: new documents and the launch screen read package.json.
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  // Lazily imported, so the dev server would otherwise discover it mid-session and
  // force a full page reload.
  optimizeDeps: {
    include: [
      'three',
      'three/examples/jsm/controls/OrbitControls.js',
      'three/examples/jsm/environments/RoomEnvironment.js',
    ],
  },
  test: {
    globals: true,
    environment: 'jsdom',
    // Build machines can be several times slower. Tests of speed measure it themselves.
    testTimeout: 20_000,
    setupFiles: './src/test/setup.ts',
    // Unit tests live under src/. The e2e/ Playwright specs run separately
    // (`npm run e2e`) and must not be picked up by Vitest.
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
  },
});
