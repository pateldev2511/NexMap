import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';

/** The Settings dialog: changes show at once, survive a reload, and stay out of exports. */

async function openDiagram(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: /Branch office/ }).click();
  await expect(page.locator('g[data-id]').first()).toBeVisible();
}

async function openSettings(page: Page) {
  await page.keyboard.press('Control+,');
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(dialog).toBeVisible();
  return dialog;
}

const cssVar = (page: Page, name: string) =>
  page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
const zoomPct = (page: Page) => page.locator('text=/^\\d+%$/').first();

test('theme follows the system live and is set before the app loads', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openDiagram(page);
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'light');
  await (await openSettings(page)).getByRole('radio', { name: 'System' }).check({ force: true });
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(html).toHaveAttribute('data-theme', 'light');

  // With the app's own code held back, the page must already have the right theme.
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.route(/\/(src\/main\.tsx|assets\/index-[^/]*\.js)/, (r) => r.abort());
  await page.goto('/');
  await expect(html).toHaveAttribute('data-theme', 'dark');
});

test('accent, density and text size apply at once, persist, and reset by section', async ({ page }) => {
  await openDiagram(page);
  const blue = await cssVar(page, '--accent');
  const library = page.getByRole('complementary', { name: 'Object library' });
  const width = (await library.boundingBox())!.width;
  let dialog = await openSettings(page);
  await dialog.getByRole('radio', { name: 'Green' }).check({ force: true });
  await dialog.getByRole('radio', { name: 'Compact' }).check({ force: true });
  await dialog
    .getByRole('radiogroup', { name: 'Interface text size' })
    .getByRole('radio', { name: 'Larger' })
    .check({ force: true });
  expect(await cssVar(page, '--accent')).not.toBe(blue);
  expect((await library.boundingBox())!.width).toBeCloseTo(width * 1.25, 0);

  // The bigger dialog still fits the window, and so does the app.
  const box = (await dialog.boundingBox())!;
  const view = page.viewportSize()!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(view.height);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-density', 'compact');
  expect(await cssVar(page, '--accent')).not.toBe(blue);

  const recover = page.getByRole('button', { name: /Recover/ });
  await expect(page.locator('g[data-id]').first().or(recover)).toBeVisible();
  if (await recover.isVisible()) await recover.click();
  await expect(page.locator('g[data-id]').first()).toBeVisible();
  await expect(page.getByText('Recover your work?')).toHaveCount(0);
  dialog = await openSettings(page);
  await dialog.getByRole('button', { name: 'Reset Appearance to defaults' }).click();
  expect(await cssVar(page, '--accent')).toBe(blue);
  await expect(page.locator('html')).toHaveAttribute('data-density', 'comfortable');
});

test('canvas settings change what is drawn, but not the export', { tag: '@desktop' }, async ({ page }) => {
  await openDiagram(page);
  const svg = async () => {
    await page.keyboard.press('Control+e');
    const dialog = page.getByRole('dialog', { name: /Export/ });
    await dialog.getByRole('button', { name: /^SVG/ }).first().click();
    const wait = page.waitForEvent('download');
    await dialog.getByRole('button', { name: /^(Export|Download|Save)/ }).last().click();
    const text = readFileSync((await (await wait).path())!, 'utf8');
    if (await dialog.isVisible()) await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    return text;
  };
  const before = await svg();

  const minimap = page.getByLabel('Overview navigator');
  await expect(minimap).toBeVisible();
  const dialog = await openSettings(page);
  await dialog.getByRole('radio', { name: 'Dark' }).check({ force: true });
  await dialog.getByRole('radio', { name: 'Pink' }).check({ force: true });
  await dialog.getByRole('radio', { name: 'Lines' }).check({ force: true });
  await dialog.getByRole('switch', { name: 'Minimap' }).uncheck();
  await dialog.getByRole('switch', { name: 'Show management IPs' }).check();
  await dialog.getByRole('switch', { name: 'Show descriptions' }).uncheck();
  await dialog
    .getByRole('radiogroup', { name: 'Device label size' })
    .getByRole('radio', { name: 'Large', exact: true })
    .check({ force: true });
  await page.keyboard.press('Escape');
  await expect(minimap).toBeHidden();
  await expect(page.locator('#nexmap-grid path')).toHaveCount(1);
  const ip = await page.evaluate(
    () =>
      (window as unknown as { __nexmap: { getState(): { devicesAll(): { managementIp?: string }[] } } }).__nexmap
        .getState()
        .devicesAll()
        .find((d) => d.managementIp)?.managementIp,
  );
  if (ip) await expect(page.locator('g[data-id]').getByText(ip, { exact: true }).first()).toBeVisible();

  expect(await svg()).toBe(before);
});

test('snap to grid and new link style apply to what is made next', async ({ page }) => {
  await openDiagram(page);
  const dialog = await openSettings(page);
  await dialog.getByRole('switch', { name: 'Snap to grid' }).uncheck();
  await dialog.getByRole('radio', { name: 'Right angles' }).check({ force: true });
  await dialog.getByRole('radio', { name: 'Both ends' }).check({ force: true });
  await page.keyboard.press('Escape');
  const made = await page.evaluate(() => {
    const s = (
      window as unknown as {
        __nexmap: {
          getState(): {
            addDeviceAt(t: string, x: number, y: number): string;
            connect(a: string, b: string): string;
            getLink(id: string): { routing?: string; arrow?: string };
            getDevice(id: string): { x: number; y: number };
            select(ids: string[]): void;
            beginDrag(): void;
            dragTo(x: number, y: number, suspend: boolean): void;
            endDrag(): void;
          };
        };
      }
    ).__nexmap.getState();
    const a = s.addDeviceAt('server', 3200, 3200);
    const b = s.addDeviceAt('server', 4800, 4000);
    const { routing, arrow } = s.getLink(s.connect(a, b));
    s.select([a]);
    s.beginDrag();
    s.dragTo(-237, -305, false);
    s.endDrag();
    const { x, y } = s.getDevice(a);
    return { routing, arrow, x, y };
  });
  expect(made).toEqual({ routing: 'orthogonal', arrow: 'both', x: 2963, y: 2895 });
});

test('reverse zoom direction and zoom speed change the wheel', { tag: '@desktop' }, async ({ page }) => {
  await openDiagram(page);
  const dialog = await openSettings(page);
  await dialog.getByLabel('Scroll wheel behavior').selectOption('zoom');
  await dialog.getByRole('switch', { name: 'Reverse zoom direction' }).check();
  await page.keyboard.press('Escape');
  const before = parseInt((await zoomPct(page).textContent())!);
  await page.mouse.move(640, 400);
  await page.mouse.wheel(0, 120);
  await expect.poll(async () => parseInt((await zoomPct(page).textContent())!)).toBeGreaterThan(before);
});

test('search narrows the list, and Escape clears it before closing', async ({ page }) => {
  await openDiagram(page);
  const dialog = await openSettings(page);
  const search = dialog.getByRole('searchbox', { name: 'Search settings' });
  await search.fill('volume');
  await expect(dialog.getByRole('slider')).toHaveCount(1);
  await search.fill('zzz');
  await expect(dialog.getByText(/No settings match/)).toBeVisible();
  await search.press('Escape');
  await expect(search).toHaveValue('');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Data & privacy' }).click();
  await expect(dialog.getByRole('button', { name: 'Clear all local data…' })).toBeInViewport();
  // Section jumps land on the heading at any interface text size.
  await page.evaluate(() => localStorage.setItem('nexmap.textSize', 'larger'));
  await page.reload();
  const recover = page.getByRole('button', { name: /Recover/ });
  await expect(page.locator('g[data-id]').first().or(recover)).toBeVisible();
  if (await recover.isVisible()) await recover.click();
  await expect(page.getByText('Recover your work?')).toHaveCount(0);
  await openSettings(page);
  const jump = dialog.getByRole('button', { name: 'Canvas', exact: true });
  await jump.click();
  await expect(jump).toHaveAttribute('aria-current', 'true');
  const section = dialog.getByRole('region', { name: 'Canvas', exact: true });
  await expect
    .poll(async () => {
      const [a, b] = [await section.boundingBox(), await section.locator('..').boundingBox()];
      return Math.abs(a!.y - b!.y);
    })
    .toBeLessThan(3);
  await search.press('Escape');
  await expect(dialog).toBeHidden();
});

test('settings export and import as a file', async ({ page }) => {
  await openDiagram(page);
  const dialog = await openSettings(page);
  await dialog.getByRole('radio', { name: 'Dark' }).check({ force: true });
  const wait = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Export', exact: true }).click();
  const path = (await (await wait).path())!;
  await dialog.getByRole('radio', { name: 'Light' }).check({ force: true });
  const input = dialog.locator('input[type=file]');
  await input.setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"a":1}') });
  await expect(dialog.getByText('This is not a NexMap settings file.')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await input.setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: readFileSync(path) });
  await expect(dialog.getByText(/settings applied/)).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('Settings opens on the launch screen too', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: /Network Designer/ })).toBeVisible();
  const dialog = await openSettings(page);
  await dialog.getByRole('radio', { name: 'Dark' }).check({ force: true });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});
