import { test, expect, type Page } from '@playwright/test';

/** Mouse and touchpad behaviour that has to feel the same on every canvas. */
const shown = async (page: Page) =>
  Number((await page.locator('text=/^\\d+%$/').first().textContent())!.replace('%', ''));
/** The zoom, once the canvas has stopped fitting itself to the window. */
async function pct(page: Page) {
  let last = -1;
  await expect
    .poll(async () => {
      const now = await shown(page);
      const still = now === last;
      last = now;
      return still;
    }, { intervals: [150] })
    .toBe(true);
  return last;
}
async function pinch(page: Page, x: number, y: number, total: number) {
  await page.mouse.move(x, y);
  await page.keyboard.down('Control'); // how browsers report a trackpad pinch
  for (let i = 0; i < 14; i++) await page.mouse.wheel(0, total / 14);
  await page.keyboard.up('Control');
}
async function rack(page: Page, hasAutosave = false) {
  await page.goto('/');
  await page.getByRole('button', { name: /Rack designer/i }).first().click();
  if (hasAutosave) await page.getByRole('button', { name: 'Start fresh' }).click();
  await page.getByRole('button', { name: /Enterprise core \(42U\)/ }).click();
}

test('one pinch roughly doubles the size, on the network and rack canvases alike', { tag: '@desktop' }, async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: /Branch office/ }).click();
  await page.waitForTimeout(300);
  for (const open of [null, rack]) {
    if (open) {
      await page.evaluate(() => localStorage.clear());
      await open(page, true);
    }
    const before = await pct(page);
    await pinch(page, 640, 420, -70);
    await expect.poll(() => pct(page)).toBeGreaterThan(before * 1.8);
    expect(await pct(page)).toBeLessThan(before * 2.3);
  }
});

test('moving uses a graphics layer, and lets go of it to re-sharpen', { tag: '@desktop' }, async ({ page }) => {
  await rack(page);
  const svg = page.getByRole('img', { name: 'All racks' });
  const hint = () => svg.evaluate((el) => (el as unknown as HTMLElement).style.willChange);
  // The layer lives for a moment only; record it in the page rather than race it from here.
  await svg.evaluate((el) => {
    const w = window as unknown as { __layered?: boolean };
    new MutationObserver(() => {
      if ((el as unknown as HTMLElement).style.willChange === 'transform') w.__layered = true;
    }).observe(el, { attributes: true, attributeFilter: ['style'] });
  });
  await page.waitForTimeout(400);
  expect(await hint()).toBe('');
  await page.mouse.move(640, 420);
  await page.mouse.wheel(0, 40);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __layered?: boolean }).__layered)).toBe(true);
  await expect.poll(hint).toBe('');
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
  const fresh = page.getByRole('button', { name: 'Start fresh' }); // autosave recovery
  await fresh.click();
  await expect(page.getByRole('button', { name: /Branch office/ })).toBeVisible();
  await page.locator('input[type=file][accept*=nexmap]').last()
    .setInputFiles({ name: 'p.nexmap', mimeType: 'application/json', buffer: Buffer.from(doc) });
  await expect(page.getByRole('button', { name: /Branch office/ })).toHaveCount(0);
  await expect(page.locator('g[data-id][role="button"]').first()).toBeVisible();
});
