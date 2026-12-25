import { test, expect } from '@playwright/test';
import { startHost, type Host } from './host';

/** The theme must be right on the first paint of the real build, under its strict CSP. */

let host: Host;
test.beforeEach(async () => {
  host = await startHost();
});
test.afterEach(async () => {
  await host.dispose();
});

test('a dark page is dark before any app code runs', async ({ page }) => {
  const violations: string[] = [];
  page.on('console', (m) => {
    if (/Content Security Policy/i.test(m.text())) violations.push(m.text());
  });
  await page.addInitScript(() => localStorage.setItem('nexmap.theme', 'dark'));
  await page.route('**/assets/*.js', (r) => r.abort());
  await page.goto(host.url);
  await expect(page.locator('#root')).toBeEmpty();
  // Without its scripts the page tries to load itself again, so it may be on its way out just now.
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(13, 17, 23)');
  expect(violations.filter((v) => !v.includes('frame-ancestors'))).toEqual([]);
});
