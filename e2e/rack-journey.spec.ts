import { expect, test, type Page } from '@playwright/test';

/**
 * Someone who only wants a rack never meets the network diagram: from the launch screen
 * through New, saving, opening and recovering to exporting. And adding a diagram later is one
 * step, which then joins the two as before.
 */
interface Store {
  devicesAll(): { x: number; rackId?: string }[];
  racksAll(): { name: string; ruHeight: number }[];
  linksAll(): unknown[];
  projectName: string;
}
type Win = { __nexmap: { getState(): Store }; __disk?: Record<string, string> };

const state = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as Win).__nexmap.getState();
    return {
      name: s.projectName,
      racks: s.racksAll().map((r) => r.ruHeight),
      drawn: s.devicesAll().filter((d) => d.x > -9000).length,
      gear: s.devicesAll().length,
    };
  });
const inRack = (page: Page) => expect(page.getByRole('button', { name: '+ Rack' })).toBeVisible();
const inNetwork = (page: Page) => expect(page.getByPlaceholder('Search components')).toBeVisible();
const newWindow = (page: Page) => page.getByRole('dialog', { name: 'Start a new project' });
const autosaved = (page: Page) => expect(page.getByText(/^Autosaved /)).toBeVisible();

/** Nothing on screen may talk about a network diagram, except the one way to add one. */
async function noNetwork(page: Page) {
  await expect(page.getByPlaceholder('Search components')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Rack gear' })).toHaveCount(0);
  await expect(page.getByText(/not on this diagram|not on the diagram|logical connections|designed link/)).toHaveCount(0);
}

test.use({ viewport: { width: 1680, height: 900 } });

test('a ready-made rack from the launch screen opens as racks, and so it stays', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Start from a template/ }).click();
  await page.getByRole('button', { name: /^Home media \+ NAS/ }).click();
  await inRack(page);
  await noNetwork(page);
  expect(await state(page)).toMatchObject({ name: 'Home media + NAS (12U)', racks: [12], drawn: 0 });
  await expect(page.getByRole('button', { name: 'Switch designer: Add a network diagram' })).toBeVisible();

  // Closed and opened again: recovered into the Rack Designer, even from the other one.
  await autosaved(page);
  await page.evaluate(() => localStorage.setItem('nexmap.mode', 'network'));
  await page.reload();
  await page.getByRole('button', { name: 'Recover', exact: true }).click();
  await inRack(page);
  await noNetwork(page);
});

test('New asks: racks give an empty rack of a size, both gives one project with a diagram', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Rack Designer/ }).click();
  await page.getByRole('button', { name: '+ New rack' }).click();
  await inRack(page);

  // Cancelling keeps what is open.
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await expect(newWindow(page).getByRole('radio', { name: /^Racks/ })).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(newWindow(page)).toHaveCount(0);
  expect((await state(page)).racks).toEqual([42]);

  // Unsaved work is asked about only once something is picked.
  await page.keyboard.press('Alt+n');
  await newWindow(page).getByRole('button', { name: /^6U · 19" wall-mount/ }).click();
  const unsaved = page.getByRole('alertdialog', { name: 'Unsaved changes' });
  await unsaved.getByRole('button', { name: 'Cancel' }).click();
  expect((await state(page)).racks).toEqual([42]);
  await newWindow(page).getByRole('button', { name: /^6U · 19" wall-mount/ }).click();
  await unsaved.getByRole('button', { name: 'Discard changes' }).click();
  await inRack(page);
  await noNetwork(page);
  expect(await state(page)).toMatchObject({ racks: [6], gear: 0 });

  await page.getByRole('button', { name: 'New', exact: true }).click();
  await newWindow(page).getByRole('radio', { name: /^Both/ }).click();
  await newWindow(page).getByRole('button', { name: /^Home media/ }).click();
  await inNetwork(page);
  const both = await state(page);
  expect(both.racks).toEqual([12]);
  expect(both.drawn).toBeGreaterThan(3);
  await expect(page.getByRole('region', { name: 'Rack gear' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Switch designer' }).click();
  await inRack(page);
});

test('adding a diagram to racks is one step, with a choice; the project then opens where it was left', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Rack Designer/ }).click();
  await page.getByText('Home media + NAS (12U)').click();
  await page.getByRole('button', { name: 'Switch designer: Add a network diagram' }).click();
  await inNetwork(page);
  const offer = page.getByRole('region', { name: 'Rack gear' });
  await offer.getByRole('button', { name: 'Start with an empty diagram' }).click();
  await expect(offer).toHaveCount(0);
  expect((await state(page)).drawn).toBe(0);
  await autosaved(page);
  await page.reload();
  await page.getByRole('button', { name: 'Recover', exact: true }).click();
  await inNetwork(page); // last used
});

test('a file opens in the designer it is about', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { showOpenFilePicker?: unknown }).showOpenFilePicker = undefined;
  });
  const NOW = '2026-01-01T00:00:00.000Z';
  const file = (id: string, over: object) => ({
    name: `${id}.nexmap`,
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        schemaVersion: 7,
        project: { id, name: id, createdAt: NOW, updatedAt: NOW, description: '', units: 'px' },
        layers: [{ id: 'L', name: 'Default', visible: true, locked: false, order: 0 }],
        devices: [], links: [], objects: [], vlans: [], subnets: [], racks: [], rackCables: [], views: [],
        invariants: [], customRules: [], interfaces: [], assets: [], customFields: [],
        ...over,
      }),
    ),
  });
  const open = async (f: ReturnType<typeof file>) => {
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: /^Open( a \.nexmap file)?$/ }).click();
    await (await chooser).setFiles(f);
    await expect(page.getByLabel('Project name')).toHaveValue(f.name.replace('.nexmap', ''));
  };
  const racks = file('only-racks', { racks: [{ id: 'r', name: 'MDF', ruHeight: 24 }] });
  const net = file('only-network', {
    devices: [{ id: 'd', kind: 'device', type: 'router', name: 'R1', x: 200, y: 200, width: 56, height: 40, layerId: 'L', interfaces: [] }],
  });
  await page.goto('/');
  await open(net);
  await inNetwork(page);
  await open(racks);
  await inRack(page);
  await open(net);
  await inNetwork(page);
  // Looked at as racks once: that is where it opens next time.
  await page.getByRole('button', { name: 'Switch designer' }).click();
  await expect(page.getByText('No racks yet')).toBeVisible();
  await open(racks);
  await open(net);
  await expect(page.getByText('No racks yet')).toBeVisible();
});

test('menus, command palette and shortcuts of a rack project offer nothing about a diagram', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Rack Designer/ }).click();
  await page.getByText('Home lab (6U)').click();
  await page.getByRole('button', { name: 'More actions' }).click();
  const menu = page.getByRole('menu');
  await expect(menu.getByText('Add a network diagram')).toBeVisible();
  await expect(menu.getByText(/Device configs|Subnet|Topology|Presentation/)).toHaveCount(0);
  await expect(menu.getByText('Compare versions')).toBeVisible();
  await page.keyboard.press('Escape');

  await page.keyboard.press('ControlOrMeta+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  await expect(palette.getByRole('option', { name: /Add a network diagram/ })).toBeVisible();
  await expect(palette.getByRole('option', { name: /Device configs|subnet|VLAN|Declare rule|topology/i })).toHaveCount(0);
  await palette.getByRole('combobox').fill('every camera lives in CCTV');
  await expect(palette.getByRole('option')).toHaveCount(0);
  await page.keyboard.press('Escape');

  await page.keyboard.press('?');
  const keys = page.getByRole('dialog', { name: /Keyboard shortcuts/ });
  await expect(keys.getByText('Cable tool')).toBeVisible();
  await expect(keys.getByText(/Connect tool|Lasso|Text note tool/)).toHaveCount(0);
});

test('on a phone: launch screen to a finished rack without a sideways scroll', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: /Rack Designer/ }).click();
  await page.getByRole('button', { name: '+ New rack' }).click();
  await page.getByRole('button', { name: 'New', exact: true }).click();
  const box = (await newWindow(page).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(await newWindow(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  await newWindow(page).getByRole('button', { name: /^Home lab \(6U\)/ }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Discard changes' }).click();
  await noNetwork(page);
  expect((await state(page)).racks).toEqual([6]);
});
