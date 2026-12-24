import { expect, test } from '@playwright/test';

/** Tidy up straightens what is there; it must never rearrange a diagram. */
interface Store {
  addDeviceAt(type: string, x: number, y: number): string;
  updateDevice(id: string, before: object, after: object): void;
  clearSelection(): void;
  devicesAll(): { name: string; x: number; y: number }[];
}
type Win = { __nexmap: { getState(): Store } };

test('Tidy up straightens a row, says so, and undo puts it back', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: /Blank project/ }).click();
  await page.evaluate(() => {
    const s = (window as unknown as Win).__nexmap.getState();
    for (const [name, x, y] of [['C', 640, 300], ['A', 160, 300], ['B', 400, 308], ['below', 400, 560]] as const)
      s.updateDevice(s.addDeviceAt('switch', 0, 0), {}, { name, x, y });
    s.clearSelection();
  });
  const at = () =>
    page.evaluate(() =>
      Object.fromEntries((window as unknown as Win).__nexmap.getState().devicesAll().map((d) => [d.name, [d.x, d.y]])),
    );
  const before = await at();
  await page.getByRole('button', { name: 'Tidy up' }).click();
  await expect(page.getByText(/^Straightened 1 device/).first()).toBeVisible();
  expect(await at()).toEqual({ ...before, B: [400, 300] });
  await page.getByRole('button', { name: 'Undo', exact: true }).last().click();
  expect(await at()).toEqual(before);
});
