import { test, expect } from '@playwright/test';
import { startHost, type Host } from './host';

let host: Host;
test.beforeEach(async () => {
  host = await startHost();
});
test.afterEach(async () => {
  await host.dispose();
});

test('the More menu of a real build has no developer tools in it', async ({ page }) => {
  await page.goto(host.url);
  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: /Branch office/ }).click();
  await page.getByRole('button', { name: 'More actions' }).click();
  await expect(page.getByRole('menu').getByText('Presentation')).toBeVisible();
  await expect(page.getByText('Performance harness')).toHaveCount(0);
});
