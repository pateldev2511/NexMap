import { expect, test, type Page } from '@playwright/test';
import { openTenSites, type SitesWindow } from './sites';

/** One device on the network, in its rack, or both: chosen, found missing, and put where it belongs. */

const role = (page: Page, ...names: string[]) =>
  page.evaluate((n) => {
    const all = (window as unknown as SitesWindow).__nexmap.getState().devicesAll();
    return n.map((x) => all.find((d) => d.name === x)!.topologyRole ?? null);
  }, names);
const select = (page: Page, ...names: string[]) =>
  page.evaluate((n) => {
    const s = (window as unknown as SitesWindow).__nexmap.getState();
    s.select(n.map((x) => s.devicesAll().find((d) => d.name === x)!.id));
  }, names);

test('gear is picked from the racks for the diagram, power included, and stays one device', async ({ page }) => {
  await openTenSites(page);
  const count = () => page.evaluate(() => (window as unknown as SitesWindow).__nexmap.getState().devicesAll().length);
  expect(await count()).toBe(120);
  await page.getByRole('region', { name: 'Rack gear' }).getByRole('button', { name: 'Choose', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Put rack gear on the diagram' });
  await dialog.getByRole('checkbox', { name: 'Network gear' }).uncheck();
  await dialog.getByRole('searchbox', { name: 'Find gear' }).fill('hq-');
  await dialog.getByRole('checkbox', { name: /^hq-tor-1/ }).check();
  await dialog.getByRole('checkbox', { name: /^hq-pdu-a/ }).check();
  await dialog.getByRole('button', { name: 'Add 2 devices' }).click();
  await expect(page.getByText(/^Added 2 devices/).first()).toBeVisible();
  expect(await count()).toBe(120);
  expect(await role(page, 'hq-tor-1', 'hq-pdu-a')).toEqual([null, 'both']);
});

test('where many devices belong is one choice and one step to undo', { tag: '@desktop' }, async ({ page }) => {
  await openTenSites(page);
  await select(page, 'elm-pc-1', 'elm-pc-2');
  const belongs = page.getByLabel('Properties inspector').getByLabel('Belongs');
  await expect(belongs.locator('option').first()).toHaveText('Worked out (on the network)');
  await belongs.selectOption({ label: 'Only in the rack' });
  expect(await role(page, 'elm-pc-1', 'elm-pc-2')).toEqual(['physical-only', 'physical-only']);
  await page.getByRole('button', { name: 'Undo', exact: true }).last().click();
  expect(await role(page, 'elm-pc-1', 'elm-pc-2')).toEqual([null, null]);
});

test('a finding says which cabled gear is missing from the diagram, and puts it there', async ({ page }) => {
  await openTenSites(page);
  await page.getByRole('button', { name: /^Validation/ }).click();
  const found = page.getByRole('button', { name: /and 7 more are cabled in their racks but not on the network diagram/ });
  await expect(found).toBeVisible();
  await page.getByRole('button', { name: 'Put on the diagram', exact: true }).click();
  await expect(found).toHaveCount(0);
  await expect(page.locator('g[data-id="d-hq-host-1"][role="button"]')).toHaveCount(1);
});

test('the Rack Designer has the same choice', { tag: '@desktop' }, async ({ page }) => {
  test.slow(); // both designers load
  await openTenSites(page);
  await page.getByRole('button', { name: 'Switch designer' }).click();
  await expect(page.getByRole('button', { name: 'Export handoff' })).toBeVisible({ timeout: 30_000 });
  await select(page, 'hq-ups-1');
  const belongs = page.getByLabel('Belongs');
  await expect(belongs.locator('option').first()).toHaveText('Worked out (only in the rack)');
  await page.getByRole('button', { name: 'Put on the diagram' }).click();
  await expect(belongs).toHaveValue('both');
});
