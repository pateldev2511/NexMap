import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

const port = process.env.E2E_PORT ?? '5174';

/**
 * The browser tests in the engines behind Firefox and Safari, and on two phones
 * (`npm run e2e:browsers`). Chromium on a desktop is `npm run e2e`.
 *
 *   npm run e2e:browsers -- --project=firefox     every test, in one of them
 *   E2E_CORE=1 npm run e2e:browsers               what CI runs: the parts where engines differ
 *
 * Tests that need a mouse wheel, a hover or panels side by side are tagged @desktop and left
 * out on the phones. What this can't show of Safari itself is in docs/DEVELOPING.md.
 */

/** Files, clipboard, pointers and touch, drawing, exports, keyboard, and what is kept between visits. */
const CORE = [
  'belongs', 'bottom-panel-phone', 'clipboard', 'connections', 'desktop-files', 'export-dialog', 'first-use', 'guided-example', 'handoff', 'import', 'import-merge', 'keyboard-router', 'link-create', 'logo',
  'network-editing', 'password', 'pdf-export', 'persistence', 'pictures', 'rack-bracket', 'rack-cable', 'rack-editing', 'rack-place',
  'rack-touch', 'rack-wheel', 'settings', 'share-and-print', 'smoke', 'sites', 'smooth', 'touch', 'tour', 'two-tabs', 'version-history',
].map((name) => `**/${name}.spec.ts`);
const onPhone = { grepInvert: /@desktop/ };

export default defineConfig({
  ...base,
  outputDir: 'test-results-browsers',
  // A folder of its own: CI uploads it by this name.
  reporter: process.env.CI ? [['github'], ['html', { open: 'never', outputFolder: 'playwright-report-browsers' }]] : 'list',
  // A bundled copy of the app: from the dev server each page is some 500 files, which takes
  // these engines up to half a minute on GitHub's machines. It is a development build, for the
  // hooks the tests read the design through. `npm run e2e:preview` tests the real build.
  webServer: {
    command: `vite build --mode development --outDir dist-e2e --logLevel warn && vite preview --outDir dist-e2e --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    env: { NODE_ENV: 'development' },
    reuseExistingServer: false,
    timeout: 120_000,
  },
  use: { ...base.use, baseURL: `http://localhost:${port}` },
  ...(process.env.CI ? { timeout: 60_000, expect: { timeout: 15_000 } } : {}),
  ...(process.env.E2E_CORE ? { testMatch: CORE } : {}),
  projects: [
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    { name: 'iphone', use: { ...devices['iPhone 15'] }, ...onPhone },
    { name: 'pixel', use: { ...devices['Pixel 7'] }, ...onPhone },
  ],
});
