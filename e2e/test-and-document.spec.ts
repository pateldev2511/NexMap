import { test, expect, type Page } from '@playwright/test';

/**
 * The "test it and document it" features, end to end through the real UI:
 * path check, subnet calculator, compare with another version, and the
 * documentation export.
 */

interface Dev {
  id: string;
  name: string;
  type: string;
  managementIp?: string;
}
interface Store {
  addDeviceAt(type: string, x: number, y: number): string;
  getDevice(id: string): Dev;
  updateDevice(id: string, before: Partial<Dev>, after: Partial<Dev>): void;
  connect(a: string, b: string): string | null;
  addSubnet(cidr: string): string;
  subnetsAll(): { name?: string; cidr: string }[];
  devicesAll(): Dev[];
  getDocument(): unknown;
  undo(): void;
}
type Win = { __nexmap: { getState(): Store } };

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

async function openBlankNetwork(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: /Blank project/ }).click();
}

/** PC (10.0.1.10) — Switch — Router — Server (10.0.2.10), two subnets, no gateways. */
async function seedTwoSubnets(page: Page, withRouter: boolean) {
  await page.evaluate((routed) => {
    const st = (window as unknown as Win).__nexmap.getState();
    const dev = (type: string, x: number, name: string, ip?: string) => {
      const id = st.addDeviceAt(type, x, 200);
      const d = st.getDevice(id);
      st.updateDevice(id, { name: d.name, managementIp: d.managementIp }, { name, managementIp: ip });
      return id;
    };
    const pc = dev('end-user', 100, 'Front desk PC', '10.0.1.10');
    const sw = dev('switch', 300, 'Access switch');
    const mid = dev(routed ? 'router' : 'switch', 500, routed ? 'Edge router' : 'Core switch');
    const srv = dev('server', 700, 'File server', '10.0.2.10');
    st.connect(pc, sw);
    st.connect(sw, mid);
    st.connect(mid, srv);
    st.addSubnet('10.0.1.0/24');
    st.addSubnet('10.0.2.0/24');
  }, withRouter);
}

async function pick(page: Page, label: 'From' | 'To', text: string) {
  const box = page.getByRole('combobox', { name: `${label} device` });
  await box.fill(text);
  await page.getByRole('option', { name: new RegExp(text) }).first().click();
}

test('path check: blocked without a router, routed through one once it exists', async ({ page }) => {
  await openBlankNetwork(page);
  await seedTwoSubnets(page, false);
  await page.getByRole('button', { name: /^Path check/ }).click();
  await pick(page, 'From', 'Front desk PC');
  await pick(page, 'To', 'File server');

  const panel = page.getByTestId('reach-panel');
  await expect(panel.getByText('Blocked', { exact: false }).first()).toBeVisible();
  await expect(panel).toContainText(/router/i);

  // Swap the middle switch for a router: the same question now has a route.
  await page.evaluate(() => {
    const st = (window as unknown as Win).__nexmap.getState();
    const core = st.devicesAll().find((d) => d.name === 'Core switch')!;
    st.updateDevice(core.id, { type: core.type, name: core.name }, { type: 'router', name: 'Edge router' });
  });
  await expect(panel.getByText('Blocked', { exact: false })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: /Edge router/ }).first()).toBeVisible();
  await expect(panel).toContainText('Design check only');
});

test('subnet calculator: a VLSM plan lands in the IP plan as one undo step', async ({ page }) => {
  await openBlankNetwork(page);
  await page.getByRole('button', { name: /^IP Plan/ }).click();
  await page.getByRole('button', { name: 'Subnet calculator' }).click();

  const dialog = page.getByRole('dialog', { name: 'Subnet calculator' });
  await expect(dialog.getByText('192.168.1.254')).toBeVisible();
  await dialog.getByRole('tab', { name: /Plan/ }).click();
  await expect(dialog.getByText('192.168.1.0/25')).toBeVisible();
  await expect(dialog.getByText('192.168.1.128/26')).toBeVisible();
  await dialog.getByRole('button', { name: /Add 2 subnets to IP plan/ }).click();
  await expect(dialog).toBeHidden();

  const read = () =>
    page.evaluate(() =>
      (window as unknown as Win).__nexmap
        .getState()
        .subnetsAll()
        .map((s) => `${s.name}=${s.cidr}`),
    );
  expect(await read()).toEqual(['Staff=192.168.1.0/25', 'Guests=192.168.1.128/26']);
  await page.evaluate(() => (window as unknown as Win).__nexmap.getState().undo());
  expect(await read()).toEqual([]);
});

test('compare: an older copy shows what was added and changed', async ({ page }) => {
  await openBlankNetwork(page);
  await seedTwoSubnets(page, true);
  const older = await page.evaluate(() =>
    JSON.stringify((window as unknown as Win).__nexmap.getState().getDocument()),
  );
  await page.evaluate(() => {
    const st = (window as unknown as Win).__nexmap.getState();
    const srv = st.devicesAll().find((d) => d.name === 'File server')!;
    st.updateDevice(srv.id, { managementIp: srv.managementIp }, { managementIp: '10.0.2.99' });
    const id = st.addDeviceAt('printer', 900, 200);
    st.updateDevice(id, { name: st.getDevice(id).name }, { name: 'Lobby printer' });
  });

  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('combobox', { name: 'Command' }).fill('compare');
  await page.getByRole('option', { name: /Compare with another version/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Compare with another version' });
  await dialog
    .locator('input[type=file]')
    .setInputFiles({ name: 'older.nexmap', mimeType: 'application/json', buffer: Buffer.from(older) });

  await expect(dialog.getByText('1 device added, 1 changed')).toBeVisible();
  await expect(dialog.getByText('Lobby printer')).toBeVisible();
  await expect(dialog.getByText('10.0.2.99')).toBeVisible();

  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: /Save change log/ }).click();
  expect((await download).suggestedFilename()).toMatch(/-changes\.md$/);
});

test('documentation export: a self-contained page with the diagram and the tables', async ({ page }) => {
  await openBlankNetwork(page);
  await seedTwoSubnets(page, true);
  await page.keyboard.press('ControlOrMeta+e');
  const dialog = page.getByRole('dialog', { name: /Export/ });
  await dialog.getByRole('button', { name: 'Documentation (HTML)' }).click();
  await expect(dialog.getByText(/Device inventory/)).toBeVisible();

  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Export', exact: true }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/-documentation\.html$/);
  const stream = await file.createReadStream();
  const chunks: Buffer[] = [];
  for await (const c of stream) chunks.push(c as Buffer);
  const html = Buffer.concat(chunks).toString('utf8');
  expect(html).toContain('Front desk PC');
  expect(html).toContain('10.0.2.10');
  expect(html).toContain('<svg');
  expect(html).not.toMatch(/<script/i);
  expect(html).not.toMatch(/(src|href)="https?:/i);
});

test('import: pasted CDP output from two switches becomes one joined topology', async ({ page }) => {
  await openBlankNetwork(page);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: /Import/ });
  await dialog.getByRole('button', { name: /Paste command output/ }).click();
  await dialog.getByRole('textbox').fill(
    [
      'core-sw1#show cdp neighbors detail',
      '-------------------------',
      'Device ID: access-sw2',
      'Entry address(es):',
      '  IP address: 10.0.0.2',
      'Platform: cisco WS-C2960X-24TS-L,  Capabilities: Switch IGMP',
      'Interface: GigabitEthernet1/0/1,  Port ID (outgoing port): GigabitEthernet0/24',
      '',
      'access-sw2#show cdp neighbors detail',
      '-------------------------',
      'Device ID: core-sw1',
      'Entry address(es):',
      '  IP address: 10.0.0.1',
      'Platform: cisco WS-C3850-24T,  Capabilities: Router Switch IGMP',
      'Interface: GigabitEthernet0/24,  Port ID (outgoing port): GigabitEthernet1/0/1',
      '',
    ].join('\n'),
  );
  await expect(dialog.getByText(/Found:.*CDP/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Preview' }).click();
  await dialog.getByRole('button', { name: /^Import/ }).last().click();

  const model = await page.evaluate(() => {
    const st = (window as unknown as { __nexmap: { getState(): { devicesAll(): { name: string }[]; linksAll(): unknown[] } } })
      .__nexmap.getState();
    return { names: st.devicesAll().map((d) => d.name).sort(), links: st.linksAll().length };
  });
  // Each switch reported the other: two devices, and the link is drawn once.
  expect(model).toEqual({ names: ['access-sw2', 'core-sw1'], links: 1 });
});
