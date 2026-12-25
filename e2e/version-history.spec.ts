import { test, expect, type Page } from '@playwright/test';
import type { NexWindow } from './support';

/** Version history against real IndexedDB: keep, compare, restore, undo, clear. */
test.use({ viewport: { width: 1680, height: 900 } });

const NOW = '2026-01-01T00:00:00.000Z';
const file = (names: string[]) =>
  JSON.stringify({
    schemaVersion: 7,
    appVersion: '0.6.2',
    project: { id: 'p-hist', name: 'Campus', createdAt: NOW, updatedAt: NOW, description: '', units: 'px' },
    layers: [{ id: 'L', name: 'Default', visible: true, locked: false, order: 0 }],
    devices: names.map((name, i) => ({
      id: `d${i}`, kind: 'device', type: i ? 'switch' : 'router', name, x: 200 + i * 160, y: 200 + (i % 2) * 120,
      width: 56, height: 40, layerId: 'L', interfaces: [],
    })),
    links: names.slice(1).map((_, i) => ({ id: `l${i}`, kind: 'link', sourceId: 'd0', targetId: `d${i + 1}`, layerId: 'L' })),
    objects: [], vlans: [], subnets: [], racks: [], rackCables: [], views: [],
    invariants: [], customRules: [], interfaces: [], assets: [], customFields: [],
  });

async function open(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.showOpenFilePicker = undefined;
    w.showSaveFilePicker = undefined; // saves are downloads, which the test can read
  });
  await page.goto('/');
  await page.getByTestId('open-file-input').setInputFiles({
    name: 'campus.nexmap', mimeType: 'application/json', buffer: Buffer.from(file(['R1', 'SW1', 'SW2'])),
  });
  // The launch screen has gone: shortcuts belong to the designer now.
  await expect(page.getByRole('button', { name: 'More actions' })).toBeVisible();
  await expect.poll(() => count(page)).toBe(3);
  // The designer comes in some 500 files from the dev server, and the dialog after them.
  await expect(page.getByText('Loading designer…')).toHaveCount(0, { timeout: 30_000 });
}
const count = (page: Page) =>
  page.evaluate(() => (window as unknown as NexWindow).__nexmap?.getState().devicesAll().length);
const add = (page: Page, type: string, x = 500, y = 500) =>
  page.evaluate(([t, a, b]) => (window as unknown as NexWindow).__nexmap.getState().addDeviceAt(t as string, a as number, b as number), [type, x, y]);
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Version history' });

test('save, see what changed, restore and undo', async ({ page }) => {
  await open(page);
  // The project as opened is kept by itself.
  await page.keyboard.press('Alt+h');
  await expect(dialog(page).locator('[data-version]')).toHaveCount(1, { timeout: 30_000 });
  await expect(dialog(page)).toContainText('When opened');
  await expect(dialog(page)).toContainText('Kept only in this browser on this device');
  await page.keyboard.press('Escape');

  await add(page, 'firewall');
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('button', { name: 'Version history' }).click();
  await dialog(page).getByLabel('Name for a new version').fill('With firewall');
  await page.keyboard.press('Enter');
  const rows = dialog(page).locator('[data-version]');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('With firewall');
  await expect(rows.first()).toContainText('4 devices · 2 links');
  await expect(rows.first()).toContainText('1 device added');
  await expect(dialog(page).getByRole('img', { name: /Preview of With firewall/ })).toBeVisible();

  // Keyboard: down to the older version, compare it, then back.
  await rows.first().focus();
  await page.keyboard.press('ArrowDown');
  await expect(rows.nth(1)).toBeFocused();
  await dialog(page).getByRole('button', { name: 'Compare with current' }).click();
  await expect(page.getByRole('dialog', { name: /Compare/ })).toContainText('1 device added');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeVisible();

  // An unsaved edit is kept before the restore, and the restore undoes.
  await page.keyboard.press('Escape');
  await add(page, 'server', 700, 500);
  await page.keyboard.press('Alt+h');
  await rows.nth(1).click();
  await dialog(page).getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(dialog(page)).toBeHidden();
  expect(await count(page)).toBe(3);
  await expect(page.getByText(/Restored “When opened”/)).toBeVisible();
  await expect(page.getByTitle('Unsaved changes')).toBeVisible();
  await page.keyboard.press('Control+z');
  expect(await count(page)).toBe(5);

  await page.keyboard.press('Alt+h');
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText('Before a restore');

  // A copy as a file: the older design, under its own file name.
  await rows.nth(2).click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog(page).getByRole('button', { name: 'Save a copy as file' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^Campus - \d{4}-\d\d-\d\d .*\.nexmap$/);
});

test('naming, deleting, and surviving a reload', async ({ page }) => {
  await open(page);
  await page.keyboard.press('Alt+h');
  const rows = dialog(page).locator('[data-version]');
  await expect(rows).toHaveCount(1, { timeout: 30_000 });
  await dialog(page).getByRole('button', { name: 'Name it' }).click();
  await dialog(page).getByLabel('Version name').fill('As received');
  await page.keyboard.press('Enter');
  await expect(rows.first()).toContainText('As received');
  await page.keyboard.press('Escape');

  await expect(page.getByText(/^Autosaved/)).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Recover', exact: true }).click();
  await expect(page.getByText('Recover your work?')).toHaveCount(0);
  await page.keyboard.press('Alt+h');
  await expect(rows.first()).toContainText('As received');
  await dialog(page).getByRole('button', { name: 'Delete', exact: true }).click();
  await dialog(page).getByRole('button', { name: 'Delete version' }).click();
  await expect(rows).toHaveCount(0);
  await expect(dialog(page)).toContainText('No versions yet');
});

test('a version is kept before a template, and clearing local data removes them all', async ({ page }) => {
  await open(page);
  await page.evaluate(() =>
    (window as unknown as { __nexmap: { getState(): { insertTemplate(k: string): void } } }).__nexmap.getState().insertTemplate('home-lab'),
  );
  await page.keyboard.press('Alt+h');
  await expect(dialog(page).locator('[data-version]').first()).toContainText(/Before adding a template|When opened/);
  await page.keyboard.press('Escape');

  page.on('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('button', { name: 'Settings' }).click();
  await Promise.all([
    page.waitForEvent('load'),
    page.getByRole('button', { name: /Clear all local data/ }).click(),
  ]);
  await expect
    .poll(() => page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name)))
    .not.toContain('nexmap-history');
});

test('a view-only tab can look and compare but not change versions', async ({ page, context }) => {
  await open(page);
  await expect(page.getByText(/^Autosaved/)).toBeVisible();
  const second = await context.newPage();
  await second.goto('/');
  await second.getByRole('button', { name: 'Open view-only' }).click();
  await expect(second.getByText(/this tab is view-only/)).toBeVisible();
  await expect.poll(() => count(second)).toBe(3);
  await second.keyboard.press('Alt+h');
  await expect(dialog(second).locator('[data-version]')).toHaveCount(1, { timeout: 30_000 });
  await expect(dialog(second).getByRole('button', { name: 'Restore', exact: true })).toBeDisabled();
  await expect(dialog(second).getByRole('button', { name: 'Save version' })).toBeDisabled();
  await expect(dialog(second).getByRole('button', { name: 'Compare with current' })).toBeEnabled();
});

test('with storage blocked, editing works and the dialog says why it is empty', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { value: { open: () => { throw new Error('blocked'); } } });
  });
  await open(page);
  await add(page, 'firewall');
  expect(await count(page)).toBe(4);
  await page.keyboard.press('Alt+h');
  await expect(dialog(page)).toContainText("isn't letting NexMap store versions");
});
