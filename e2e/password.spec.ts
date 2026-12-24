import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

/** Password-protected files, end to end: protect, open with a wrong and the right password, keep it on save. */
interface Store {
  addDeviceAt(type: string, x: number, y: number): string;
  updateDevice(id: string, before: object, after: object): void;
  devicesAll(): { name: string }[];
}
type Win = { __nexmap: { getState(): Store } };

/** No native file picker: files come and go as downloads, as in Firefox and Safari. */
test.beforeEach(({ page }) =>
  page.addInitScript(() => {
    for (const k of ['showSaveFilePicker', 'showOpenFilePicker']) delete (window as unknown as Record<string, unknown>)[k];
  }),
);

const names = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).__nexmap.getState().devicesAll().map((d) => d.name));

async function start(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: /Blank project/ }).click();
}

test('a protected project opens only with its password, and stays protected', async ({ page, browser }) => {
  await start(page);
  await page.evaluate(() => {
    const s = (window as unknown as Win).__nexmap.getState();
    s.updateDevice(s.addDeviceAt('firewall', 400, 200), {}, { name: 'VAULT-FW' });
  });
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: 'Protect with password…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Protect with a password' });
  await dialog.getByLabel('Password', { exact: true }).fill('correct horse');
  await dialog.getByLabel('Password again').fill('correct hors');
  await expect(dialog.getByRole('button', { name: 'Protect' })).toBeDisabled();
  await dialog.getByLabel('Password again').fill('correct horse');
  const [saved] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Protect' }).click()]);
  const file = readFileSync(await saved.path());
  expect(file.toString()).not.toContain('VAULT-FW');
  await expect(page.getByText('Protected', { exact: true })).toBeVisible();

  const other = await (await browser.newContext({ acceptDownloads: true })).newPage();
  await other.addInitScript(() => {
    for (const k of ['showSaveFilePicker', 'showOpenFilePicker']) delete (window as unknown as Record<string, unknown>)[k];
  });
  await other.goto('/');
  await other.getByTestId('open-file-input').setInputFiles({ name: 'secret.nexmap', mimeType: 'application/json', buffer: file });
  const ask = other.getByRole('dialog', { name: 'This file needs a password' });
  await ask.getByLabel('Password', { exact: true }).fill('wrong password');
  await other.keyboard.press('Enter');
  await expect(ask.getByRole('alert')).toContainText('doesn’t open this file');
  await ask.getByLabel('Password', { exact: true }).fill('correct horse');
  await other.keyboard.press('Enter');
  await expect(ask).toBeHidden();
  await expect.poll(() => names(other)).toEqual(['VAULT-FW']);

  // Saving again needs no password and writes no plain copy.
  const [again] = await Promise.all([other.waitForEvent('download'), other.keyboard.press('Control+s')]);
  const second = readFileSync(await again.path(), 'utf8');
  expect(second).toContain('nexmap-protected');
  expect(second).not.toContain('VAULT-FW');
});

test('a recovered draft of a protected project asks for a password before it is saved', async ({ page }) => {
  await start(page);
  await page.evaluate(() => (window as unknown as Win).__nexmap.getState().addDeviceAt('switch', 400, 200));
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: 'Protect with password…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Protect with a password' });
  await dialog.getByRole('button', { name: 'Suggest a strong one' }).click();
  await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Protect' }).click()]);
  await page.evaluate(() => (window as unknown as Win).__nexmap.getState().addDeviceAt('router', 600, 200));
  await expect(page.getByText(/^Autosaved/)).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: 'Recover', exact: true }).click();
  await expect(page.getByText('Protected', { exact: true })).toBeVisible();
  await page.keyboard.press('Control+s');
  await expect(page.getByRole('dialog', { name: 'Protect with a password' })).toContainText('Choose one before saving');
});
