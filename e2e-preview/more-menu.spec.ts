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

test('a real build lets "Read the guide" open the website in a new tab', async ({ page, context }) => {
  // Nothing leaves the test: the website is answered here.
  await context.route('https://nexmap.xyz/**', (route) => route.fulfill({ contentType: 'text/html', body: 'The guide' }));
  await page.goto(host.url);
  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: /Branch office/ }).click();
  for (const entry of ['Keyboard shortcuts', 'About & privacy']) {
    await page.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('menu').getByText(entry).click();
    const [guide] = await Promise.all([
      page.waitForEvent('popup'),
      page.getByRole('link', { name: 'Read the guide' }).click(),
    ]);
    await expect(guide.locator('body')).toHaveText('The guide');
    expect(guide.url()).toBe('https://nexmap.xyz/docs/web/');
    await guide.close();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
});
