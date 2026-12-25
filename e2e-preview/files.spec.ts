import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { startHost, type Host } from './host';

/**
 * Saving and opening where the browser has no file picker of its own (Firefox, Safari): a
 * download, and the ordinary file field. In the real build, with its Content-Security-Policy
 * and with nothing of the development server to lean on. Chromium has the picker, so there it
 * is taken away first.
 */
let host: Host;
test.beforeEach(async ({ page }) => {
  host = await startHost();
  await page.addInitScript(() => {
    for (const name of ['showOpenFilePicker', 'showSaveFilePicker']) Reflect.deleteProperty(window, name);
  });
});
test.afterEach(async () => {
  await host.dispose();
});

test('without a file picker a project is saved as a download and opened from the file field, offline too', async ({ page }) => {
  await page.goto(host.url);
  await expect(page.getByText('NexMap is ready to work offline.')).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 15_000 }).toBe(true);
  expect(await page.evaluate(() => 'showOpenFilePicker' in window)).toBe(false);
  await host.stop();
  await page.reload();

  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: /Branch office/ }).click();
  await expect(page.locator('g[data-id][role="button"]').first()).toBeVisible({ timeout: 15_000 });
  await page.getByRole('textbox', { name: 'Project name' }).fill('Harbour office');
  const [saved] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save', exact: true }).click()]);
  expect(saved.suggestedFilename()).toMatch(/\.nexmap$/);
  const file = (await saved.path())!;
  const doc = JSON.parse(await readFile(file, 'utf8')) as { project: { name: string }; devices: unknown[] };
  expect(doc.project.name).toBe('Harbour office');

  // Another project, then the saved one again.
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('dialog', { name: 'Start a new project' }).getByRole('button', { name: /Blank project/ }).click();
  await expect(page.getByRole('textbox', { name: 'Project name' })).not.toHaveValue('Harbour office');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Open', exact: true }).click()]);
  await chooser.setFiles({ name: 'harbour.nexmap', mimeType: 'application/json', buffer: await readFile(file) });
  await expect(page.getByRole('textbox', { name: 'Project name' })).toHaveValue('Harbour office');
  await expect(page.locator('g[data-id][role="button"]')).toHaveCount(doc.devices.length);
});
