import { test, expect, type Page } from '@playwright/test';

/** The stress-test's verdict says what went dark, so it must not cover the devices it is about. */

interface Store {
  toggleFlowFailed(id: string): void;
  devicesAll(): { id: string; name: string }[];
}

async function stress(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.goto('/');
  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: /Branch office/ }).click();
  await expect(page.locator('g[data-id][role="button"]').first()).toBeVisible();
}

const fail = (page: Page, name: string) =>
  page.evaluate((n) => {
    const st = (window as unknown as { __nexmap: { getState(): Store } }).__nexmap.getState();
    st.toggleFlowFailed(st.devicesAll().find((d) => d.name === n)!.id);
  }, name);

const covered = (page: Page) =>
  page.evaluate(() => {
    const words = document.querySelector('[role="status"][class*="flowHudVerdict"]')!.closest('[data-canvas-chrome]')!;
    const w = words.getBoundingClientRect();
    return [...document.querySelectorAll('[data-flow-hit]')].filter((el) => {
      const d = el.getBoundingClientRect();
      return d.left < w.right && d.right > w.left && d.top < w.bottom && d.bottom > w.top;
    }).length;
  });

for (const [width, height] of [[1280, 680], [1366, 600], [1024, 640], [1920, 1000], [390, 780], [360, 640]] as const) {
  test(`the verdict covers no device at ${width} × ${height}`, async ({ page }) => {
    await stress(page, width, height);
    await page.getByRole('button', { name: 'Stress-test (Flow)' }).click();
    await fail(page, 'Core SW');
    await expect(page.getByText(/7 devices isolated/)).toBeVisible();
    expect(await covered(page)).toBe(0);
  });
}

test('someone who has zoomed in keeps what they look at', async ({ page }) => {
  await stress(page, 1280, 680);
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Zoom in' }).click();
  const where = () => page.locator('g[data-id][role="button"]').first().evaluate((el) => (({ a, e, f }) => ({ a, e, f }))((el as SVGGElement).getScreenCTM()!));
  const before = await where();
  await page.getByRole('button', { name: 'Stress-test (Flow)' }).click();
  await fail(page, 'Core SW');
  await expect(page.getByText(/7 devices isolated/)).toBeVisible();
  expect(await where()).toEqual(before);
});
