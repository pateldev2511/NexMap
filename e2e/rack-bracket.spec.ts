import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { touchInput } from './support';

/**
 * A vertical wall bracket: added from the window, filled, moved and cabled like any rack, with
 * its first unit at the wall; and turned into another kind of rack and back.
 */
type D = { id: string; name: string; ru?: number; rackId?: string; interfaces?: { id: string }[] };
type S = {
  devicesAll(): D[];
  racksAll(): { name: string; ruHeight: number; presetId?: string }[];
  rackCablesAll(): unknown[];
  updateDevice(id: string, before: object, after: object): void;
};
const read = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as { __nexmap: { getState(): S } }).__nexmap.getState();
    return {
      ru: Object.fromEntries(s.devicesAll().map((d) => [d.name, d.ru])) as Record<string, number>,
      ports: Object.fromEntries(s.devicesAll().map((d) => [d.name, (d.interfaces ?? []).map((i) => `${d.id}:${i.id}`)])) as Record<string, string[]>,
      racks: s.racksAll().map((r) => `${r.name} ${r.ruHeight} ${r.presetId}`),
      cables: s.rackCablesAll().length,
    };
  });
const ru = async (page: Page) => (await read(page)).ru;

async function example(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /^Rack Designer/ }).first().click();
  await page.getByRole('button', { name: /^Behind the door/ }).first().click();
  await expect(page.locator('[data-rack-face$="-front"] [data-bracket-wall]')).toBeAttached();
}
async function single(page: Page) {
  await page.getByRole('button', { name: /^Single rack$/ }).click();
  await expect(page.getByTestId('rack-canvas')).toBeVisible();
}
const unit = (page: Page, name: string) => page.getByTestId('rack-canvas').getByRole('button', { name: new RegExp(`^${name}, U`) });
async function middle(page: Page, name: string) {
  const b = (await unit(page, name).boundingBox())!;
  return { x: b.x + 20, y: b.y + b.height / 2, h: b.height };
}

test('is added from the window, and takes gear from the library', { tag: '@desktop' }, async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await example(page);
  await page.getByRole('button', { name: '+ Rack', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a rack' });
  await dialog.getByRole('radio', { name: 'On a wall' }).click();
  await dialog.getByRole('button', { name: /^3U .*vertical bracket/ }).click();
  await dialog.getByLabel('Name').fill('Corridor');
  await dialog.getByRole('button', { name: 'Add rack', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Corridor, 3U, vertical bracket on the wall/ })).toBeVisible();
  expect((await read(page)).racks).toEqual(['Hallway 4 bracket-4u', 'Corridor 3 bracket-3u']);
  // Dropped on the row nearest the wall, which is the first unit.
  const face = (await page.locator('[data-rack-face$="-front"] [data-bracket-wall]').nth(1).boundingBox())!;
  const chip = (await page.getByRole('button', { name: /^.*24-port switch/ }).first().boundingBox())!;
  await page.mouse.move(chip.x + 60, chip.y + 20);
  await page.mouse.down();
  await page.mouse.move(face.x + 80, face.y + 40, { steps: 5 });
  // The hatched wall is as wide as the rack: 650 of the drawing's points, and U1 begins 18 below its top.
  await page.mouse.move(face.x + face.width / 2, face.y + (18 + 15) * (face.width / 650), { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => Object.values(await ru(page))).toEqual([1, 2, 3, 4, 1]);
});

test('gear is moved by hand and by keyboard, towards the wall and away', { tag: '@desktop' }, async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await example(page);
  expect(await ru(page)).toEqual({ 'nas-01': 1, 'edge-rtr': 2, 'home-sw': 3, 'panel-01': 4 });
  await single(page);
  // U1 is at the top, by the wall.
  expect((await middle(page, 'nas-01')).y).toBeLessThan((await middle(page, 'panel-01')).y);

  await unit(page, 'nas-01').click({ position: { x: 20, y: 6 } });
  await page.keyboard.press('Delete');
  await expect(unit(page, 'nas-01')).toHaveCount(0);
  await unit(page, 'edge-rtr').click({ position: { x: 20, y: 6 } });
  await page.keyboard.press('ArrowUp');
  await expect.poll(async () => (await ru(page))['edge-rtr']).toBe(1);
  await page.keyboard.press('ArrowDown');
  await expect.poll(async () => (await ru(page))['edge-rtr']).toBe(2);

  const from = await middle(page, 'home-sw');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, from.y - from.h, { steps: 4 });
  await page.mouse.move(from.x, from.y - 2 * from.h, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await ru(page))['home-sw']).toBe(1);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await ru(page))['home-sw']).toBe(3);
});

test('its ports are cabled where they are drawn', { tag: '@desktop' }, async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await example(page);
  await single(page);
  const { ports, cables } = await read(page);
  const at = async (key: string) => {
    const b = (await page.locator(`[data-port="${key}"]`).boundingBox())!;
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const [a, b] = [await at(ports['panel-01']![19]!), await at(ports['home-sw']![17]!)];
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await read(page)).cables).toBe(cables + 1);
});

test('goes to another kind of rack and back, and says what does not fit', { tag: '@desktop' }, async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await example(page);
  await single(page);
  const kind = page.getByLabel('How it is built');
  await expect(kind).toHaveValue('bracket');
  await page.getByLabel('Units (U)').fill('9');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: /A vertical bracket has 6U at most\. For more/ })).toBeVisible();
  await kind.selectOption('closed');
  await page.getByLabel('Height (U)').fill('12');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await read(page)).racks[0]).toBe('Hallway 12 wall-6u');
  const before = await ru(page);
  await kind.selectOption('bracket');
  await expect.poll(async () => (await read(page)).racks[0]).toBe('Hallway 6 bracket-6u');
  expect(await ru(page)).toEqual(before);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(async () => (await read(page)).racks[0]).toBe('Hallway 12 wall-6u');
});

test('its ports can point down, left or right, in one step to undo', { tag: '@desktop' }, async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await example(page);
  await single(page);
  const faces = page.getByLabel('Ports face');
  await expect(faces).toHaveValue('up');
  const hung = () => page.getByTestId('rack-canvas').locator('[data-hangs]').first().boundingBox();
  const up = (await hung())!;
  await faces.selectOption('Left');
  await expect(page.getByTestId('rack-canvas').locator('[data-ports-face="left"]')).toBeAttached();
  const left = (await hung())!;
  expect(up.width / up.height).toBeGreaterThan(1);
  expect(left.width / left.height).toBeLessThan(1);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(faces).toHaveValue('up');
});

test('is exported as a picture', { tag: '@desktop' }, async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await example(page);
  await page.getByRole('button', { name: 'Export handoff' }).click();
  const drawer = page.getByRole('dialog', { name: 'Export handoff' });
  const [png] = await Promise.all([page.waitForEvent('download'), drawer.getByRole('button', { name: 'PNG', exact: true }).first().click()]);
  const file = await readFile((await png.path())!);
  // Higher than the four units alone: the gear hangs down under them.
  expect(file.readUInt32BE(20) / file.readUInt32BE(16)).toBeGreaterThan(0.6);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 780 }, hasTouch: true });
  test('gear in it is dragged with a finger', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 780 });
    await example(page);
    await single(page);
    await page.evaluate(() => {
      const s = (window as unknown as { __nexmap: { getState(): S & { select(ids: string[]): void; deleteSelection(): void } } }).__nexmap.getState();
      s.select([s.devicesAll().find((d) => d.name === 'nas-01')!.id]);
      s.deleteSelection();
    });
    const p = await middle(page, 'edge-rtr');
    const touch = await touchInput(page);
    const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', y?: number) =>
      touch.send('Input.dispatchTouchEvent', { type, touchPoints: y === undefined ? [] : [{ x: p.x, y }] });
    await send('touchStart', p.y);
    for (const k of [0.4, 0.8, 1]) await send('touchMove', p.y - k * p.h);
    await send('touchEnd');
    await expect.poll(async () => (await ru(page))['edge-rtr']).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
