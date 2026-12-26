import { expect, test, type Page } from '@playwright/test';

/** What somebody meets who uses NexMap for the first time: nothing silent, nothing red without a reason. */
interface S {
  newProject(now: string): void;
  addRack(name: string): string;
  updateRack(id: string, before: object, after: object): void;
  mountNewDevice(type: string, fields: object, rackId: string, slot: object): string;
  connectRackCable(a: object, b: object, color: null): string | null;
  rackCablesAll(): unknown[];
  insertTemplate(key: string): void;
  runValidation(): void;
}
const run = <T,>(page: Page, f: (s: S) => T) =>
  page.evaluate((src) => new Function('s', `return (${src})(s)`)((window as unknown as { __nexmap: { getState(): S } }).__nexmap.getState()), f.toString()) as Promise<T>;

/** A switch, a server with a card on its back that a cable from the front goes to, and a firewall without ports. */
async function rack(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /Rack Designer/ }).first().click();
  await run(page, (s) => {
    s.newProject('2026-01-01T00:00:00.000Z');
    const id = s.addRack('Rack A');
    s.updateRack(id, {}, { ruHeight: 8 });
    const put = (type: string, ru: number, fields: object) =>
      s.mountNewDevice(type, fields, id, { ru, ruSpan: 1, mount: 'rack', side: 'front', bay: 'full', depth: 'full' });
    const sw = put('switch', 7, { name: 'sw-01', interfaces: [1, 2, 3, 4].map((n) => ({ id: `s${n}`, name: `Gi${n}`, kind: 'RJ45' })) });
    const srv = put('server', 5, {
      name: 'app-01',
      parts: [{ id: 'nic', kind: 'network-card', name: 'Slot 1', side: 'rear' }],
      interfaces: [1, 2].map((n) => ({ id: `n${n}`, name: `slot1-p${n}`, kind: 'RJ45', side: 'rear', partId: 'nic' })),
    });
    put('firewall', 3, { name: 'fw-01', interfaces: [] });
    s.connectRackCable({ deviceId: sw, ifaceId: 's1' }, { deviceId: srv, ifaceId: 'n1' }, null);
  });
}

test('the cable tool says when a device has no ports, and leads to where they are added', async ({ page }) => {
  await rack(page);
  await page.getByRole('button', { name: 'Single rack' }).click();
  await page.getByRole('button', { name: 'Cable', exact: true }).click();
  const canvas = page.getByTestId('rack-canvas');
  // From the switch to the firewall.
  await canvas.getByRole('button', { name: /^sw-01/ }).click();
  await canvas.getByRole('button', { name: /^fw-01/ }).click();
  await expect(page.getByText('fw-01 has no ports yet, so no cable can go in.').first()).toBeVisible();
  await page.getByRole('button', { name: 'Add ports…' }).click();
  await expect(page.getByRole('dialog', { name: /^Ports and parts · fw-01/ })).toBeVisible();
  await page.keyboard.press('Escape');
  // The other way round, too.
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'Cable', exact: true }).click();
  await canvas.getByRole('button', { name: /^fw-01/ }).click();
  await expect(page.getByText('fw-01 has no ports yet, so no cable can go in.').first()).toBeVisible();
  expect(await run(page, (s) => s.rackCablesAll().length)).toBe(1);
});

test('a cable from front to back is seen on both sides, and ends in a ring', async ({ page }) => {
  await rack(page);
  const ring = page.locator('[data-through]');
  await expect(page.locator('[data-cable-id]')).toHaveCount(1);
  await expect(ring).toHaveCount(0); // both faces are shown, and all of it with them
  await page.getByRole('button', { name: 'Hide rear' }).click();
  await expect(ring).toHaveCount(1);
  await page.getByRole('button', { name: 'Single rack' }).click();
  await expect(page.getByTestId('rack-canvas').locator('[data-cable-id] [data-through]')).toHaveCount(1);
  await page.getByRole('button', { name: /^Rear/ }).click();
  await expect(page.getByTestId('rack-canvas').locator('[data-cable-id] [data-through]')).toHaveCount(1);
});

test('a small network without backups is not called bad, and says what would help', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Network Designer/ }).first().click();
  await page.getByRole('button', { name: /^Advanced home lab/ }).click();
  await page.locator('g[data-id]').first().waitFor();
  await page.getByRole('button', { name: /^Health/ }).click();
  await expect(page.getByText(/Topology soundness: (No backup|Sound)\./)).toBeVisible();
  await expect(page.getByText('WARN', { exact: true })).toHaveCount(0);
  await expect(page.getByText('ADVICE', { exact: true }).first()).toBeVisible();
  const before = await page.getByText('ADVICE', { exact: true }).count();
  expect(before).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Add a backup' }).first().click();
  await expect.poll(() => page.getByText('ADVICE', { exact: true }).count()).toBeLessThan(before);
});

test('the line at the bottom stays one line on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await rack(page);
  const heights = await page.locator('footer > span').evaluateAll((all) => all.map((el) => el.getBoundingClientRect().height));
  for (const h of heights) expect(h).toBeLessThan(24);
});
