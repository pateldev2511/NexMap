import { test, expect } from '@playwright/test';

/**
 * Dedicated faceplates on the real canvas: optical gear shows cages and couplers, the port you
 * see is the port you cable, and the library thumbnail draws the same art.
 */

interface Store {
  devicesAll(): { id: string; name: string; interfaces?: { id: string }[] }[];
  rackCablesAll(): { aEnd: { deviceId: string; ifaceId: string }; bEnd: { deviceId: string; ifaceId: string } }[];
}
type W = Window & { __nexmap: { getState(): Store } };

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try {
      indexedDB.deleteDatabase('nexmap');
      localStorage.clear();
    } catch {
      /* ignore */
    }
  });
  await page.setViewportSize({ width: 1400, height: 1000 });
  await page.goto('/');
  await page.getByRole('button', { name: /Rack designer/i }).first().click();
  await page.getByRole('button', { name: /Enterprise edge/ }).click();
  await page.getByRole('button', { name: /^Single rack$/ }).click();
  await expect(page.getByTestId('rack-canvas')).toBeVisible();
});

test('a fibre panel is couplers, a 10G core is cages, and clicking them cables those ports', async ({ page }) => {
  const canvas = page.getByTestId('rack-canvas');
  const couplers = canvas.locator('[data-fx="coupler"]');
  await expect(couplers).toHaveCount(24);
  expect(await canvas.locator('[data-fx="optic"]').count()).toBeGreaterThanOrEqual(24);

  // First coupler of fiber-01 to the first cage of core-01, aimed at the drawing itself.
  await page.keyboard.press('c');
  const centre = async (sel: string) => {
    const b = (await canvas.locator(sel).first().boundingBox())!;
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const core = await page.evaluate(
    () => (window as unknown as W).__nexmap.getState().devicesAll().find((d) => d.name === 'core-01')!.id,
  );
  for (const sel of ['[data-fx="coupler"]', `[data-port^="${core}:"]`]) {
    const at = await centre(sel);
    await page.mouse.click(at.x, at.y);
  }
  await expect
    .poll(() =>
      page.evaluate(() => {
        const s = (window as unknown as W).__nexmap.getState();
        const first = (name: string) => {
          const d = s.devicesAll().find((x) => x.name === name)!;
          return `${d.id}:${d.interfaces![0]!.id}`;
        };
        const want = [first('fiber-01'), first('core-01')].sort().join();
        return s.rackCablesAll().some((c) => [c.aEnd, c.bEnd].map((e) => `${e.deviceId}:${e.ifaceId}`).sort().join() === want);
      }),
    )
    .toBe(true);
});

test('library thumbnails show the unit, and 0U gear lies on its side', async ({ page }) => {
  const thumb = (label: RegExp) => page.getByRole('button', { name: label }).locator('svg').first();
  await expect(thumb(/Blade chassis/).locator('[data-fx="blade"]').first()).toBeAttached();
  await expect(thumb(/GPU server/).locator('[data-fx="intake"]')).toBeAttached();
  const outlets = thumb(/PDU \(0U rail\)/).locator('[data-fx="outlet"]');
  await expect(outlets).toHaveCount(8);
  const [a, b] = [await outlets.nth(0).boundingBox(), await outlets.nth(7).boundingBox()];
  expect(Math.abs(a!.x - b!.x)).toBeGreaterThan(Math.abs(a!.y - b!.y));
});
