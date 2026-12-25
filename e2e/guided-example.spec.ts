import { expect, test, type Locator, type Page } from '@playwright/test';

/** From a design with one mistake to a repair that shows, with the keyboard alone, at two widths. */

/** Tab, or Shift and Tab, until `target` has the focus. */
async function tabTo(page: Page, target: Locator, key: 'Tab' | 'Shift+Tab' = 'Tab') {
  for (let i = 0; i < 80 && !(await target.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press(key);
  await expect(target).toBeFocused();
}

for (const [width, height] of [[390, 844], [1280, 800]] as const) {
  test(`the guided example is found, fixed and seen to pass at ${width}px`, { tag: '@desktop' }, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await page.getByRole('button', { name: /Network Designer/ }).focus();
    await page.keyboard.press('Enter');
    const gallery = page.getByRole('dialog', { name: 'Start a new project' });
    await expect(gallery.getByRole('button', { name: /Blank project/ })).toBeVisible();
    await tabTo(page, gallery.getByRole('button', { name: /Guided example/ }));
    await page.keyboard.press('Enter');

    // The note says what is wrong, and the finding has the focus.
    await expect(page.getByText('One mistake to fix')).toBeVisible({ timeout: 20_000 });
    const finding = page.getByRole('button', { name: /^Gateway 198\.51\.100\.1 is outside/ });
    await expect(finding).toBeFocused({ timeout: 20_000 });
    await expect(page.getByText(/Step 1 of 2/)).toBeVisible();
    await page.keyboard.press('Enter');

    // The field is chosen, so that typing takes the place of what is in it.
    const gateway = page.getByRole('textbox', { name: 'Gateway' });
    await expect(gateway).toBeFocused();
    await expect(page.getByText(/Step 2 of 2/)).toBeVisible();
    await page.keyboard.type('192.0.2.1');
    await expect(page.getByText('Fixed.', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Validation/ })).toHaveText('Validation');
    await tabTo(page, page.getByRole('button', { name: 'Start my own project' }), 'Shift+Tab');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Start a new project' })).toBeVisible();
  });
}

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('it works by touch, with the note and the steps on the screen', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /Network Designer/ }).tap();
    await page.getByRole('button', { name: /Guided example/ }).tap();
    await expect(page.getByText('One mistake to fix')).toBeInViewport({ timeout: 20_000 });
    await page.getByRole('button', { name: /^Gateway 198\.51\.100\.1 is outside/ }).tap();
    await page.getByRole('textbox', { name: 'Gateway' }).fill('192.0.2.1');
    await expect(page.getByText('Fixed.', { exact: true })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});

test('it is not offered as something to insert into a diagram', { tag: '@desktop' }, async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: /Blank project/ }).click();
  await page.locator('[data-canvas-surface]').waitFor();
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('Insert:');
  await expect(page.getByText('Insert: Small office')).toBeVisible();
  await expect(page.getByText(/Insert: Guided/)).toHaveCount(0);
});
