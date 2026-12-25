import { test, expect } from '@playwright/test';
import { openTenSites } from './sites';

/** The tabs under the canvas are wider than a phone. */
const SCREEN = { width: 390, height: 780 };
test.use({ viewport: SCREEN });
const within = (at: { x: number; width: number } | null) => at !== null && at.x >= 0 && at.x + at.width <= SCREEN.width;

test('on a phone the tabs scroll by themselves and what they show stays in sight', async ({ page }) => {
  await openTenSites(page);
  const tabs = page.getByRole('button', { name: /^Inventory/ }).locator('..');
  expect(await tabs.evaluate((e) => [getComputedStyle(e).overflowX, e.scrollWidth > e.clientWidth])).toEqual(['auto', true]);
  await page.getByRole('button', { name: /^Validation/ }).click();
  // Nothing is pushed out sideways. Further down is fine: a finger gets there.
  for (const seen of [/more are cabled in their racks/, 'Put on the diagram']) {
    await expect.poll(async () => within(await page.getByRole('button', { name: seen }).first().boundingBox())).toBe(true);
  }
  // The panel is folded from wherever the tabs are.
  await expect.poll(async () => within(await page.getByRole('button', { name: 'Collapse panel' }).boundingBox())).toBe(true);
  await page.getByRole('button', { name: 'Put on the diagram', exact: true }).click();
  // By its place: WebKit does not say of a part of a drawing whether it is in view.
  const host = page.locator('g[data-id="d-hq-host-1"][role="button"]');
  await expect.poll(async () => {
    const at = await host.boundingBox();
    return within(at) && at!.y > 0 && at!.y + at!.height < SCREEN.height * 0.66;
  }).toBe(true);
});
