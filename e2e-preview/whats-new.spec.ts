import { expect, test } from '@playwright/test';
import { startHost } from './host';

/** The notes after an update are a file of the build, so they come without a connection too. */
test('after an update what is new is shown offline, and only then its files are loaded', async ({ page }) => {
  const host = await startHost();
  try {
    const asked: string[] = [];
    page.on('request', (r) => asked.push(r.url()));
    await page.goto(host.url);
    await expect(page.getByText('NexMap is ready to work offline.')).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 15_000 }).toBe(true);
    expect(asked.filter((u) => /WhatsNewDialog|TourCard/.test(u))).toEqual([]); // a start without news doesn't load them
    await page.evaluate(() => localStorage.setItem('nexmap.lastVersion', '0.12.0'));
    await host.stop();
    await page.reload();
    await expect(page.getByRole('dialog', { name: /^What’s new in / })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('You had 0.12.0.')).toBeVisible();
  } finally {
    await host.dispose();
  }
});
