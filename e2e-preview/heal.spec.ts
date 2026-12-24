import { expect, test } from '@playwright/test';
import { startHost, type Host } from './host';

/**
 * A visitor who arrives mid-deploy can be handed the home page's HTML in place of the app's
 * script, and their browser may keep that answer for a year. The page has to get itself out.
 */
test.use({ serviceWorkers: 'block' });

let host: Host;
test.beforeEach(async () => {
  host = await startHost();
});
test.afterEach(async () => {
  await host.dispose();
});

test('a start with a wrong, cached script heals itself', async ({ page }) => {
  host.notYet(1);
  await page.goto(host.url);
  await expect(page.getByRole('button', { name: /Network Designer/ }).first()).toBeVisible({ timeout: 15_000 });
});

test('a host that never has the file is not asked forever', async ({ page }) => {
  test.setTimeout(60_000);
  const asked = host.notYet(1000);
  await page.goto(host.url);
  await page.waitForTimeout(16_000);
  const settled = asked();
  expect(settled).toBeGreaterThan(1);
  expect(settled).toBeLessThanOrEqual(12);
  await page.waitForTimeout(3000);
  expect(asked()).toBe(settled);
});
