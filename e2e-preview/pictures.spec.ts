import { expect, test } from '@playwright/test';
import { startHost, type Host } from './host';

/** The worker that takes in pictures, in the real build: under its content policy, from its own folder, and offline. */
let host: Host;
test.beforeEach(async () => {
  host = await startHost();
});
test.afterEach(async () => {
  await host.dispose();
});

test('a logo is taken in by the worker, offline, with nothing refused by the content policy', async ({ page }) => {
  const said: string[] = [];
  page.on('console', (m) => /Content.Security.Policy|Refused to/i.test(m.text()) && !/frame-ancestors/.test(m.text()) && said.push(m.text()));
  const workers: string[] = [];
  page.on('worker', (w) => workers.push(w.url()));
  await page.goto(host.url);
  await expect(page.getByText('NexMap is ready to work offline.')).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 15_000 }).toBe(true);
  await host.stop();
  await page.reload();

  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: /Branch office/ }).click();
  await page.getByRole('button', { name: 'Add a logo…' }).click({ timeout: 15_000 });
  await page.getByTestId('logo-file-light').setInputFiles('e2e/fixtures/logo-on-light.svg');
  await expect(page.getByTestId('logo-light').getByTestId('project-logo')).toBeVisible({ timeout: 15_000 });
  expect(workers.some((w) => /picture\.worker/.test(w))).toBe(true);
  expect(said).toEqual([]);
});
