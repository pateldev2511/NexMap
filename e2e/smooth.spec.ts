import { test, expect, type Page } from '@playwright/test';

/** Mouse and touchpad behaviour that has to feel the same on every canvas. */
test.use({ launchOptions: { args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] } });

const pct = async (page: Page) =>
  Number((await page.locator('text=/^\\d+%$/').first().textContent())!.replace('%', ''));
async function pinch(page: Page, x: number, y: number, total: number) {
  await page.mouse.move(x, y);
  await page.keyboard.down('Control'); // how browsers report a trackpad pinch
  for (let i = 0; i < 14; i++) await page.mouse.wheel(0, total / 14);
  await page.keyboard.up('Control');
}
async function rack(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /Rack designer/i }).first().click();
  await page.getByRole('button', { name: /Enterprise core \(42U\)/ }).click();
}

test('one pinch roughly doubles the size, on the network and rack canvases alike', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: /Branch office/ }).click();
  await page.waitForTimeout(300);
  for (const open of [null, rack]) {
    if (open) {
      await page.evaluate(() => localStorage.clear());
      await open(page);
    }
    const before = await pct(page);
    await pinch(page, 640, 420, -70);
    await expect.poll(() => pct(page)).toBeGreaterThan(before * 1.8);
    expect(await pct(page)).toBeLessThan(before * 2.3);
  }
});

test('moving uses a graphics layer, and lets go of it to re-sharpen', async ({ page }) => {
  await rack(page);
  const svg = page.getByRole('img', { name: 'All racks' });
  const hint = () => svg.evaluate((el) => (el as unknown as HTMLElement).style.willChange);
  await page.waitForTimeout(400);
  expect(await hint()).toBe('');
  await page.mouse.move(640, 420);
  await page.mouse.wheel(0, 40);
  await expect.poll(hint, { intervals: [10] }).toBe('transform');
  await expect.poll(hint).toBe('');
});

test('3D: a sideways two-finger swipe turns the room', async ({ page }) => {
  await rack(page);
  await page.getByRole('button', { name: /^3D$/ }).click();
  await page.getByRole('button', { name: 'front', exact: true }).click();
  await page.waitForTimeout(1500);
  const x = () =>
    page.evaluate(() => {
      const w = window as unknown as {
        __nexmap: { getState(): { devicesAll(): { id: string; interfaces?: { id: string }[] }[] } };
        __rack3d: { portClient(k: string): { x: number } };
      };
      const d = w.__nexmap.getState().devicesAll().find((k) => (k.interfaces?.length ?? 0) > 20)!;
      return w.__rack3d.portClient(`${d.id}:${d.interfaces![0]!.id}`).x;
    });
  const before = await x();
  const b = (await page.getByTestId('rack-3d').boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(40, 2);
  await expect.poll(async () => Math.abs((await x()) - before)).toBeGreaterThan(20);
});

test('opening a file from the welcome screen shows it, not the welcome screen', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: /Branch office/ }).click();
  const doc = await page.evaluate(() =>
    JSON.stringify((window as unknown as { __nexmap: { getState(): { getDocument(): unknown } } }).__nexmap.getState().getDocument()),
  );
  await page.evaluate(() => localStorage.clear());
  await page.context().clearCookies();
  await page.goto('/');
  await page.getByRole('button', { name: /Network Designer/ }).click();
  const discard = page.getByRole('button', { name: /Discard/ }); // autosave recovery, if it got there first
  if (await discard.isVisible().catch(() => false)) await discard.click();
  await expect(page.getByRole('button', { name: /Branch office/ })).toBeVisible();
  await page.locator('input[type=file][accept*=nexmap]').last()
    .setInputFiles({ name: 'p.nexmap', mimeType: 'application/json', buffer: Buffer.from(doc) });
  await expect(page.getByRole('button', { name: /Branch office/ })).toHaveCount(0);
  await expect(page.locator('g[data-id][role="button"]').first()).toBeVisible();
});
