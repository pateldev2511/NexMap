import { test, expect, type Page } from '@playwright/test';

/**
 * Rack editing that only a real layout can show: gear out of a rack comes back by drag, the
 * suggestion cards keep their width, and Find brings a far device into view.
 */
interface Store {
  racksAll(): { id: string }[];
  devicesAll(): { id: string; name: string; type: string; rackId?: string; ru?: number; interfaces?: { id: string }[] }[];
  connectRackCable(a: { deviceId: string; ifaceId: string }, b: { deviceId: string; ifaceId: string }, color: string): string | null;
}
type W = Window & { __nexmap: { getState(): Store } };
const device = (page: Page, name: string) =>
  page.evaluate((n) => (window as unknown as W).__nexmap.getState().devicesAll().find((d) => d.name === n), name);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: /Rack designer/i }).first().click();
  await page.getByRole('button', { name: /Enterprise core \(42U\)/ }).click();
});

test('unmounted gear waits in the library and is dragged back in', async ({ page }) => {
  const box = page.getByLabel(/^Search devices/);
  await box.fill('san-01');
  await box.press('Enter');
  await expect(page.getByText('1 of 1', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Unmount' }).first().click();
  await expect(page.getByText('Unplaced gear · 1')).toBeVisible();
  const chip = (await page.getByRole('button', { name: /^san-01/ }).boundingBox())!;
  const face = (await page.locator('[data-rack-face$="-front"]').first().boundingBox())!;
  await page.mouse.move(chip.x + 60, chip.y + 20);
  await page.mouse.down();
  await page.mouse.move(face.x + 100, face.y + face.height * 0.7, { steps: 5 });
  await page.mouse.move(face.x + 110, face.y + face.height * 0.72, { steps: 3 });
  await page.mouse.up();
  await expect(page.getByText(/^Unplaced gear/)).toHaveCount(0);
  expect((await device(page, 'san-01'))!.ru).toBeGreaterThan(4);
});

test('a heading’s action never squeezes the suggestion cards', async ({ page }) => {
  await page.evaluate(() => {
    const s = (window as unknown as W).__nexmap.getState();
    const [a, b] = s.devicesAll().filter((d) => d.type === 'switch');
    s.connectRackCable({ deviceId: a!.id, ifaceId: a!.interfaces![0]!.id }, { deviceId: b!.id, ifaceId: b!.interfaces![0]!.id }, '#2563eb');
  });
  await expect(page.getByRole('button', { name: 'Fix all safe' })).toBeVisible(); // no length yet
  const card = (await page.locator('[class*="insight_"]').first().boundingBox())!;
  const section = (await page.getByRole('heading', { name: /^Smart suggestions/ }).boundingBox())!;
  expect(card.width).toBeGreaterThan(section.width - 4);
});

test('the command palette offers the rack toolbar', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('export');
  await page.getByRole('option', { name: /^Export handoff/ }).click();
  await expect(page.getByRole('dialog', { name: 'Export handoff' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Export handoff' })).toHaveCount(0);
});
