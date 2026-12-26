import { test, expect, type Page } from '@playwright/test';

/** What's new after an update: once, not at a first visit, and before anything else asks. */
const dialog = (page: Page) => page.getByRole('dialog', { name: /^What’s new in / });
const kept = (page: Page) => page.evaluate(() => localStorage.getItem('nexmap.lastVersion'));

async function comeBack(page: Page, before: string | null, mode: string | null = null) {
  await page.addInitScript(
    ([v, m]) => {
      if (sessionStorage.getItem('set')) return;
      sessionStorage.setItem('set', '1');
      if (v) localStorage.setItem('nexmap.lastVersion', v);
      if (m) localStorage.setItem('nexmap.mode', m);
    },
    [before, mode] as const,
  );
  await page.goto('/');
}

test('not at a first visit, which writes the version down', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: /Network Designer/ }).first()).toBeVisible();
  await expect.poll(() => kept(page)).toMatch(/^\d+\.\d+\.\d+$/);
  await expect(dialog(page)).toHaveCount(0);
  await page.reload();
  await page.waitForTimeout(500);
  await expect(dialog(page)).toHaveCount(0);
});

test('once after an update, with the versions that were skipped, by keyboard', async ({ page }) => {
  await comeBack(page, '0.11.0');
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page)).toContainText('You had 0.11.0. Your projects are as you left them.');
  const [fresh, fixed] = [page.getByRole('tab', { name: /^New, \d+$/ }), page.getByRole('tab', { name: /^Fixed, \d+$/ })];
  await expect(fresh).toHaveAttribute('aria-selected', 'true');
  await expect(dialog(page).getByRole('heading', { name: '0.12.0', exact: true })).toBeVisible();
  await expect(dialog(page).getByRole('heading', { name: '0.11.0', exact: true })).toHaveCount(0);
  await fresh.focus();
  await page.keyboard.press('ArrowRight');
  await expect(fixed).toBeFocused();
  await expect(page.getByRole('tabpanel', { name: /^Fixed/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await page.reload();
  await page.waitForTimeout(500);
  await expect(dialog(page)).toHaveCount(0);
});

test('comes before the question about unsaved work, and that comes next', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: /Branch office/ }).click();
  await page.waitForTimeout(1500); // past the autosave
  await page.evaluate(() => localStorage.setItem('nexmap.lastVersion', '0.12.0'));
  await page.reload();
  await expect(dialog(page)).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('dialog', { name: 'Recover your work?' })).toBeVisible();
});

test('waits for an ordinary start, and where nothing can be kept it never comes', async ({ page, browser }) => {
  await comeBack(page, '0.12.0');
  await expect(dialog(page)).toBeVisible();
  const other = await browser.newContext();
  const link = await other.newPage();
  await link.addInitScript(() => localStorage.getItem('nexmap.lastVersion') ?? localStorage.setItem('nexmap.lastVersion', '0.12.0'));
  await link.goto('/#something');
  await expect(link.getByRole('button', { name: /Network Designer/ }).first()).toBeVisible();
  await link.waitForTimeout(500);
  await expect(dialog(link)).toHaveCount(0);
  await link.goto('about:blank');
  await link.goto('/');
  await expect(dialog(link)).toBeVisible();
  await other.close();

  const full = await browser.newContext();
  const blocked = await full.newPage();
  const errors: string[] = [];
  blocked.on('pageerror', (e) => errors.push(e.message));
  await blocked.addInitScript(() => {
    localStorage.setItem('nexmap.lastVersion', '0.12.0');
    Storage.prototype.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
  });
  await blocked.goto('/');
  await expect(blocked.getByRole('button', { name: /Network Designer/ }).first()).toBeVisible();
  await blocked.waitForTimeout(700);
  await expect(dialog(blocked)).toHaveCount(0);
  expect(errors).toEqual([]);
  await full.close();
});

test('from the menu any time, with every version, also on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto('/');
  await page.getByRole('button', { name: /Rack Designer/ }).first().click();
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('button', { name: 'What’s new', exact: true }).click();
  await expect(dialog(page)).toBeVisible();
  await page.getByRole('button', { name: 'All versions' }).click();
  const all = page.getByRole('dialog', { name: 'All versions' });
  await all.locator('summary', { hasText: '0.9.1' }).click();
  await expect(all.locator('details[open]')).toHaveCount(2);
  const box = (await all.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(await all.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(all).toBeHidden();
});
