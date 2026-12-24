import { test, expect, type Page } from '@playwright/test';

/** Library gear into a rack from the views that used to ignore it: the row and 3D. */
test.use({ launchOptions: { args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] } });

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await page.getByRole('button', { name: /Rack designer/i }).first().click();
  await page.getByRole('button', { name: /Enterprise core \(42U\)/ }).click();
});

const devices = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __nexmap: { getState(): { devicesAll(): unknown[] } } }).__nexmap.getState().devicesAll().length,
  );
const chip = (page: Page) => page.getByRole('button', { name: /^.*24-port switch/ }).first();
/** An empty stretch of the first rack's front, in the row view. */
async function emptyBay(page: Page) {
  const b = (await page.locator('[data-rack-face$="-front"]').first().boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height * 0.7 };
}
async function dragChipTo(page: Page, at: { x: number; y: number }) {
  const c = (await chip(page).boundingBox())!;
  await page.mouse.move(c.x + 60, c.y + 20);
  await page.mouse.down();
  await page.mouse.move(at.x - 40, at.y, { steps: 4 });
  await page.mouse.move(at.x, at.y, { steps: 4 });
}

test('row view: drag from the library, see the slot, drop; one undo removes it', async ({ page }) => {
  const before = await devices(page);
  await dragChipTo(page, await emptyBay(page));
  await expect(page.getByTestId('place-preview')).toHaveAttribute('data-ok', 'true');
  await page.mouse.up();
  await expect.poll(() => devices(page)).toBe(before + 1);
  await expect(page.getByTestId('place-preview')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).first().click();
  expect(await devices(page)).toBe(before);
});

test('row view: click the gear, then a rack; Escape cancels', async ({ page }) => {
  const before = await devices(page);
  const at = await emptyBay(page);
  await chip(page).click();
  await page.mouse.move(at.x, at.y);
  await expect(page.getByTestId('place-preview')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('place-preview')).toHaveCount(0);
  await chip(page).click();
  await page.mouse.click(at.x, at.y);
  await expect.poll(() => devices(page)).toBe(before + 1);
  // Still in the row view: placing must not drill into the rack.
  await expect(page.getByRole('img', { name: 'All racks' })).toBeVisible();
});

test('3D: drag from the library onto the rack', async ({ page }) => {
  const before = await devices(page);
  await page.getByRole('button', { name: /^3D$/ }).click();
  await expect(page.getByTestId('rack-3d').locator('canvas')).toBeVisible();
  await page.getByRole('button', { name: 'front', exact: true }).click();
  await page.waitForTimeout(1500); // camera move
  const b = (await page.getByTestId('rack-3d').boundingBox())!;
  await dragChipTo(page, { x: b.x + b.width / 2, y: b.y + b.height * 0.66 });
  await expect(page.getByText(/→ U\d+/)).toBeVisible();
  await page.mouse.up();
  await expect.poll(() => devices(page)).toBe(before + 1);
});

test('network links are only coloured by risk while the Health tab is open', async ({ page }) => {
  page.on('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Switch designer' }).click();
  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: /Branch office/ }).click();
  const amber = () => page.locator('path[class*="_link_"][style*="217, 119, 6"]').count();
  await page.waitForTimeout(600); // health is debounced
  expect(await amber()).toBe(0);
  const health = page.getByRole('button', { name: /^Health/ });
  await health.click();
  await expect.poll(amber).toBeGreaterThan(5);
  await health.click();
  await expect.poll(amber).toBe(0);
});

type Dev = { id: string; name: string; ru?: number; type: string };
const all = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __nexmap: { getState(): { devicesAll(): Dev[] } } }).__nexmap.getState().devicesAll(),
  );
const ruOf = async (page: Page, name: string) => (await all(page)).find((d) => d.name === name)?.ru;

test('row view: gear can be dragged to another slot in its own rack', async ({ page }) => {
  const dev = (await all(page)).find((d) => d.type === 'storage')!;
  const from = (await page.locator(`g[data-dev-id="${dev.id}"]`).first().boundingBox())!;
  const at = await emptyBay(page);
  await page.mouse.move(from.x + 60, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(at.x, at.y, { steps: 8 });
  await expect(page.getByTestId('row-drop-preview')).toBeVisible();
  await page.mouse.up();
  await expect.poll(() => ruOf(page, dev.name)).toBeLessThan(dev.ru!);
});

test('3D: the selected device can be dragged to a new slot; the room does not turn', async ({ page }) => {
  await page.getByRole('button', { name: /^3D$/ }).click();
  await page.getByRole('button', { name: 'front', exact: true }).click();
  await page.waitForTimeout(1500);
  const sw = (await all(page)).filter((d) => d.type === 'switch').at(-1)!;
  // Aim just left of its first jack: chassis, not port.
  const jack = await page.evaluate((id) => {
    const w = window as unknown as {
      __nexmap: { getState(): { getDevice(i: string): { interfaces: { id: string }[] } } };
      __rack3d: { portClient(k: string): { x: number; y: number } };
    };
    return w.__rack3d.portClient(`${id}:${w.__nexmap.getState().getDevice(id).interfaces[0]!.id}`);
  }, sw.id);
  // A port on gear that isn't moving: if the camera orbits, this shifts on screen.
  const still = (await all(page)).find((d) => d.type === 'patch-panel')!;
  const landmark = () =>
    page.evaluate((id) => {
      const w = window as unknown as {
        __nexmap: { getState(): { getDevice(i: string): { interfaces: { id: string }[] } } };
        __rack3d: { portClient(k: string): { x: number; y: number } };
      };
      const p = w.__rack3d.portClient(`${id}:${w.__nexmap.getState().getDevice(id).interfaces[0]!.id}`);
      return [Math.round(p.x), Math.round(p.y)];
    }, still.id);
  const fixed = await landmark();
  const grab = { x: jack.x - 60, y: jack.y + 2 };
  await page.mouse.click(grab.x, grab.y); // select
  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  const b = (await page.getByTestId('rack-3d').boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height * 0.66, { steps: 8 });
  await expect(page.getByText(new RegExp(`${sw.name} → U\\d+`))).toBeVisible();
  await page.mouse.up();
  await expect.poll(() => ruOf(page, sw.name)).toBeLessThan(sw.ru!);
  expect(await landmark()).toEqual(fixed);
});

test.describe('on a tablet', () => {
  test('panels are drawers: pick gear, the drawer closes, tap the rack', async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1100 });
    const before = await devices(page);
    await expect(chip(page)).toBeHidden();
    const canvas = (await page.locator('[data-canvas-surface]').boundingBox())!;
    expect(canvas.width).toBeGreaterThan(700); // the rack gets the screen
    await page.getByRole('button', { name: 'Gear', exact: true }).click();
    await chip(page).click();
    await expect(chip(page)).toBeHidden();
    const at = await emptyBay(page);
    await page.mouse.click(at.x, at.y);
    await expect.poll(() => devices(page)).toBe(before + 1);
    await page.getByRole('button', { name: 'Details', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Selected device' })).toBeVisible();
  });
});
