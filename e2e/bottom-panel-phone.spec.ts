import { test, expect } from '@playwright/test';
import { openTenSites } from './sites';

/** The tabs under the canvas are wider than a phone. */
test.use({ viewport: { width: 390, height: 780 } });

test('on a phone the tabs scroll by themselves and what they show stays in sight', async ({ page }) => {
  await openTenSites(page);
  const tabs = page.getByRole('button', { name: /^Inventory/ }).locator('..');
  expect(await tabs.evaluate((e) => [getComputedStyle(e).overflowX, e.scrollWidth > e.clientWidth])).toEqual(['auto', true]);
  await page.getByRole('button', { name: /^Validation/ }).click();
  for (const seen of [/more are cabled in their racks/, 'Put on the diagram']) {
    await expect(page.getByRole('button', { name: seen }).first()).toBeInViewport({ ratio: 0.99 });
  }
  // The panel is folded from wherever the tabs are.
  await expect(page.getByRole('button', { name: 'Collapse panel' })).toBeInViewport({ ratio: 0.99 });
  await page.getByRole('button', { name: 'Put on the diagram', exact: true }).click();
  await expect(page.locator('g[data-id="d-hq-host-1"][role="button"]')).toBeInViewport();
});
