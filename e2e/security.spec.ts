import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

/**
 * A crafted .nexmap opened in a real browser, and what comes out of it opened by the
 * next person. The unit sweep (src/io/export/hostileFields.test.ts) covers every
 * field; this checks the path end to end: open, artwork, export, open the export.
 */
const NOW = '2026-01-01T00:00:00.000Z';
const EVIL = '"/><script>window.__pwned = 1</script><image href="https://evil.example/x.png" onerror="window.__pwned = 1"/>';

function crafted(over: Record<string, unknown> = {}): string {
  const dev = (id: string, more: object) => ({
    id, kind: 'device', type: 'switch', name: id, x: 200, y: 200, width: 56, height: 40, layerId: 'L', interfaces: [], ...more,
  });
  return JSON.stringify({
    schemaVersion: 8, appVersion: '0.6.2',
    project: { id: 'p-crafted', name: EVIL, createdAt: NOW, updatedAt: NOW, description: EVIL, units: 'px' },
    layers: [{ id: 'L', name: 'Default', visible: true, locked: false, order: 0 }],
    devices: [
      dev(EVIL, { type: EVIL, name: EVIL, descriptionHtml: `<b>hi</b>${EVIL}<img src=x onerror="window.__pwned=1">`, status: EVIL }),
      dev('b', { type: 'constructor', x: 400, name: 'b', fill: 'url(https://evil.example/p.svg#a)' }),
      dev('c', { x: 600, rackId: 'r', ru: 3, ruSpan: 1e12, vendor: EVIL, model: '&'.repeat(200) }),
      dev('d', { x: 700, rackId: 'r', ru: 1e300, vendor: { a: 1 }, interfaces: [null, { id: 'p', name: 5 }] }),
    ],
    links: [{ id: 'l', kind: 'link', sourceId: 'b', targetId: 'c', layerId: 'L', color: EVIL, sourceInterface: EVIL }],
    objects: [], vlans: [], subnets: [], racks: [{ id: 'r', name: EVIL, ruHeight: 12 }], rackCables: [],
    locations: [{ id: 'x', parentId: 'x' }], views: [], invariants: [], customRules: [],
    interfaces: [], assets: [], customFields: [], ...over,
  });
}

async function start(page: Page): Promise<string[]> {
  const outside: string[] = [];
  page.on('request', (r) => {
    if (/^(https?|wss?):/.test(r.url()) && new URL(r.url()).hostname !== 'localhost') outside.push(r.url());
  });
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).showOpenFilePicker = undefined; // the file-input path
  });
  await page.goto('/');
  return outside;
}

const open = (page: Page, text: string) =>
  page.locator('input[type="file"][accept*="nexmap"]').first()
    .setInputFiles({ name: 'x.nexmap', mimeType: 'application/json', buffer: Buffer.from(text) });
const pwned = (page: Page) => page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned);

test('a crafted project opens inert, and so does its exported SVG', async ({ page, context }) => {
  const outside = await start(page);
  await open(page, crafted());
  await expect(page.locator('g[data-id]').first()).toBeVisible();

  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Export' });
  await dialog.getByRole('button', { name: 'SVG', exact: true }).click();
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: /^Export/ }).last().click();
  const svg = readFileSync(await (await download).path(), 'utf8');
  expect(svg).toContain('id="dev-'); // the artwork is embedded: the case that carried script
  expect(await pwned(page)).toBeUndefined();

  // The recipient opens it straight from disk, where no policy protects them.
  const other = await context.newPage();
  await other.route('http://recipient.localhost/x.svg', (r) => r.fulfill({ contentType: 'image/svg+xml', body: svg }));
  await other.goto('http://recipient.localhost/x.svg');
  expect(await other.evaluate(() => document.documentElement.localName)).toBe('svg');
  expect(await other.evaluate(() => document.querySelectorAll('script, [onerror], parsererror').length)).toBe(0);
  expect(await pwned(other)).toBeUndefined();
  expect(outside).toEqual([]);
});

test('the same project in the rack designer: 2D and 3D draw it without running or freezing', async ({ page }) => {
  const outside = await start(page);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page, crafted());
  await expect(page.locator('g[data-id]').first()).toBeVisible();
  await page.getByRole('button', { name: 'Switch designer' }).click();
  await expect(page.getByText('12U').first()).toBeVisible();
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.locator('canvas').first()).toBeVisible();
  await page.waitForTimeout(1000); // faceplates become textures asynchronously
  expect(await pwned(page)).toBeUndefined();
  expect(errors).toEqual([]);
  expect(outside).toEqual([]);
});

test('a file with the id of a project whose draft is waiting asks about the draft first', async ({ page }) => {
  await start(page);
  const vlans = [{ id: 'v', vlanId: 10, name: 'Voice' }];
  await open(page, crafted({ vlans }));
  await expect(page.getByText(/^Autosaved /)).toBeVisible();
  await page.evaluate(() => localStorage.removeItem('nexmap.mode'));
  await page.reload();
  await expect(page.getByRole('button', { name: /Start from a template/ })).toBeVisible();
  await page.waitForTimeout(300); // the draft is read in the background
  await open(page, crafted());
  await expect(page.getByText('Recover your work?')).toBeVisible();
  await expect(page.getByText(/Recover or discard it, then open the file again/)).toBeVisible();
  await page.getByRole('button', { name: 'Recover', exact: true }).click();
  await expect(page.locator('g[data-id]').first()).toBeVisible();
});

test('an entity bomb in an imported diagram is refused by the browser, promptly', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: /Blank project/ }).click();
  const levels = Array.from({ length: 12 }, (_, i) => `<!ENTITY e${i + 1} "${`&e${i};`.repeat(10)}">`).join('');
  const bomb = `<!DOCTYPE r [<!ENTITY e0 "aaaaaaaaaa">${levels}<!ENTITY x SYSTEM "https://evil.example/x">]><mxGraphModel><root><mxCell id="1" vertex="1" value="&e12;"/><mxCell id="2" vertex="1">&x;</mxCell></root></mxGraphModel>`;
  const ms = await page.evaluate((xml) => {
    const t0 = performance.now();
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    return { ms: performance.now() - t0, error: !!doc.querySelector('parsererror') };
  }, bomb);
  expect(ms.error).toBe(true);
  expect(ms.ms).toBeLessThan(3000);
});

test('reopening the same file after a reload does not claim there is unsaved work', async ({ page }) => {
  const doc = {
    schemaVersion: 8, appVersion: '0.6.2',
    project: { id: 'same', name: 'campus', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', description: '', units: 'px' },
    layers: [{ id: 'L', name: 'Default', visible: true, locked: false, order: 0 }],
    devices: [{ id: 'a', kind: 'device', type: 'router', name: 'R1', x: 0, y: 0, width: 56, height: 40, layerId: 'L', interfaces: [] }],
    links: [], objects: [], vlans: [], subnets: [], racks: [], rackCables: [], views: [], locations: [],
    invariants: [], customRules: [], interfaces: [], assets: [], customFields: [],
  };
  const open = () =>
    page.getByTestId('open-file-input').setInputFiles({
      name: 'campus.nexmap', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(doc)),
    });
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).showOpenFilePicker = undefined;
  });
  await page.goto('/');
  await open();
  await expect(page.getByText(/^Autosaved/)).toBeVisible();
  await page.goto('/');
  await page.waitForTimeout(500); // the waiting draft has been read
  await open();
  await expect(page.locator('g[data-id][role="button"]')).toHaveCount(1);
  await expect(page.getByText(/unsaved work from last time/)).toHaveCount(0);
});
