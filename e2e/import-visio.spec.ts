import { test, expect, type Page } from '@playwright/test';
import { officeDrawing } from '../src/io/import/__fixtures__/vsdx';

/** A .vsdx through the real dialog: choose pages, retype a stencil, import, undo. */

interface Store {
  devicesAll(): { id: string; name: string; type: string; x: number; y: number }[];
  linksAll(): { sourceId: string; targetId: string }[];
  objectsAll(): { kind: string }[];
}
type Win = { __nexmap: { getState(): Store } };

test.use({ viewport: { width: 1600, height: 900 } });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try {
      indexedDB.deleteDatabase('nexmap');
      localStorage.clear();
    } catch {
      /* ignore */
    }
  });
  await page.goto('/');
  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: /Blank project/ }).click();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
});

const state = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as Win).__nexmap.getState();
    const name = new Map(s.devicesAll().map((d) => [d.id, d.name]));
    return {
      devices: s.devicesAll().map((d) => `${d.name}:${d.type}`),
      links: s.linksAll().map((l) => `${name.get(l.sourceId)}->${name.get(l.targetId)}`),
      objects: s.objectsAll().map((o) => o.kind).sort(),
    };
  });

const pick = (page: Page, name: string, buffer: Buffer) =>
  page.getByRole('dialog', { name: 'Import' }).locator('input[type="file"]').setInputFiles({
    name,
    mimeType: 'application/vnd.ms-visio.drawing',
    buffer,
  });

test('imports chosen pages of a Visio drawing as one undo step', async ({ page }) => {
  await pick(page, 'office.vsdx', Buffer.from(officeDrawing()));
  const dialog = page.getByRole('dialog', { name: 'Import' });
  await expect(dialog.getByText(/will import 5 devices and 3 links/)).toBeVisible();
  await expect(dialog.getByRole('checkbox', { name: 'Frame', exact: true })).not.toBeChecked();

  await dialog.getByRole('checkbox', { name: 'Branch' }).uncheck();
  await dialog.getByLabel('Web server become').selectOption('nas');
  await expect(dialog.getByText(/will import 3 devices and 2 links/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dialog.getByText(/Imported/)).toBeVisible();
  expect(await state(page)).toEqual({
    devices: ['edge-rtr1:router', 'core-sw1:switch', 'www1:nas'],
    links: ['edge-rtr1->core-sw1', 'core-sw1->www1'],
    objects: ['shape', 'text'],
  });

  await dialog.getByRole('button', { name: 'Done' }).click();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => state(page)).toEqual({ devices: [], links: [], objects: [] });
});

test('a file that is not a drawing is refused, and another can be chosen in place', async ({ page }) => {
  await pick(page, 'broken.vsdx', Buffer.from('not a zip at all, really'));
  const dialog = page.getByRole('dialog', { name: 'Import' });
  await expect(dialog.getByText(/damaged or is not a ZIP archive.*Nothing was imported/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Import', exact: true })).toBeDisabled();
  await pick(page, 'office.vsdx', Buffer.from(officeDrawing()));
  await expect(dialog.getByText(/will import 5 devices/)).toBeVisible();
});
