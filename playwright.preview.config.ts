import { defineConfig, devices } from '@playwright/test';

/**
 * Production-build browser checks (`npm run e2e:preview`): behaviour that only
 * exists in a real build, such as the offline service worker, which the dev-server
 * suite in e2e/ can't exercise. Specs serve their own copy of `dist/` (see
 * e2e-preview/host.ts), so the builds are made once up front. The app is hosted at `/` by
 * default and at `/app/` on nexmap.xyz; everything must hold in both.
 *
 * E2E_BROWSER=firefox or webkit runs the same there.
 */
const engine = { firefox: 'Desktop Firefox', webkit: 'Desktop Safari' }[process.env.E2E_BROWSER ?? ''] ?? 'Desktop Chrome';

export default defineConfig({
  testDir: './e2e-preview',
  globalSetup: './e2e-preview/global-setup.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI
    ? [['github'], ['html', { open: 'never', outputFolder: 'playwright-report-preview' }]]
    : 'list',
  outputDir: 'test-results-preview',
  use: { trace: 'retain-on-failure' },
  projects: [
    { name: 'root', metadata: { base: '/' }, testIgnore: '**/move.spec.ts', use: { ...devices[engine] } },
    { name: 'app', metadata: { base: '/app/' }, use: { ...devices[engine] } },
  ],
});
