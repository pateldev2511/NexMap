import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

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
  'clipboard', 'connections', 'desktop-files', 'export-dialog', 'import', 'import-merge', 'keyboard-router', 'link-create',
  'network-editing', 'password', 'pdf-export', 'persistence', 'rack-bracket', 'rack-cable', 'rack-editing', 'rack-place',
  'rack-touch', 'rack-wheel', 'settings', 'share-and-print', 'smoke', 'smooth', 'touch', 'two-tabs', 'version-history',
].map((name) => `**/${name}.spec.ts`);
const onPhone = { grepInvert: /@desktop/ };

export default defineConfig({
  ...base,
  outputDir: 'test-results-browsers',
  // These engines take 7 to 17 seconds to open the dev server's page on GitHub's machines, and
  // some tests open it four times.
  ...(process.env.CI ? { timeout: 120_000, expect: { timeout: 15_000 } } : {}),
  reporter: process.env.CI ? [['github'], ['html', { open: 'never', outputFolder: 'playwright-report-browsers' }]] : 'list',
  ...(process.env.E2E_CORE ? { testMatch: CORE } : {}),
  projects: [
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    { name: 'iphone', use: { ...devices['iPhone 15'] }, ...onPhone },
    { name: 'pixel', use: { ...devices['Pixel 7'] }, ...onPhone },
  ],
});
