import { expect, test } from '@playwright/test';

/** A rack built first must become a readable network diagram, not a pile in one spot. */
interface Store {
  devicesAll(): { name: string; x: number; y: number }[];
}
type Win = { __nexmap: { getState(): Store } };

test('gear from a rack template goes onto the network diagram on request, spread out', { tag: '@desktop' }, async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Rack Designer/i }).first().click();
  await page.getByText(/Enterprise core/).first().click();
  await page.getByRole('button', { name: 'Switch designer' }).click();

  const nodes = page.locator('g[data-id][role="button"]');
  const offer = page.getByRole('region', { name: 'Rack gear' });
  await expect(offer).toContainText('Your racks are ready to become a network diagram');
  await expect(nodes).toHaveCount(0);
  await offer.getByRole('button', { name: /^Add \d+ devices to the diagram/ }).click();
  await expect(offer).toHaveCount(0);

  await expect(nodes.filter({ hasText: 'core-01' })).toBeVisible();
  await expect(nodes.filter({ hasText: 'ups-a' })).toHaveCount(0);
  const spots = await page.evaluate(() =>
    (window as unknown as Win).__nexmap.getState().devicesAll().filter((d) => d.x > -9000).map((d) => `${d.x},${d.y}`),
  );
  expect(spots.length).toBeGreaterThan(8);
  expect(new Set(spots).size).toBe(spots.length);
});
