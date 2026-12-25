import { test, expect, type Page } from '@playwright/test';
import { boxOf } from './support';

/**
 * Small things people try first on the network canvas, done with a real mouse, keyboard
 * and browser layout: renaming in place, typing into a new note, adding from the library,
 * the link menu, and opening a second file.
 */

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try {
      indexedDB.deleteDatabase('nexmap');
      localStorage.clear();
    } catch {
      /* ignore */
    }
  });
});

async function open(page: Page, template: RegExp) {
  await page.goto('/');
  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: template }).first().click();
  if (template.source !== 'Blank project') await expect(page.locator('g[data-id]').first()).toBeVisible();
}

const devices = (page: Page) => page.locator('g[data-id][role="button"]');
const links = (page: Page) => page.locator('path[class*="linkHit"]');
const named = (page: Page, name: string) => devices(page).filter({ hasText: name });
async function middle(page: Page, name: string) {
  const b = (await named(page, name).locator('rect').first().boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

test('double-clicking a device name edits it', async ({ page }) => {
  await open(page, /Branch office/);
  const b = await boxOf(named(page, 'Core SW').getByText('Core SW'));
  await page.mouse.dblclick(b.x + b.width / 2, b.y + b.height / 2);
  await page.keyboard.type('Core-A');
  await page.keyboard.press('Enter');
  await expect(named(page, 'Core-A')).toHaveCount(1);
  await expect(named(page, 'Core SW')).toHaveCount(0);
  await expect(devices(page)).toHaveCount(10); // no picker, nothing added on top
});

test('a new note takes the typing, not the tool keys', async ({ page }) => {
  await open(page, /Branch office/);
  await page.keyboard.press('t');
  const box = (await page.locator('[data-canvas-surface]').boundingBox())!;
  await page.mouse.click(box.x + 120, box.y + 200);
  await page.keyboard.type('Hi there');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-canvas-surface]').getByText('Hi there')).toBeVisible();
});

test('typing in the quick picker narrows it, and Enter adds the match', { tag: '@desktop' }, async ({ page }) => {
  await open(page, /Blank project/);
  const box = (await page.locator('[data-canvas-surface]').boundingBox())!;
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
  const menu = page.getByRole('menu', { name: 'Add device' });
  await expect(menu).toBeVisible();
  await page.keyboard.type('fire');
  await expect(menu.getByRole('menuitem')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(named(page, 'Firewall')).toHaveCount(1);
});

test('clicking library devices adds them unconnected, and the blank-canvas hint goes', { tag: '@desktop' }, async ({ page }) => {
  await open(page, /Blank project/);
  const hint = page.getByText('Pick a device in the library to add it');
  await expect(hint).toBeVisible();
  await page.locator('[data-library-item]').filter({ hasText: 'Router' }).click();
  await expect(hint).toHaveCount(0);
  await page.locator('[data-library-item]').filter({ hasText: 'Switch' }).press('Enter');
  await expect(devices(page)).toHaveCount(2);
  await expect(links(page)).toHaveCount(0);
});

test('duplicating a branch keeps its cabling', async ({ page }) => {
  await open(page, /Branch office/);
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('ControlOrMeta+d');
  await expect(devices(page)).toHaveCount(20);
  await expect(links(page)).toHaveCount(18);
});

test('right-clicking a selected link shows the link menu, handles included', async ({ page }) => {
  await open(page, /Branch office/);
  const at = await links(page)
    .nth(3)
    .evaluate((e: SVGPathElement) => {
      const p = e.getPointAtLength(e.getTotalLength() / 2).matrixTransform(e.getScreenCTM()!);
      return { x: p.x, y: p.y };
    });
  await page.mouse.click(at.x, at.y);
  await page.mouse.click(at.x, at.y, { button: 'right' }); // on the bend handle now
  await expect(page.getByRole('menuitem', { name: 'Right angles' })).toBeVisible();
});

test('a second file opens fitted, not at the last one’s zoom', async ({ page }) => {
  await open(page, /Small office/);
  const zoom = page.locator('text=/^\\d+%$/').first();
  const fitted = await zoom.textContent();
  await page.getByRole('button', { name: 'Zoom out' }).click();
  await page.getByRole('button', { name: 'Zoom out' }).click();
  await expect(zoom).not.toHaveText(fitted!);
  const doc = await page.evaluate(() =>
    JSON.stringify(
      (window as unknown as { __nexmap: { getState(): { getDocument(): unknown } } }).__nexmap.getState().getDocument(),
    ),
  );
  await page
    .getByTestId('open-file-input')
    .setInputFiles({ name: 'again.nexmap', mimeType: 'application/json', buffer: Buffer.from(doc) });
  await expect(zoom).toHaveText(fitted!);
});

test('the HTML viewer opens with the whole diagram in view', async ({ page }) => {
  const { buildStandaloneHtml } = await import('../src/io/export/html');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="3000" height="4000" viewBox="0 0 3000 4000"><rect width="3000" height="4000"/></svg>';
  await page.setContent(buildStandaloneHtml(svg, { projectName: 'Tall', deviceCount: 1, linkCount: 0 }));
  const stage = (await page.locator('#nx-stage').boundingBox())!;
  const drawn = (await page.locator('#nx-stage svg').boundingBox())!;
  expect(drawn.height).toBeLessThanOrEqual(stage.height + 1);
  expect(drawn.y).toBeGreaterThanOrEqual(stage.y - 1);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('one device’s toolbar is only what applies, with Delete in reach', async ({ page }) => {
    await open(page, /Small office/);
    await expect(devices(page).first()).toBeVisible();
    const at = await middle(page, 'SW-1');
    await page.touchscreen.tap(at.x, at.y);
    const bar = page.getByRole('toolbar', { name: 'Selection actions' });
    await expect(bar).toBeVisible();
    await expect(bar.locator('button:disabled')).toHaveCount(0);
    const del = (await bar.getByRole('button', { name: 'Delete selection' }).boundingBox())!;
    expect(del.x + del.width).toBeLessThanOrEqual(390);
  });

  test('the library drawer gets out of the way of what it adds', async ({ page }) => {
    await open(page, /Small office/);
    await page.getByRole('button', { name: 'Library' }).tap();
    await page.locator('[data-library-item]').filter({ hasText: 'Server' }).tap();
    await expect(devices(page)).toHaveCount(7);
    await expect(page.getByRole('button', { name: 'Library' })).toHaveAttribute('aria-pressed', 'false');
  });
});

test('the device menu offers Ungroup only for a group, with this keyboard’s shortcuts', async ({ page }) => {
  await open(page, /Small office/);
  const at = await middle(page, 'SW-1');
  await page.mouse.click(at.x, at.y, { button: 'right' });
  await expect(page.getByRole('menuitem', { name: /^Ungroup/ })).toBeDisabled();
  const mac = await page.evaluate(() => /Mac/.test(navigator.platform));
  await expect(page.getByRole('menuitem', { name: /^Copy/ })).toContainText(mac ? '⌘C' : 'Ctrl+C');
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('ControlOrMeta+g');
  await page.mouse.click(at.x, at.y, { button: 'right' });
  await expect(page.getByRole('menuitem', { name: /^Ungroup/ })).toBeEnabled();
});
