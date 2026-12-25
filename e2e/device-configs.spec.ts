import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';
import { allowClipboard, pasteElsewhere } from './support';

/** Device configs: reached from the inspector, More and the palette; copied and downloaded. */

const iface = (id: string, name: string, over = {}) => ({ id, name, ...over });
const device = (id: string, type: string, name: string, x: number, y: number, over = {}) => ({
  id, kind: 'device', type, name, x, y, width: 56, height: 40, layerId: 'l', interfaces: [], ...over,
});
const link = (id: string, sourceId: string, sourceIfaceId: string, targetId: string, targetIfaceId: string, over = {}) => ({
  id, kind: 'link', layerId: 'l', sourceId, sourceIfaceId, targetId, targetIfaceId, ...over,
});

const DOC = {
  schemaVersion: 8,
  appVersion: 'test',
  project: { id: 'p', name: 'HQ', createdAt: '2026-01-01', updatedAt: '2026-01-01', description: '', units: 'px' },
  layers: [{ id: 'l', name: 'Default', visible: true, locked: false, order: 0 }],
  devices: [
    device('core', 'switch', 'core-sw', 300, 160, {
      vendor: 'Cisco', model: 'Catalyst 9500', managementIp: '10.0.99.2',
      interfaces: [iface('c1', 'Gi1/0/1'), iface('c2', 'Gi1/0/2', { vlan: 10 }), iface('c3', 'Gi1/0/3'), iface('c4', 'Gi1/0/4')],
    }),
    device('acc', 'switch', 'access-sw-1', 480, 260, { vendor: 'Juniper', model: 'EX4400', interfaces: [iface('a1', 'ge-0/0/0')] }),
    device('srv', 'server', 'app01', 180, 260, { managementIp: '10.0.10.20', interfaces: [iface('s1', 'eth0')] }),
    device('fw', 'firewall', 'edge-fw', 300, 60, { vendor: 'Fortinet', interfaces: [iface('f1', 'port1')] }),
    device('cam', 'camera', 'lobby cam', 640, 260),
  ],
  links: [
    link('l1', 'core', 'c1', 'acc', 'a1', { mode: 'trunk', vlan: '10,20' }),
    link('l2', 'srv', 's1', 'core', 'c2'),
    link('l3', 'core', 'c3', 'fw', 'f1'),
  ],
  objects: [],
  vlans: [{ id: 'v1', vlanId: 10, name: 'Staff' }, { id: 'v2', vlanId: 20, name: 'Voice' }, { id: 'v3', vlanId: 99, name: 'Management' }],
  subnets: [
    { id: 'n1', cidr: '10.0.10.0/24', gateway: '10.0.10.1', vlanId: 10 },
    { id: 'n2', cidr: '10.0.99.0/24', gateway: '10.0.99.1', vlanId: 99 },
  ],
  racks: [], rackCables: [], locations: [], views: [], invariants: [], customRules: [], interfaces: [], assets: [], customFields: [],
};

async function openDesign(page: Page) {
  await page.addInitScript(() => {
    try {
      indexedDB.deleteDatabase('nexmap');
      localStorage.clear();
    } catch {
      /* ignore */
    }
  });
  await page.goto('/');
  await page.getByRole('button', { name: /Network Designer/ }).click();
  await expect(page.getByRole('button', { name: 'More actions' })).toBeVisible();
  await page.evaluate((doc) => {
    const w = window as unknown as { __nexmap: { getState(): { loadDoc(d: unknown): void } } };
    w.__nexmap.getState().loadDoc(doc);
  }, DOC);
  await expect(page.locator('g[data-id]').first()).toBeVisible();
}

const select = (page: Page, id: string) =>
  page.evaluate((i) => {
    const w = window as unknown as { __nexmap: { getState(): { select(ids: string[]): void } } };
    w.__nexmap.getState().select([i]);
  }, id);

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Device configs' });
const preview = (page: Page) => page.getByLabel('Config preview');

test('the inspector opens the selected device, in its own syntax', { tag: '@desktop' }, async ({ page }) => {
  await openDesign(page);
  await select(page, 'cam');
  await expect(page.getByRole('button', { name: 'Config…' })).toHaveCount(0);
  await select(page, 'acc');
  await page.getByRole('button', { name: 'Config…' }).click();
  await expect(preview(page)).toContainText('set interfaces ge-0/0/0 description "to core-sw Gi1/0/1"');
  await dialog(page).getByLabel('Syntax').selectOption('cisco-ios');
  await expect(preview(page)).toContainText('hostname access-sw-1');
  await expect(dialog(page).getByRole('listitem').filter({ hasText: 'port name is not a Cisco IOS port' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
});

test('More and the palette open it; search and arrow keys pick a device', async ({ page }) => {
  await openDesign(page);
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menu').getByRole('button', { name: 'Device configs' }).click();
  await expect(dialog(page).getByRole('listbox', { name: 'Devices' }).getByRole('option')).toHaveCount(4);
  await dialog(page).getByLabel('Find a device').fill('app');
  await page.keyboard.press('ArrowDown');
  await expect(preview(page)).toContainText('- "10.0.10.20/24"');
  await page.keyboard.press('Escape');

  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('combobox', { name: 'Command' }).fill('device configs');
  await expect(page.getByRole('option', { name: /Device configs/ }).first()).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeVisible();
});

test('copies, downloads one, and zips the rest', { tag: '@desktop' }, async ({ page }) => {
  await allowClipboard(page);
  await openDesign(page);
  await select(page, 'core');
  await page.getByRole('button', { name: 'Config…' }).click();
  await dialog(page).getByRole('button', { name: 'Copy' }).click();
  await expect(dialog(page).getByRole('button', { name: 'Copied' })).toBeVisible();
  const text = await pasteElsewhere(page);
  expect(text).toContain('ip address 10.0.99.2 255.255.255.0');

  const one = page.waitForEvent('download');
  await dialog(page).getByRole('button', { name: 'Download', exact: true }).click();
  const file = await one;
  expect(file.suggestedFilename()).toBe('core-sw.cfg');
  expect(readFileSync((await file.path())!, 'utf8')).toBe(text);

  const all = page.waitForEvent('download');
  await dialog(page).getByRole('button', { name: 'Download all (3)' }).click();
  const zip = unzipSync(readFileSync((await (await all).path())!));
  expect(Object.keys(zip).sort()).toEqual(['access-sw-1.conf', 'app01.yaml', 'core-sw.cfg']);
  expect(strFromU8(zip['core-sw.cfg']!)).toBe(text);
});

test('fits a phone-width window', async ({ page }) => {
  await openDesign(page);
  await page.setViewportSize({ width: 390, height: 760 });
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('combobox', { name: 'Command' }).fill('device configs');
  await page.keyboard.press('Enter');
  for (const name of ['Copy', 'Download', 'Download all (3)']) {
    const box = (await dialog(page).getByRole('button', { name, exact: true }).boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    expect(box.y + box.height).toBeLessThanOrEqual(760);
  }
  expect((await preview(page).boundingBox())!.height).toBeGreaterThan(140);
});
