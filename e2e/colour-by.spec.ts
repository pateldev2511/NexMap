import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

/**
 * "Color by" views and the path check on the canvas, through the real UI: the legend
 * filters, Escape clears, edits show up, exports carry the legend, and a path's ends can
 * be picked by clicking devices.
 */

interface Store {
  addDeviceAt(type: string, x: number, y: number): string;
  updateDevice(id: string, before: object, after: object): void;
  connect(a: string, b: string): string | null;
  updateLink(id: string, before: object, after: object): void;
  addSubnet(cidr: string): string;
  updateSubnet(id: string, before: object, after: object): void;
  addVlan(id: number, name: string): string;
  clearSelection(): void;
  setProjection(p: string): void;
  devicesAll(): { id: string; name: string }[];
  selection: Set<string>;
}
type Win = { __nexmap: { getState(): Store } };

test.use({ viewport: { width: 1440, height: 900 } });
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

/** Two floors of a small office: three VLANs, a trunk, and a printer with no address. */
async function office(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: /Blank project/ }).click();
  await page.evaluate(() => {
    const st = (window as unknown as Win).__nexmap.getState();
    const dev = (type: string, name: string, x: number, y: number, managementIp?: string, vendor?: string) => {
      const id = st.addDeviceAt(type, x, y);
      st.updateDevice(id, {}, { name, managementIp, vendor });
      return id;
    };
    for (const [cidr, vlanId, name] of [
      ['10.0.10.0/24', 10, 'Staff'],
      ['10.0.20.0/24', 20, 'Voice'],
      ['10.0.30.0/24', 30, 'Cameras'],
    ] as const) {
      st.updateSubnet(st.addSubnet(cidr), {}, { vlanId, name });
      st.addVlan(vlanId, name);
    }
    const fw = dev('firewall', 'Firewall', 500, 60, '10.0.10.1', 'Fortinet');
    const core = dev('switch', 'Core switch', 500, 200, '10.0.10.2', 'Cisco');
    const access = dev('switch', 'Access switch', 760, 200, undefined, 'Cisco');
    const pc = dev('end-user', 'Front desk PC', 260, 360, '10.0.10.20', 'Dell');
    const srv = dev('server', 'File server', 420, 360, '10.0.10.30', 'Dell');
    const phone = dev('ip-phone', 'Desk phone', 580, 360, '10.0.20.20', 'cisco');
    const cam = dev('camera', 'Door camera', 760, 360, '10.0.30.20', 'Axis');
    dev('printer', 'Printer', 920, 360);
    st.connect(fw, core);
    st.updateLink(st.connect(core, access)!, {}, { mode: 'trunk', vlan: '20,30' });
    st.connect(core, pc);
    st.connect(core, srv);
    st.connect(core, phone);
    st.connect(access, cam);
    st.clearSelection();
  });
}

const node = (page: Page, name: string) => page.locator(`g[role="button"][aria-label^="${name}"]`);
const legend = (page: Page) => page.getByRole('region', { name: /^Color by/ });
const row = (page: Page, name: RegExp) => legend(page).getByRole('button', { name });
async function colourBy(page: Page, what: string) {
  await page.getByRole('button', { name: 'Color by', exact: true }).click();
  await page.getByRole('menuitemradio', { name: what, exact: true }).click();
}

test('color by VLAN: legend counts, isolate, multi-select, Escape', async ({ page }) => {
  await office(page);
  await colourBy(page, 'VLAN');
  await expect(row(page, /^VLAN 20 · Voice: 3 devices/)).toBeVisible();
  await expect(row(page, /^No VLAN recorded: 1 device$/)).toBeVisible();
  await expect(legend(page)).toContainText('are in more than one');

  // A trunk is in every VLAN it lists, and says so without colour.
  await expect(node(page, 'Core switch')).toHaveAttribute('aria-label', /VLAN 10 Staff, VLAN 20 Voice, VLAN 30 Cameras/);
  await expect(node(page, 'Door camera')).toContainText('VLAN 30');

  const dimmed = (name: string) =>
    node(page, name).evaluate((el) => Number(getComputedStyle(el).opacity) < 0.9);
  await row(page, /^VLAN 20/).hover();
  await expect.poll(() => dimmed('Door camera')).toBe(true);
  await page.mouse.move(20, 500);
  await expect.poll(() => dimmed('Door camera')).toBe(false);

  await row(page, /^VLAN 20/).click();
  await expect(row(page, /^VLAN 20/)).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => dimmed('Front desk PC')).toBe(true);
  expect(await dimmed('Desk phone')).toBe(false);
  await row(page, /^VLAN 10/).click();
  await page.mouse.move(20, 500);
  await expect.poll(() => dimmed('Front desk PC')).toBe(false);
  expect(await dimmed('Door camera')).toBe(true);
  await page.keyboard.press('Escape');
  await expect(row(page, /^VLAN 20/)).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => dimmed('Door camera')).toBe(false);

  // An edit joins the view by itself.
  await page.evaluate(() => {
    const st = (window as unknown as Win).__nexmap.getState();
    const p = st.devicesAll().find((d) => d.name === 'Printer')!;
    st.updateDevice(p.id, {}, { managementIp: '10.0.10.40' });
  });
  await expect(row(page, /^No VLAN recorded/)).toHaveCount(0);
});

test('the menu works from the keyboard and the command palette, and colours step aside for the stress-test', async ({
  page,
}) => {
  await office(page);
  await page.getByRole('button', { name: 'Color by', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitemradio', { name: 'Off' })).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('menuitemradio', { name: 'Kind of cable' })).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('menuitemradio', { name: 'Vendor' })).toBeFocused();
  await page.keyboard.press('Enter');
  // "Cisco" and "cisco" are one vendor.
  await expect(row(page, /^Cisco: 3 devices/)).toBeVisible();

  await page.keyboard.press('Control+k');
  await expect(page.getByRole('combobox', { name: /command/i })).toBeFocused();
  await page.keyboard.type('color by subnet');
  await page.keyboard.press('Enter');
  await expect(row(page, /^10\.0\.10\.0\/24 · Staff: 4 devices/)).toBeVisible();

  await page.getByRole('button', { name: 'Stress-test (Flow)' }).click();
  await expect(legend(page)).toHaveCount(0);
  await expect(page.locator('[data-groups]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(legend(page)).toBeVisible();
  await legend(page).getByRole('button', { name: 'Turn colors off' }).click();
  await expect(page.locator('[data-groups]')).toHaveCount(0);
});

test('exports carry the view and its legend, and can leave it out', async ({ page }) => {
  await office(page);
  await colourBy(page, 'VLAN');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Export' });
  await dialog.getByRole('button', { name: 'SVG', exact: true }).click();
  await expect(dialog.getByLabel('Color by')).toHaveValue('vlan');
  const save = async () => {
    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      dialog.getByRole('button', { name: 'Export', exact: true }).click(),
    ]);
    return readFileSync((await dl.path())!, 'utf8');
  };
  const svg = await save();
  expect(svg).toContain('data-legend="vlan"');
  expect(svg).toContain('No VLAN recorded');
  expect(svg.replace(/data:[^"]*/g, '')).not.toMatch(/NaN|undefined/);
  await dialog.getByLabel('Color by').selectOption('');
  expect(await save()).not.toContain('data-legend');
});

test('path check: pick both ends on the canvas and see the route drawn', async ({ page }) => {
  await office(page);
  await page.getByRole('button', { name: /^Path check/ }).click();
  await page.getByRole('button', { name: 'Fit to screen' }).click();
  await page.getByRole('button', { name: 'Pick on the canvas' }).click();
  const hint = page.getByRole('status').filter({ hasText: 'Click the device' });
  await expect(hint).toContainText('starts from');
  await node(page, 'Front desk PC').click();
  await expect(hint).toContainText('goes to');
  await node(page, 'Door camera').click();
  await expect(hint).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'From device' })).toHaveValue(/Front desk PC/);
  await expect(page.getByRole('combobox', { name: 'To device' })).toHaveValue(/Door camera/);
  await expect(page.getByTestId('path-route')).toBeVisible();
  await expect(page.getByTestId('path-stops').locator('text')).toHaveCount(5);
  // Two subnets: up to the firewall and back through the core switch.
  await expect(page.getByTestId('path-stops')).toContainText('2 · 4');
  // Picking never selected anything.
  expect(await page.evaluate(() => (window as unknown as Win).__nexmap.getState().selection.size)).toBe(0);

  await page.getByRole('button', { name: 'Pick To on the canvas' }).click();
  await page.keyboard.press('Escape');
  await expect(hint).toHaveCount(0);
  await page.getByRole('button', { name: /^Validation/ }).click();
  await expect(page.getByTestId('path-route')).toHaveCount(0);
});
