import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { openTenSites, type SitesWindow } from './sites';

/** A handoff people can read: an overview, a page for each site, and where every link goes on. */

const open = async (page: Page) => {
  await page.keyboard.press('ControlOrMeta+e');
  const dialog = page.getByRole('dialog', { name: 'Export' });
  await dialog.getByRole('button', { name: 'PDF', exact: true }).click();
  await expect(dialog.getByTestId('page-preview')).toBeVisible({ timeout: 20_000 });
  return dialog;
};

test('shows every page before it is made, says how large its text is, and makes those that are wanted', async ({ page }) => {
  test.slow(); // a dozen pages are drawn
  await openTenSites(page);
  const dialog = await open(page);
  // The whole on one page can't be read, so pages by site are what it starts with.
  await expect(dialog.getByLabel('Pages', { exact: true }).last()).toHaveValue('site');
  const pages = dialog.getByRole('list', { name: 'Pages' });
  await expect(pages.getByRole('listitem')).toHaveCount(14);
  await pages.getByRole('button', { name: /^Head office/ }).click();
  await expect(dialog.getByText(/^Page 7: Head office, text \d+(\.\d)? pt, arranged for paper$/)).toBeVisible();
  await pages.getByRole('checkbox', { name: 'Include Elm branch' }).uncheck();
  await expect(dialog.getByText(/^Page 6: Head office/)).toBeVisible();

  const before = await page.evaluate(() => JSON.stringify((window as unknown as SitesWindow).__nexmap.getState().devicesAll()));
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), dialog.getByRole('button', { name: 'Export', exact: true }).click()]);
  const pdf = readFileSync((await file.path())!).toString('latin1');
  expect(pdf.trimEnd().endsWith('%%EOF')).toBe(true);
  // 12 pages, and one more each for the long lists of links of the head office and the providers.
  const made = (pdf.match(/\/Type \/Page\b/g) ?? []).length;
  expect(made).toBeGreaterThanOrEqual(12);
  expect(made).toBeLessThanOrEqual(14);
  expect(pdf.length).toBeLessThan(8_000_000);
  // Arranged on paper only.
  expect(await page.evaluate(() => JSON.stringify((window as unknown as SitesWindow).__nexmap.getState().devicesAll()))).toBe(before);
});

test('warns when text can not be read, and says what helps', async ({ page }) => {
  await openTenSites(page);
  const dialog = await open(page);
  await expect(dialog.getByText(/too small to read\. You can/)).toHaveCount(0);
  await dialog.getByRole('checkbox', { name: /Arrange a page anew/ }).uncheck();
  await expect(dialog.getByText(/too small to read\. You can let pages be arranged for paper, choose A3/)).toBeVisible();
  await dialog.getByLabel('Pages', { exact: true }).last().selectOption('one');
  await expect(dialog.getByText(/On one page the names print at about \d+ pt, too small to read/)).toBeVisible();
});

test('hiding rack-only gear on the canvas changes no export until somebody says so', async ({ page }) => {
  await openTenSites(page, (doc) => {
    // As older versions left it: rack gear lying about on the diagram.
    doc.devices.filter((d) => d.rackId === 'rack-hq').forEach((d, i) => Object.assign(d, { x: 2000 + i * 120, y: -400 }));
  });
  await expect(page.locator('g[data-id="d-hq-pdu-a"][role="button"]')).toHaveCount(1);
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('Hide gear that is only in the rack');
  await page.keyboard.press('Enter');
  await expect(page.locator('g[data-id="d-hq-pdu-a"][role="button"]')).toHaveCount(0);
  await expect(page.locator('g[data-id="d-hq-tor-1"][role="button"]')).toHaveCount(1);

  await page.keyboard.press('ControlOrMeta+e');
  const dialog = page.getByRole('dialog', { name: 'Export' });
  await expect(dialog.getByText(/^Exports the whole diagram \(105 devices/)).toBeVisible();
  await dialog.getByRole('checkbox', { name: /Include what is only in the rack \(9 on the diagram\)/ }).uncheck();
  await expect(dialog.getByText(/^Exports the whole diagram \(96 devices/)).toBeVisible();
});
