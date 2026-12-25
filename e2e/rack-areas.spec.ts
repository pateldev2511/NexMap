import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

/**
 * Racks on a wall and racks in areas: a ready-made site from the launch screen, racks dragged
 * between areas by their name, a new area made on the way, one area at a time, its own exports.
 */
type S = {
  racksAll(): { id: string; name: string; locationId?: string }[];
  locationsAll(): { id: string; name: string }[];
};
const store = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as { __nexmap: { getState(): S } }).__nexmap.getState();
    const name = new Map(s.locationsAll().map((l) => [l.id, l.name]));
    return Object.fromEntries(s.racksAll().map((r) => [r.name, name.get(r.locationId ?? '') ?? null]));
  });
const area = (page: Page, name: string) => page.getByRole('region', { name: `Area: ${name}` });
const sign = (page: Page, rack: string) => page.locator('[data-rack-sign]').filter({ hasText: rack });

async function drag(page: Page, rack: string, to: { x: number; y: number }) {
  const b = (await sign(page, rack).boundingBox())!;
  await page.mouse.move(b.x + 12, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + 60, b.y + 40, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 8 });
}
async function middleOf(page: Page, name: string) {
  const b = (await area(page, name).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height + 200 };
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await page.goto('/');
  await page.getByRole('button', { name: /^Small company, two rooms/ }).first().click();
  await expect(area(page, 'Reception')).toBeVisible();
});

test('a site from the launch screen: two areas, the wall rack hanging over the same floor', async ({ page }) => {
  await expect(area(page, 'Server room')).toContainText('1 rack');
  await expect(area(page, 'Reception')).toContainText('on the wall');
  const [floor, wall] = await page.locator('[data-rack-face$="-front"]').evaluateAll((els) =>
    els.map((e) => e.getBoundingClientRect()).map((r) => ({ top: r.top, bottom: r.bottom })),
  );
  expect(wall!.top).toBeLessThan(floor!.top);
  expect(wall!.bottom).toBeLessThan(floor!.bottom - 100);
});

test('a rack is dragged into another area; Escape puts it back; a click still opens it', async ({ page }) => {
  await drag(page, 'Reception', await middleOf(page, 'Server room'));
  await expect(page.getByTestId('rack-slot')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400); // a person takes a moment to let go
  await page.mouse.up();
  await page.waitForTimeout(100);
  await expect(page.getByRole('img', { name: 'All racks' })).toBeVisible(); // nor is letting go
  expect(await store(page)).toEqual({ 'Main rack': 'Server room', Reception: 'Reception' });

  await drag(page, 'Reception', await middleOf(page, 'Server room'));
  await page.mouse.up();
  await expect.poll(() => store(page)).toEqual({ 'Main rack': 'Server room', Reception: 'Server room' });
  await expect(page.getByRole('img', { name: 'All racks' })).toBeVisible(); // the drop is not a click
  await expect(area(page, 'Reception')).toContainText('No racks yet'); // still there to drag back into
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => store(page)).toEqual({ 'Main rack': 'Server room', Reception: 'Reception' });

  await sign(page, 'Main rack').click();
  await expect(page.getByTestId('rack-canvas')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Cables to other areas' })).toContainText('2 to Reception');
});

test('dropped where a new area starts, a rack asks only for its name', async ({ page }) => {
  const canvas = (await page.locator('[data-canvas-surface]').boundingBox())!;
  await drag(page, 'Reception', { x: canvas.x + canvas.width - 60, y: canvas.y + canvas.height / 2 });
  await expect(page.getByText('to a new area')).toBeVisible();
  await page.mouse.up();
  const dialog = page.getByRole('dialog', { name: 'New area' });
  await dialog.getByLabel('Name').fill('Warehouse');
  await page.keyboard.press('Enter');
  await expect(area(page, 'Warehouse')).toBeVisible();
  expect((await store(page)).Reception).toBe('Warehouse');
});

test('one area alone, and its cable list and labels', async ({ page }) => {
  await page.getByRole('button', { name: 'Look at Reception alone' }).first().click();
  await expect(area(page, 'Server room')).toHaveCount(0);
  await page.getByRole('button', { name: 'Export handoff' }).first().click();
  const drawer = page.getByRole('dialog', { name: 'Export handoff' });
  await expect(drawer.getByTestId('export-scope-summary')).toHaveText('Reception · 4 devices · 10 cables (2 cross-rack)');
  const [csv] = await Promise.all([page.waitForEvent('download'), drawer.getByRole('button', { name: 'CSV', exact: true }).click()]);
  expect(csv.suggestedFilename()).toBe('Reception-cables.csv');
  const text = await readFile((await csv.path())!, 'utf8');
  expect(text).toContain('"Reception","Reception"');
  expect(text).toContain('to Main rack, Server room');
  expect(text).not.toContain('files-01');
  await drawer.getByRole('button', { name: 'Print labels…' }).click();
  await expect(page.getByLabel('Print', { exact: true })).toHaveValue(/^area:/);
});

test('a new cable between areas asks how long it is, and is not guessed', async ({ page }) => {
  const id = await page.evaluate(() => {
    type D = { id: string; name: string; interfaces?: { id: string }[] };
    const s = (window as unknown as { __nexmap: { getState(): { devicesAll(): D[]; autoLengthRackCables(): number } } }).__nexmap.getState();
    return ['core-sw', 'reception-sw'].map((n) => {
      const d = s.devicesAll().find((x) => x.name === n)!;
      return d.id;
    });
  });
  await page.getByRole('button', { name: 'Cable', exact: true }).click();
  for (const d of id) {
    const b = (await page.locator(`[data-rack-face$="-front"] g[data-dev-id="${d}"]`).boundingBox())!;
    await page.mouse.click(b.x + 14, b.y + b.height / 2);
  }
  await expect(page.getByText(/length not known/).first()).toBeVisible();
  await page.getByLabel('Length of the new cable in feet').fill('96');
  await page.keyboard.press('Enter');
  await expect.poll(() =>
    page.evaluate(() => (window as unknown as { __nexmap: { getState(): { rackCablesAll(): { lengthFt?: number }[] } } }).__nexmap.getState().rackCablesAll().at(-1)!.lengthFt),
  ).toBe(96);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 780 }, hasTouch: true });
  test('names fit, nothing runs off the page, and a rack is added on a wall', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 780 });
    for (const name of ['Server room', 'Reception']) await expect(area(page, name).getByRole('heading')).toBeVisible();
    await page.getByRole('button', { name: '+ Rack', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Add a rack' });
    const box = (await dialog.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    await dialog.getByRole('radio', { name: 'On a wall' }).click();
    await dialog.getByRole('button', { name: 'Add rack', exact: true }).click();
    await expect(page.locator('[data-rack-sign]')).toHaveCount(3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
