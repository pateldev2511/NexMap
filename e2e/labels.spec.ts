import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

/** Printable labels: reached from the rack's export drawer and the palette, previewed, then saved or printed. */

interface Store {
  racksAll(): { id: string; name: string }[];
  devicesAll(): { id: string; rackId?: string; type: string; interfaces?: { id: string }[] }[];
  mountPartsList(rackId: string, text: string): void;
  updateRack(id: string, before: { name?: string }, after: { name?: string }): void;
  select(ids: string[]): void;
  connectRackCable(a: { deviceId: string; ifaceId: string }, b: { deviceId: string; ifaceId: string }, color: string, label?: string): string | null;
}
type W = Window & { __nexmap: { getState(): Store }; __printed?: string };

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try {
      if (window.top === window) {
        indexedDB.deleteDatabase('nexmap');
        localStorage.clear();
      }
    } catch {
      /* ignore */
    }
    // The print window can't be driven, so keep what would have been printed.
    window.print = () => {
      (window.parent as unknown as W).__printed = document.documentElement.outerHTML;
      window.dispatchEvent(new Event('afterprint'));
    };
  });
  await page.goto('/');
  await page.getByRole('button', { name: /Rack designer/i }).first().click();
  await page.getByRole('button', { name: /New rack/i }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__nexmap.getState().racksAll().length)).toBe(1);
  await page.evaluate(() => {
    const s = (window as unknown as W).__nexmap.getState();
    const r = s.racksAll()[0]!;
    s.updateRack(r.id, { name: r.name }, { name: 'RK001' });
    s.mountPartsList(r.id, '2x 24 port switch\n1x 24 port patch panel');
    const [a, b] = s.devicesAll().filter((d) => d.type === 'switch');
    const end = (d: typeof a, i: number) => ({ deviceId: d!.id, ifaceId: d!.interfaces![i]!.id });
    for (let i = 0; i < 4; i++) s.connectRackCable(end(a, i), end(b, i), ['#2563eb', '#dc2626', '#f59e0b', '#ffffff'][i]!, `C-00${i + 1}`);
  });
});

async function fromPalette(page: Page) {
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Command' }).fill('labels');
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Print labels' });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('from the export drawer: pick a start label, save a true-size vector PDF', async ({ page }) => {
  await page.getByRole('button', { name: 'Export handoff' }).first().click();
  await page.getByRole('button', { name: 'Print labels…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Print labels' });
  await expect(dialog.getByRole('button', { name: /^Cables/ })).toHaveText(/8/); // both ends of four
  await dialog.getByLabel('Label stock').selectOption('L7651');
  await expect(dialog.getByTestId('label-count')).toContainText('8 labels on 1 sheet · next free label: 9');

  // Clicking the third label of the second row starts there.
  const sheet = dialog.getByTestId('label-sheet');
  // The sheet is drawn to fit once the window has its size.
  let box = { x: 0, y: 0, width: 0, height: 0 };
  await expect
    .poll(async () => {
      const now = (await sheet.boundingBox())!;
      const still = now.width === box.width && now.y === box.y;
      box = now;
      return still;
    }, { intervals: [200] })
    .toBe(true);
  await sheet.click({ position: { x: (box.width * (4.75 + 2 * 40.6 + 19)) / 210, y: (box.height * (10.7 + 21.2 * 1.5)) / 297 } });
  await expect(dialog.getByLabel('Start at label')).toHaveValue('8');
  await expect(dialog.getByTestId('label-count')).toContainText('next free label: 16');

  await dialog.getByLabel('QR code').check();
  const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Download PDF' }).click()]);
  expect(download.suggestedFilename()).toMatch(/-cable-labels\.pdf$/);
  const pdf = (await readFile((await download.path())!)).toString('latin1');
  const media = pdf.match(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/)!;
  expect(Number(media[1])).toBeCloseTo(595.28, 0);
  expect(Number(media[2])).toBeCloseTo(841.89, 0);
  expect(pdf).not.toMatch(/\/Subtype \/Image/);

  // Escape closes the labels and leaves the drawer.
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Export handoff' })).toBeVisible();
});

test('from the palette: flags on tape print one page each, and choices are remembered', async ({ page }) => {
  let dialog = await fromPalette(page);
  await dialog.getByLabel('Label stock').selectOption('tape24');
  await dialog.getByRole('button', { name: 'Flag' }).click();
  await expect(dialog.getByText('around the cable', { exact: true }).first()).toBeVisible();
  await dialog.getByLabel('Copies').fill('2');
  await expect(dialog.getByTestId('label-count')).toContainText('16 labels');
  await dialog.getByRole('button', { name: 'Print…' }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as W).__printed?.match(/<svg/g)?.length)).toBe(16);
  const html = await page.evaluate(() => (window as unknown as W).__printed!);
  expect(html).toMatch(/@page s0\{size:\d+mm 24mm;margin:0\}/);
  expect(html).toContain('C-001');
  await expect(page.locator('iframe')).toHaveCount(0);

  await dialog.getByRole('button', { name: 'Close' }).click();
  dialog = await fromPalette(page);
  await expect(dialog.getByLabel('Label stock')).toHaveValue('tape24');
  await expect(dialog.getByRole('button', { name: 'Flag' })).toHaveAttribute('aria-pressed', 'true');
});

test('devices and patch panels; a narrow window keeps every control reachable', async ({ page }) => {
  await page.evaluate(() => {
    const s = (window as unknown as W).__nexmap.getState();
    s.select([s.devicesAll()[0]!.id]);
  });
  const dialog = await fromPalette(page);
  await dialog.getByRole('button', { name: /^Patch panels/ }).click();
  await expect(dialog.getByTestId('label-count')).toContainText('24 labels');
  await dialog.getByLabel('Include ports with no cable').uncheck();
  await expect(dialog.getByText('No patch panel ports in your racks')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Download PDF' })).toBeDisabled();
  await dialog.getByRole('button', { name: /^Devices/ }).click();
  await dialog.getByLabel('Print', { exact: true }).selectOption('selected');
  await expect(dialog.getByTestId('label-count')).toContainText('1 label on 1 sheet');

  await dialog.getByLabel('Label stock').selectOption('custom');
  await dialog.getByLabel('Across', { exact: true }).fill('9');
  await expect(dialog.getByText(/past the right edge/)).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Download PDF' })).toBeDisabled();
  await dialog.getByLabel('Across', { exact: true }).fill('3');

  await page.setViewportSize({ width: 390, height: 780 });
  await dialog.getByLabel('Model').scrollIntoViewIfNeeded();
  await dialog.getByLabel('Model').uncheck();
  await dialog.getByTestId('label-sheet').scrollIntoViewIfNeeded();
  await expect(dialog.getByRole('button', { name: 'Download PDF' })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('the buttons stay on screen with the largest interface text', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.addInitScript(() => localStorage.setItem('nexmap.textSize', 'larger'));
  await page.goto('/');
  await page.getByRole('button', { name: /Rack Designer/ }).first().click();
  await page.getByRole('button', { name: /Enterprise core/ }).first().click();
  await expect(page.locator('html')).toHaveAttribute('data-text-size', 'larger');
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('combobox', { name: 'Command' }).fill('print labels');
  await page.getByRole('option', { name: /Print labels/ }).first().click();
  await expect(page.getByRole('button', { name: 'Download PDF' })).toBeInViewport({ ratio: 1 });
});
