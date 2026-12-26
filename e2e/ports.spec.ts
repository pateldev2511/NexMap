import { expect, test, type Page } from '@playwright/test';

/**
 * Ports, parts and cables as a person meets them: join ports that need something in between,
 * compose the back of a server, tell cables apart, and see what a power supply carries. At full
 * speed and on a slow machine, by mouse, by keyboard and on a phone.
 */
interface Port { id: string; name: string; kind?: string; module?: string; side?: string }
interface S {
  newProject(now: string): void;
  addRack(name: string): string;
  updateRack(id: string, before: object, after: object): void;
  mountNewDevice(type: string, fields: object, rackId: string, slot: object): string;
  getDevice(id: string): { id: string; name: string; interfaces: Port[]; parts?: { id: string; kind: string; name?: string; x?: number }[]; powerFeed?: string } | undefined;
  devicesAll(): { id: string; name: string; model?: string }[];
  rackCablesAll(): { id: string; kind?: string; asIs?: boolean }[];
  joinChoices(): Record<string, string>;
  connectRackCable(a: object, b: object, color: null): string | null;
  select(ids: string[]): void;
  undo(): void;
}
const read = <T,>(page: Page, f: (s: S, a: string) => T, arg = '') =>
  page.evaluate(([src, a]) => new Function('s', 'a', `return (${src})(s, a)`)((window as unknown as { __nexmap: { getState(): S } }).__nexmap.getState(), a) as T, [f.toString(), arg] as const);

async function open(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('nexmap.mode', 'rack');
    localStorage.setItem('nexmap.lastVersion', '999.0.0'); // no notes about an update
  });
  await page.goto('/');
  await page.waitForFunction(() => '__nexmap' in window);
  return page.evaluate(() => {
    const s = (window as unknown as { __nexmap: { getState(): S } }).__nexmap.getState();
    s.newProject('2026-01-01T00:00:00.000Z');
    const rack = s.addRack('Rack A');
    s.updateRack(rack, {}, { ruHeight: 8 });
    const put = (type: string, name: string, ru: number, ports: [string, string][]) =>
      s.mountNewDevice(type, { name, interfaces: ports.map(([n, kind], i) => ({ id: `${name}-${i}`, name: n, kind })) }, rack, { ru, ruSpan: 1, mount: 'rack', side: 'front', bay: 'full', depth: 'full' });
    return {
      sw: put('switch', 'sw-01', 6, [...Array.from({ length: 6 }, (_, i): [string, string] => [`Gi1/0/${i + 1}`, 'RJ45']), ['Te1/1/1', 'SFP+'], ['Te1/1/2', 'SFP+'], ['Te1/1/3', 'SFP+'], ['Te1/1/4', 'SFP+']]),
      srv: put('server', 'web-01', 3, [['eth0', 'RJ45'], ['eth1', 'RJ45'], ['eth2', 'RJ45'], ['eth3', 'RJ45']]),
    };
  });
}
const single = async (page: Page) => {
  await page.getByRole('button', { name: 'Single rack' }).click();
  await expect(page.getByTestId('rack-canvas')).toBeVisible();
};
/** The middle of a port, once the drawing stands still. */
async function at(page: Page, id: string) {
  const port = page.locator(`[data-port$=":${id}"]`).first();
  await expect(port).toBeAttached();
  let last = await port.boundingBox();
  await expect.poll(async () => {
    const now = await port.boundingBox();
    const same = !!now && !!last && Math.abs(now.x - last.x) + Math.abs(now.y - last.y) < 0.5;
    last = now;
    return same;
  }).toBe(true);
  return { x: last!.x + last!.width / 2, y: last!.y + last!.height / 2 };
}
async function pull(page: Page, from: string, to: string) {
  const [a, b] = [await at(page, from), await at(page, to)];
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
}
const window_ = (page: Page) => page.getByTestId('join-window');

for (const [speed, rate] of [['at full speed', 1], ['on a machine 8 times slower', 8]] as const)
  test.describe(speed, () => {
    test.beforeEach(async ({ page, browserName }) => {
      if (rate === 1) return;
      test.skip(browserName !== 'chromium', 'only Chromium can be slowed down');
      test.setTimeout(120_000);
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    });

    test('an SFP port and an RJ45 port: a module goes in between, and one undo takes both back', async ({ page }) => {
      const { sw } = await open(page);
      await single(page);
      await pull(page, 'sw-01-6', 'web-01-0');
      await expect(page.getByRole('dialog', { name: 'What goes in between?' })).toBeVisible();
      await expect(window_(page)).toContainText('An SFP port is empty until a module is in it');
      await expect(window_(page).getByRole('button').first()).toBeFocused();
      expect(await read(page, (s) => s.rackCablesAll().length)).toBe(0);
      await window_(page).getByRole('button', { name: /^Copper module, 1G/ }).click();
      await expect(window_(page)).toHaveCount(0);
      expect(await read(page, (s, a) => s.getDevice(a)!.interfaces[6]!.module, sw)).toBe('1000base-t');
      await expect(page.locator('[data-cable-family="copper"]')).toHaveCount(1);
      await page.keyboard.press('ControlOrMeta+z');
      expect(await read(page, (s, a) => [s.rackCablesAll().length, s.getDevice(a)!.interfaces[6]!.module ?? null], sw)).toEqual([0, null]);
    });

    test('by keyboard: arrows choose, Escape makes nothing', async ({ page }) => {
      await open(page);
      await single(page);
      await pull(page, 'sw-01-6', 'web-01-0');
      await expect(window_(page).getByRole('button').first()).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(window_(page)).toHaveCount(0);
      expect(await read(page, (s) => s.rackCablesAll().length)).toBe(0);
      await pull(page, 'sw-01-6', 'web-01-0');
      await expect(window_(page).getByRole('button').first()).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await expect.poll(() => read(page, (s) => s.devicesAll().map((d) => d.name))).toContain('Media converter');
      expect(await read(page, (s) => s.rackCablesAll().length)).toBe(2);
    });

    test('an answer is kept for the design, used for the rest, and taken back', async ({ page }) => {
      await open(page);
      await single(page);
      await pull(page, 'sw-01-6', 'web-01-0');
      await window_(page).getByRole('checkbox').check();
      await window_(page).getByRole('button', { name: /^Copper module, 1G/ }).click();
      await page.getByRole('button', { name: /^Fill 3 more/ }).click();
      await expect.poll(() => read(page, (s) => s.rackCablesAll().length)).toBe(4);
      await expect(window_(page)).toHaveCount(0);
      await page.getByRole('button', { name: /^Cables/, exact: false }).filter({ hasNotText: 'ports' }).first().click();
      await page.getByRole('button', { name: 'Ask again' }).click();
      expect(await read(page, (s) => s.joinChoices())).toEqual({});
    });

    test('many cables at once are asked about once, with their number', async ({ page }) => {
      await open(page);
      await single(page);
      await pull(page, 'sw-01-6', 'web-01-0');
      await window_(page).getByRole('button', { name: /^Copper module, 10G/ }).click();
      await page.getByRole('button', { name: /^Fill 3 more/ }).click();
      await expect(window_(page)).toContainText('3 cables need something in between');
      await window_(page).getByRole('button', { name: /^Copper module, 1G/ }).click();
      await expect.poll(() => read(page, (s) => s.rackCablesAll().length)).toBe(4);
    });

    test('joined as it is, then put right from the list', async ({ page }) => {
      await open(page);
      await single(page);
      await pull(page, 'sw-01-6', 'web-01-0');
      await window_(page).getByRole('button', { name: 'Connect as it is' }).click();
      await expect.poll(() => read(page, (s) => s.rackCablesAll()[0]?.asIs)).toBe(true);
      await page.getByRole('button', { name: 'Put right…' }).last().click();
      await window_(page).getByRole('button', { name: /^Copper module, 1G/ }).click();
      await expect.poll(() => read(page, (s) => s.rackCablesAll()[0]?.asIs ?? null)).toBeNull();
      await expect(page.getByRole('button', { name: 'Put right…' })).toHaveCount(0);
    });

    test('compose a server: a layout, two supplies, a card out and in, a part dragged @desktop', async ({ page }) => {
      const { srv } = await open(page);
      await read(page, (s, a) => s.select([a]), srv);
      await page.getByRole('button', { name: /^hardware$/i }).click();
      await page.getByRole('button', { name: 'Ports and parts…' }).click();
      const editor = page.getByRole('dialog', { name: 'Ports and parts · web-01' });
      await editor.getByRole('button', { name: 'Layouts', exact: true }).click();
      await editor.locator('[data-layout="server-2u-2"]').click();
      await expect(editor.getByRole('button', { name: /^Back · 8/ })).toBeVisible();
      await editor.getByRole('button', { name: /^Back/ }).click();
      const kinds = () => read(page, (s, a) => s.getDevice(a)!.parts!.map((p) => p.kind), srv);
      expect((await kinds()).filter((k) => k === 'supply')).toHaveLength(2);
      expect(await read(page, (s, a) => s.getDevice(a)!.powerFeed, srv)).toBe('AB');

      await editor.getByRole('button', { name: 'Parts', exact: true }).click();
      await editor.getByRole('button', { name: /^Slot 1/ }).click();
      await editor.getByRole('button', { name: 'Take out' }).click();
      await expect.poll(kinds).not.toContain('network-card');
      await editor.getByRole('combobox', { name: 'Add a part' }).selectOption('nic-4-rj45');
      await expect.poll(() => read(page, (s, a) => s.getDevice(a)!.interfaces.filter((i) => i.name.startsWith('slot1')).length, srv)).toBe(4);

      const part = editor.locator('[data-part] > rect').last();
      const box = (await part.boundingBox())!;
      await page.mouse.move(box.x + box.width - 8, box.y + 6);
      await page.mouse.down();
      await page.mouse.move(box.x - 60, box.y + 5, { steps: 6 });
      await page.mouse.up();
      await expect.poll(() => read(page, (s, a) => s.getDevice(a)!.parts!.some((p) => p.x !== undefined), srv)).toBe(true);
      await editor.getByRole('button', { name: 'Undo' }).click();
      await expect.poll(() => read(page, (s, a) => s.getDevice(a)!.parts!.some((p) => p.x !== undefined), srv)).toBe(false);
    });

    test('a cabled port is only removed after a yes', async ({ page }) => {
      const { srv } = await open(page);
      await read(page, (s) => s.connectRackCable({ deviceId: s.devicesAll()[0]!.id, ifaceId: 'sw-01-0' }, { deviceId: s.devicesAll()[1]!.id, ifaceId: 'web-01-3' }, null));
      await page.evaluate((id) => (window as unknown as { __nexmap: { getState(): S } }).__nexmap.getState().select([id]), srv);
      if (await page.getByRole('button', { name: 'Inspect', exact: true }).isVisible()) await page.getByRole('button', { name: 'Inspect', exact: true }).click();
      await page.getByRole('button', { name: /^hardware$/i }).click();
      await page.getByRole('button', { name: 'Ports and parts…' }).click();
      const editor = page.getByRole('dialog', { name: 'Ports and parts · web-01' });
      await editor.getByRole('button', { name: /^Ports/ }).last().click();
      await editor.getByRole('button', { name: 'Delete eth3' }).click();
      await expect(editor.getByRole('alertdialog')).toContainText('eth3 is in use');
      await editor.getByRole('button', { name: 'Keep everything' }).click();
      expect(await read(page, (s) => s.rackCablesAll().length)).toBe(1);
      await editor.getByRole('button', { name: 'Delete eth3' }).click();
      await editor.getByRole('button', { name: /^Do it/ }).click();
      await expect.poll(() => read(page, (s) => s.rackCablesAll().length)).toBe(0);
    });
  });

test('kinds of cable are dimmed, hidden and shown, and coloured by kind', async ({ page }) => {
  await open(page);
  await read(page, (s) => {
    const [sw, srv] = s.devicesAll();
    s.connectRackCable({ deviceId: sw!.id, ifaceId: 'sw-01-0' }, { deviceId: srv!.id, ifaceId: 'web-01-0' }, null);
    s.connectRackCable({ deviceId: sw!.id, ifaceId: 'sw-01-6' }, { deviceId: sw!.id, ifaceId: 'sw-01-7' }, null);
  });
  await single(page);
  const dac = page.locator('[data-cable-id][data-cable-family="dac"]');
  await expect(dac).toHaveCount(1);
  const toggle = page.getByRole('button', { name: 'Cables', exact: true });
  const item = page.getByRole('button', { name: /^DAC, 1, / });
  if (!(await item.isVisible())) await toggle.click();
  await item.click();
  await expect(page.getByRole('button', { name: 'DAC, 1, dimmed' })).toBeVisible();
  await item.click();
  await expect(dac).toHaveCount(0);
  await expect(page.locator('[data-cable-family="copper"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Show all', exact: true }).click();
  await expect(dac).toHaveCount(1);
  await page.getByRole('checkbox', { name: 'Colour by kind' }).check();
  expect(await read(page, (s) => s.rackCablesAll().every((c) => c.kind === undefined))).toBe(true);
});

test('the back of a rack is cabled like the front', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const s = (window as unknown as { __nexmap: { getState(): S } }).__nexmap.getState();
    const rack = (s as unknown as { racksAll(): { id: string }[] }).racksAll()[0]!.id;
    for (const [name, ru] of [['nas-01', 1], ['nas-02', 8]] as const)
      s.mountNewDevice('nas', { name, interfaces: [{ id: `${name}-m`, name: 'LAN 1', kind: 'RJ45', side: 'rear', partId: 'p' }], parts: [{ id: 'p', kind: 'ports', name: 'LAN', side: 'rear' }] }, rack, { ru, ruSpan: 1, mount: 'rack', side: 'front', bay: 'full', depth: 'full' });
  });
  await single(page);
  await page.getByRole('button', { name: /^Rear/ }).click();
  await pull(page, 'nas-01-m', 'nas-02-m');
  await expect.poll(() => read(page, (s) => s.rackCablesAll().length)).toBe(1);
});

test('on a phone, a second tap opens a sheet and chooses nothing by itself', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await context.newPage();
  await open(page);
  await single(page);
  const [a, b] = [await at(page, 'sw-01-6'), await at(page, 'web-01-0')];
  await page.touchscreen.tap(a.x, a.y);
  await page.touchscreen.tap(b.x, b.y);
  await expect(window_(page)).toBeVisible();
  await page.waitForTimeout(500);
  expect(await read(page, (s) => s.rackCablesAll().length)).toBe(0);
  const sheet = (await window_(page).getByRole('button', { name: 'Cancel' }).boundingBox())!;
  expect(sheet.y + sheet.height).toBeLessThanOrEqual(844);
  expect(sheet.height).toBeGreaterThanOrEqual(44);
  await window_(page).getByRole('button', { name: /^Copper module, 1G/ }).tap();
  await expect.poll(() => read(page, (s) => s.rackCablesAll().length)).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await context.close();
});
