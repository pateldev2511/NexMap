import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

/** Leaving the building: a copy with nothing private in it, and a PDF whose names can be read. */
interface Store {
  addDeviceAt(type: string, x: number, y: number): string;
  updateDevice(id: string, before: object, after: object): void;
  connect(a: string, b: string): string | null;
  clearSelection(): void;
}
type Win = { __nexmap: { getState(): Store } };

async function design(page: Page, count: number) {
  await page.goto('/');
  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: /Blank project/ }).click();
  await page.evaluate((n) => {
    const s = (window as unknown as Win).__nexmap.getState();
    const ids = Array.from({ length: n }, (_, i) => {
      const id = s.addDeviceAt('switch', (i % 12) * 220, Math.floor(i / 12) * 220);
      s.updateDevice(id, {}, { name: `ACME-SW-${i}`, managementIp: `10.44.55.${i + 1}`, serial: `SECRET${i}`, x: (i % 12) * 220, y: Math.floor(i / 12) * 220 });
      return id;
    });
    s.connect(ids[0]!, ids[1]!);
    s.clearSelection();
  }, count);
}

test('a safe copy opens like any project and has no trace of the original', async ({ page }) => {
  await design(page, 3);
  await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: 'Share a safe copy…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Share a safe copy' });
  await expect(dialog.getByRole('row', { name: /ACME-SW-0.*Switch 1/ })).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Save the copy' }).click()]);
  const text = readFileSync(await file.path(), 'utf8');
  expect(text).not.toMatch(/ACME|10\.44\.55|SECRET/);
  expect(JSON.parse(text)).toMatchObject({ devices: [{ name: 'Switch 1' }, {}, {}], links: [{}] });
});

test('a big design is offered as readable sheets, with an index', async ({ page }) => {
  await design(page, 96);
  await page.keyboard.press('Control+e');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'PDF', exact: true }).click();
  await expect(dialog.getByLabel('Pages')).toHaveValue('sheets');
  await expect(dialog.getByLabel('Pages').locator('option').first()).toContainText(/names print at \d pt/);
  const [file] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Export', exact: true }).click()]);
  const pages = readFileSync(await file.path(), 'latin1').match(/\/Type \/Page\b/g)!.length;
  const offered = Number(/(\d+) sheets/.exec((await dialog.getByLabel('Pages').textContent())!)![1]);
  expect(pages).toBe(offered + 1);
});
