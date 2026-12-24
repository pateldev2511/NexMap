import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

/**
 * Several VLANs from a firewall to a switch, through the real UI: pick them, draw a line for
 * each, read which is which on the canvas in 2D and 3D, and find the same in the export.
 */

interface Store {
  addDeviceAt(type: string, x: number, y: number): string;
  updateDevice(id: string, before: object, after: object): void;
  connect(a: string, b: string): string | null;
  addVlan(id: number, name: string): string;
  getLink(id: string): { vlan?: string; mode?: string; splitVlans?: boolean; routing?: string };
  linksAll(): { id: string; routing?: string }[];
  clearSelection(): void;
  undo(): void;
}
type Win = { __nexmap: { getState(): Store } };

test.use({ viewport: { width: 1440, height: 900 } });

async function firewallAndSwitch(page: Page): Promise<string> {
  await page.goto('/');
  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: /Blank project/ }).click();
  const id = await page.evaluate(() => {
    const s = (window as unknown as Win).__nexmap.getState();
    const fw = s.addDeviceAt('firewall', 400, 120);
    const sw = s.addDeviceAt('switch', 400, 480);
    const pc = s.addDeviceAt('end-user', 700, 480);
    s.updateDevice(fw, {}, { name: 'FW-1' });
    s.updateDevice(sw, {}, { name: 'SW-1' });
    s.addVlan(10, 'Users');
    s.addVlan(20, 'Voice');
    const link = s.connect(fw, sw)!;
    s.connect(sw, pc);
    s.clearSelection();
    return link;
  });
  await page.getByRole('button', { name: 'Fit to screen' }).click();
  return id;
}

const link = (page: Page, id: string) =>
  page.evaluate((i) => (window as unknown as Win).__nexmap.getState().getLink(i), id);
const strands = (page: Page, id: string) => page.locator(`[data-link="${id}"] [data-strand]`);
const labels = (page: Page, id: string) => page.locator(`[data-link-label="${id}"]`);

/** A point on the cable, away from the handles at its middle and ends. */
async function onCable(page: Page, id: string) {
  await page.waitForTimeout(250); // the view settles after a fit
  return strands(page, id)
    .first()
    .evaluate((el) => {
      const path = el as SVGPathElement;
      const p = path.getPointAtLength(path.getTotalLength() * 0.3).matrixTransform(path.getScreenCTM()!);
      return { x: p.x, y: p.y };
    });
}

/** Labels must never sit on one another. */
async function expectApart(page: Page, id: string) {
  const boxes = await labels(page, id).evaluateAll((els) =>
    els.map((e) => e.querySelector('rect')!.getBoundingClientRect()).map((r) => [r.left, r.top, r.right, r.bottom] as const),
  );
  for (const [i, a] of boxes.entries())
    for (const b of boxes.slice(i + 1))
      expect(a[0] < b[2] - 0.5 && b[0] < a[2] - 0.5 && a[1] < b[3] - 0.5 && b[1] < a[3] - 0.5).toBe(false);
}

test('one connection carries several VLANs, each a labelled line on screen and in print', async ({ page }) => {
  const id = await firewallAndSwitch(page);
  const at = await onCable(page, id);
  await page.mouse.click(at.x, at.y);

  const vlans = page.getByRole('group', { name: 'VLANs carried' });
  await vlans.getByRole('button', { name: /10\s*Users/ }).click();
  await vlans.getByRole('button', { name: /20\s*Voice/ }).click();
  await page.getByLabel('Add a VLAN to this connection').fill('40 Servers');
  await page.keyboard.press('Enter');
  expect(await link(page, id)).toMatchObject({ vlan: '10,20,40', mode: 'trunk' });
  await expect(strands(page, id)).toHaveCount(1);
  await expect(labels(page, id)).toContainText('10 Users');

  await page.getByLabel(/One line per VLAN/).check();
  await expect(strands(page, id)).toHaveCount(3);
  for (const name of ['VLAN 10 Users', 'VLAN 20 Voice', 'VLAN 40 Servers'])
    await expect(labels(page, id).filter({ hasText: name })).toHaveCount(1);
  await expectApart(page, id);

  await page.evaluate(() => (window as unknown as Win).__nexmap.getState().clearSelection());
  await page.getByRole('button', { name: /isometric/i }).first().click();
  await expect(strands(page, id)).toHaveCount(3);
  await expect(labels(page, id)).toHaveCount(3);
  await expectApart(page, id);

  await page.getByRole('button', { name: 'Export', exact: true }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('SVG', { exact: true }).first().click();
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: /^(Export|Download)/ }).last().click(),
  ]);
  const svg = readFileSync(await file.path(), 'utf8');
  for (const t of ['VLAN 10 Users', 'VLAN 20 Voice', 'VLAN 40 Servers']) expect(svg).toContain(`>${t}<`);
});

test('right-click a connection to change how it is drawn, for one or for all', async ({ page }) => {
  const id = await firewallAndSwitch(page);
  const at = await onCable(page, id);
  const pick = (name: RegExp) => page.locator('button, [role=menuitem]').filter({ hasText: name }).last().click();
  await page.mouse.click(at.x, at.y, { button: 'right' });
  await pick(/^Curved$/);
  expect((await link(page, id)).routing).toBe('curved');

  await page.mouse.click(at.x, at.y, { button: 'right' });
  await pick(/^Use this look for all/);
  const curved = () =>
    page.evaluate(
      () => (window as unknown as Win).__nexmap.getState().linksAll().filter((l) => l.routing === 'curved').length,
    );
  expect(await curved()).toBe(2);
  await page.evaluate(() => (window as unknown as Win).__nexmap.getState().undo());
  expect(await curved()).toBe(1);
});
