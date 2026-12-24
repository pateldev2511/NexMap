/**
 * Screenshots for the README and the user guide, taken from the real app.
 *
 *   npm run dev                       # in one terminal
 *   npm run docs:screenshots          # in another (or pass a URL: -- http://localhost:5174/)
 *
 * Every shot starts from a fresh browser profile and a built-in template, then
 * walks the same steps a user would, so the pictures always match the current UI.
 * Writes docs/assets/screens/*.jpg (2x, compressed) — commit the ones that change.
 */
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] ?? 'http://localhost:5173/';
const OUT = new URL('../docs/assets/screens/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

// Software WebGL, so the 3D rack also draws on a machine without a graphics card.
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
/** Park the pointer where it shows no tooltip or hover state, then capture. */
const shot = async (page, name) => {
  await page.mouse.move(2, (page.viewportSize()?.height ?? 900) - 2);
  await page.waitForTimeout(250);
  return page.screenshot({ path: `${OUT}${name}.jpg`, type: 'jpeg', quality: 86 }).then(() => console.log(`  ${name}.jpg`));
};

/** A close-up of one region (CSS px of the 1440x900 window), for the README, where
 *  GitHub's narrow column would shrink a whole-window shot past reading. */
const crop = async (page, name, clip) => {
  await page.mouse.move(2, (page.viewportSize()?.height ?? 900) - 2);
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${OUT}${name}.jpg`, type: 'jpeg', quality: 86, clip });
  console.log(`  ${name}.jpg`);
};

/** A fresh profile: no draft, no remembered designer, the chosen theme. */
async function fresh({ theme = 'light', width = 1440, height = 900, scale = 2, mobile = false } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: scale,
    colorScheme: theme,
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: 'reduce', // still frames: no half-drawn animation in a picture
  });
  await context.addInitScript((t) => {
    try {
      indexedDB.deleteDatabase('nexmap');
      localStorage.clear();
      localStorage.setItem('nexmap.theme', t);
    } catch {
      /* storage blocked: the app still runs */
    }
  }, theme);
  const page = await context.newPage();
  await page.goto(BASE);
  return page;
}

const store = (page, fn, arg) =>
  page.evaluate(([src, a]) => new Function('s', 'a', src)(window.__nexmap.getState(), a), [fn, arg]);

async function openTemplate(page, name) {
  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: new RegExp(name) }).click();
  await page.locator('g[data-id][role="button"]').first().waitFor();
  await fit(page);
}

/** Fit the design between the toolbar and the minimap. */
async function fit(page) {
  await page.getByRole('button', { name: 'Fit to screen' }).click();
  await page.waitForTimeout(400);
}

/** Select a device by its name, so the Inspector shows something real. */
const selectDevice = (page, name) =>
  store(page, 's.select([s.devicesAll().find((d) => d.name === a).id])', name);

// 1. Launch screen and template gallery
{
  const page = await fresh();
  await page.getByRole('button', { name: /Network Designer/ }).waitFor();
  await page.waitForTimeout(600);
  await shot(page, 'launch');
  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: /Branch office/ }).waitFor();
  await page.waitForTimeout(400);
  await shot(page, 'templates');
  await page.context().close();
}

// 2. The editor, light and dark, with a device selected
for (const theme of ['light', 'dark']) {
  const page = await fresh({ theme });
  await openTemplate(page, 'Branch office');
  await page.waitForTimeout(300);
  await shot(page, theme === 'light' ? 'network' : 'network-dark');
  if (theme === 'light') {
    await selectDevice(page, 'PC-1');
    await page.waitForTimeout(300);
    // The same window with its areas numbered, for the guide's tour of the screen.
    await page.evaluate(() => {
      const box = (el) => el.getBoundingClientRect();
      const q = (sel) => document.querySelector(sel);
      const bar = box(q('[role="toolbar"][aria-label="Canvas tools"]'));
      const canvas = box(q('[data-canvas-surface]'));
      const top = box(q('header'));
      const W = innerWidth;
      const H = innerHeight;
      const tabs = box([...document.querySelectorAll('button')].find((b) => /^Inventory/.test(b.textContent)));
      const areas = [
        [0, 0, W, top.bottom, 330, 21],
        [0, top.bottom, canvas.left, tabs.top - 8 - top.bottom, canvas.left - 24, top.bottom + 24],
        [bar.left - 3, bar.top - 3, bar.width + 6, bar.height + 6, bar.right + 20, bar.top + bar.height / 2],
        [canvas.left + 3, bar.bottom + 8, canvas.width - 6, canvas.bottom - bar.bottom - 12, canvas.left + 28, bar.bottom + 34],
        [canvas.right, top.bottom, W - canvas.right, tabs.top - 8 - top.bottom, W - 24, top.bottom + 24],
        [0, tabs.top - 6, W, tabs.height + 10, W / 2, tabs.top + tabs.height / 2],
        [0, H - 26, W, 26, W / 2, H - 13],
      ];
      const layer = document.createElement('div');
      layer.id = 'ui-map';
      layer.style.cssText = 'position:fixed;inset:0;z-index:99999;pointer-events:none';
      areas.forEach(([x, y, w, h, bx, by], i) => {
        const a = document.createElement('div');
        a.style.cssText = `position:absolute;box-sizing:border-box;left:${x + 3}px;top:${y + 3}px;width:${w - 6}px;height:${h - 6}px;border:2px dashed #2f6bff;border-radius:6px;background:rgba(47,107,255,.05)`;
        const n = document.createElement('div');
        n.textContent = String(i + 1);
        n.style.cssText = `position:absolute;left:${bx - 13}px;top:${by - 13}px;width:26px;height:26px;border-radius:50%;background:#2f6bff;color:#fff;font:700 14px/26px sans-serif;text-align:center;box-shadow:0 0 0 2px #fff`;
        layer.append(a, n);
      });
      document.body.append(layer);
    });
    await shot(page, 'ui-map');
    await page.evaluate(() => document.getElementById('ui-map').remove());
    // 3. The same design in 3D
    await store(page, 's.select([])');
    await page.getByRole('button', { name: 'Toggle isometric view' }).click();
    await page.waitForTimeout(1200);
    // The 3D layout is wider than the flat one: a plain fit leaves room enough.
    await page.getByRole('button', { name: 'Fit to screen' }).click();
    await page.waitForTimeout(400);
    await shot(page, 'isometric');
  }
  await page.context().close();
}

// 4. Checking: a gateway outside its subnet → the finding → the field to fix
{
  const page = await fresh();
  await openTemplate(page, 'Branch office');
  await page.getByRole('button', { name: /^IP Plan/ }).click();
  await page.getByText('Add subnet').click();
  await page.getByLabel('Subnet CIDR').fill('10.20.0.0/24');
  await page.getByLabel('Subnet CIDR').press('Tab');
  await page.getByLabel('Gateway').fill('192.0.2.1');
  await page.getByLabel('Gateway').press('Tab');
  await page.getByRole('button', { name: /^Validation/ }).click();
  await page.waitForTimeout(400);
  await shot(page, 'validation');
  await page.getByRole('button', { name: /Gateway 192\.0\.2\.1 is outside/ }).click();
  await page.waitForTimeout(400);
  await shot(page, 'validation-fix');
  await crop(page, 'validation-fix-crop', { x: 0, y: 624, width: 1000, height: 176 });
  await page.context().close();
}

// 5. Stress-test: pull the core switch and see what loses its connection
{
  const page = await fresh();
  await openTemplate(page, 'Branch office');
  await page.getByRole('button', { name: 'Stress-test (Flow)' }).click();
  await page.waitForTimeout(400);
  const core = await store(page, 'return s.devicesAll().find((d) => d.name === a).id', 'Core SW');
  const box = await page.locator(`[data-flow-hit="${core}"]`).boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(600);
  await shot(page, 'stress-test');
  await crop(page, 'stress-test-crop', { x: 240, y: 44, width: 901, height: 800 });
  await page.context().close();
}

// 6. Export
{
  const page = await fresh();
  await openTemplate(page, 'Branch office');
  await page.getByRole('button', { name: 'Export', exact: true }).first().click();
  await page.getByRole('button', { name: 'PNG', exact: true }).click();
  await page.waitForTimeout(500);
  await shot(page, 'export');
  await page.context().close();
}

// 7. Rack Designer: a row of racks, then one rack up close
{
  const page = await fresh();
  await page.getByRole('button', { name: /Rack Designer/ }).click();
  await page.getByRole('button', { name: /Enterprise core \(42U\)/ }).click();
  await page.waitForTimeout(800);
  await shot(page, 'rack-row');
  await page.getByRole('button', { name: /^Single rack$/ }).click();
  await page.waitForTimeout(800);
  await shot(page, 'rack');
  await crop(page, 'rack-crop', { x: 480, y: 186, width: 420, height: 662 });
  await page.context().close();
}

// 8. The same rack in 3D, with a panel cabled to a switch
{
  const page = await fresh();
  await page.getByRole('button', { name: /Rack Designer/ }).click();
  await page.getByRole('button', { name: /Enterprise core \(42U\)/ }).click();
  await page.waitForTimeout(600);
  await store(
    page,
    `const by = (n) => s.devicesAll().find((d) => d.name === n);
     const run = (a, b, color, from, n) => s.connectRackCables(Array.from({ length: n }, (_, i) => ({
       aEnd: { deviceId: by(a).id, ifaceId: by(a).interfaces[from + i].id },
       bEnd: { deviceId: by(b).id, ifaceId: by(b).interfaces[from + i].id }, color })));
     run('patch-01', 'dist-01', '#2563eb', 0, 24); run('patch-02', 'dist-03', '#f59e0b', 0, 16);
     s.select([]);`,
  );
  await page.getByRole('button', { name: /^3D$/ }).click();
  await page.getByTestId('rack-3d').locator('canvas').waitFor();
  await page.waitForTimeout(5000);
  for (let i = 0; i < 4; i++) await page.getByTestId('rack-3d').hover().then(() => page.mouse.wheel(0, -120));
  await page.waitForTimeout(2500);
  const b = await page.getByTestId('rack-3d').boundingBox();
  await crop(page, 'rack-3d-crop', { x: b.x, y: b.y, width: b.width, height: b.height - 60 });
  await page.context().close();
}

// 9. Color by VLAN
{
  const page = await fresh();
  await openTemplate(page, 'Branch office');
  await store(
    page,
    `const id = (n) => s.devicesAll().find((d) => d.name === n).id;
     s.addVlan(10, 'Staff'); s.addVlan(20, 'Printers'); s.addVlan(30, 'Wi-Fi');
     const vlan = { 'PC-1': 10, 'PC-2': 10, 'PC-3': 10, Printer: 20, AP: 30 };
     for (const l of s.linksAll()) {
       const n = s.getDevice(l.targetId).name;
       const v = vlan[n] ? String(vlan[n]) : n === 'Access SW-1' ? '10' : n === 'Access SW-2' ? '10,20,30' : undefined;
       if (v) s.updateLink(l.id, { vlan: l.vlan }, { vlan: v });
     }
     s.select([]); s.runValidation();`,
  );
  await page.getByRole('button', { name: /^Color/ }).first().click();
  await page.getByRole('menuitemradio', { name: 'VLAN' }).or(page.getByRole('menuitem', { name: 'VLAN' })).first().click();
  await page.waitForTimeout(900);
  await crop(page, 'color-by-vlan-crop', { x: 240, y: 44, width: 901, height: 800 });
  await page.context().close();
}

// 10. On a phone
{
  const page = await fresh({ width: 390, height: 844, scale: 3, mobile: true });
  await openTemplate(page, 'Home Wi-Fi');
  await shot(page, 'phone');
  await page.context().close();
}

await browser.close();
