/**
 * The pictures of the user guide and the README, taken from the real app.
 *
 *   npm run dev                          # in one terminal
 *   npm run docs:screenshots             # in another
 *   npm run docs:screenshots -- --url http://localhost:5174/ rack export   # only these
 *
 * Every picture starts from a fresh browser profile and walks the steps a user would, once in
 * light and once in dark, so it always matches the current app. All names are invented and all
 * addresses come from the ranges reserved for documentation. Writes docs/guide/images/*.webp,
 * at most 1600 px wide and 150 KB. Look at each one, and commit those that changed.
 */
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2).filter((a) => a !== '--');
const urlAt = args.indexOf('--url');
const BASE = urlAt >= 0 ? args.splice(urlAt, 2)[1] : 'http://localhost:5173/';
const OUT = new URL('../docs/guide/images/', import.meta.url).pathname;
const MAX_BYTES = 150_000;
mkdirSync(OUT, { recursive: true });

// Software WebGL, so the 3D rack also draws on a machine without a graphics card.
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
const encoder = await (await browser.newContext()).newPage();

/** PNG to WebP in the browser, as good as fits in MAX_BYTES. */
async function writeWebp(name, png) {
  const data = await encoder.evaluate(
    async ([src, max]) => {
      const img = new Image();
      img.src = `data:image/png;base64,${src}`;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      canvas.getContext('2d').drawImage(img, 0, 0);
      let blob;
      for (const q of [0.9, 0.85, 0.8, 0.7, 0.6, 0.5, 0.4]) {
        blob = await new Promise((r) => canvas.toBlob(r, 'image/webp', q));
        if (blob.size <= max) break;
      }
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let text = '';
      for (const b of bytes) text += String.fromCharCode(b);
      return { text: btoa(text), w: img.width, h: img.height };
    },
    [png.toString('base64'), MAX_BYTES],
  );
  const bytes = Buffer.from(data.text, 'base64');
  writeFileSync(`${OUT}${name}.webp`, bytes);
  console.log(`  ${name}.webp  ${data.w}x${data.h}  ${Math.round(bytes.length / 1000)} KB${bytes.length > MAX_BYTES ? '  TOO LARGE' : ''}`);
}

const store = (page, fn, arg) =>
  page.evaluate(([src, a]) => new Function('s', 'a', src)(window.__nexmap.getState(), a), [fn, arg]);
const button = (page, name, exact = true) => page.getByRole('button', { name, exact });
const wait = (page, ms = 350) => page.waitForTimeout(ms);
const fit = async (page) => {
  await page.getByRole('button', { name: 'Fit to screen' }).click();
  await wait(page, 400);
};
const tab = async (page, name) => {
  await page.getByRole('button', { name: new RegExp(`^${name}`) }).first().click();
  await wait(page);
};

/** The box around everything the selectors match, with some air. */
async function around(page, selectors, air = 0) {
  const boxes = [];
  for (const s of selectors) {
    const b = await (typeof s === 'string' ? page.locator(s).first() : s).boundingBox();
    if (b) boxes.push(b);
  }
  const x = Math.max(0, Math.min(...boxes.map((b) => b.x)) - air);
  const y = Math.max(0, Math.min(...boxes.map((b) => b.y)) - air);
  const view = page.viewportSize();
  return {
    x,
    y,
    width: Math.min(view.width, Math.max(...boxes.map((b) => b.x + b.width)) + air) - x,
    height: Math.min(view.height, Math.max(...boxes.map((b) => b.y + b.height)) + air) - y,
  };
}

/** One picture: `steps` sets the app up and may return the part to show. */
const pictures = [];
const picture = (name, steps, options = {}) => pictures.push({ name, steps, ...options });

// ── A small office, invented, on documentation addresses ────────────────────

async function network(page, template = 'Branch office') {
  await page.getByRole('button', { name: /^Network Designer/ }).first().click();
  await page.getByRole('dialog', { name: 'Start a new project' }).getByRole('button', { name: new RegExp(`^${template}`) }).click();
  await page.locator('g[data-id][role="button"]').first().waitFor();
  await page.getByRole('dialog', { name: 'Start a new project' }).waitFor({ state: 'detached' });
}

async function office(page, { plan = true, look = true } = {}) {
  await network(page);
  await store(
    page,
    `const by = (n) => s.devicesAll().find((d) => d.name === n);
     const set = (n, after) => { const d = by(n); s.updateDevice(d.id, Object.fromEntries(Object.keys(after).map((k) => [k, d[k]])), after); };
     s.renameProject('Branch office', 'Harbour office');
     // The example is drawn close together; labels on the connections need more room.
     for (const d of s.devicesAll()) s.updateDevice(d.id, { x: d.x, y: d.y }, { x: Math.round((d.x * 1.45) / 16) * 16, y: Math.round((d.y * 1.3) / 16) * 16 });
     const ip = { 'Edge FW': 1, 'Core SW': 2, 'Access SW-1': 3, 'Access SW-2': 4, 'PC-1': 20, 'PC-2': 21, 'PC-3': 22 };
     for (const [n, i] of Object.entries(ip)) set(n, { managementIp: '192.0.2.' + i });
     set('AP', { managementIp: '192.0.2.130' });
     set('Printer', { managementIp: '192.0.2.70' });
     set('Edge FW', { role: 'Edge', vendor: 'Fortinet', model: 'FortiGate 100F' });
     set('Core SW', { role: 'Core', vendor: 'Cisco', model: 'Catalyst 9300-24T', location: 'Server room' });
     set('Access SW-1', { role: 'Access', vendor: 'Cisco', model: 'Catalyst 9300-24T' });
     set('Access SW-2', { role: 'Access', vendor: 'Cisco', model: 'Catalyst 9300-24T' });
     if (a.plan) {
       for (const [cidr, name, gateway, vlanId] of [['192.0.2.0/26', 'Staff', '192.0.2.1', 10], ['192.0.2.64/26', 'Printers', '192.0.2.65', 20], ['192.0.2.128/26', 'Guests', '192.0.2.129', 30]]) {
         const known = new Set(s.subnetsAll().map((x) => x.id));
         s.addSubnet(cidr);
         const made = s.subnetsAll().find((x) => !known.has(x.id));
         s.updateSubnet(made.id, { name: made.name, gateway: made.gateway, vlanId: made.vlanId }, { name, gateway, vlanId });
       }
       s.addVlan(10, 'Staff'); s.addVlan(20, 'Printers'); s.addVlan(30, 'Guests');
     }
     if (a.plan) {
       // The firewall routes between the three networks.
       const fw = by('Edge FW');
       for (const [name, address, v] of [['port1', '192.0.2.1/26', 10], ['port2', '192.0.2.65/26', 20], ['port3', '192.0.2.129/26', 30]]) {
         s.addInterface(fw.id);
         s.updateInterface(fw.id, s.getDevice(fw.id).interfaces.at(-1).id, { name, ip: address, vlan: v });
       }
       set('Edge FW', { managementIp: undefined });
       const vlan = { 'PC-1': '10', 'PC-2': '10', 'PC-3': '10', Printer: '20', AP: '30' };
       for (const l of s.linksAll()) {
         const n = s.getDevice(l.targetId).name;
         const v = vlan[n] ?? (n === 'Access SW-1' ? '10' : n === 'Access SW-2' ? '10,20,30' : undefined);
         if (v) s.updateLink(l.id, { vlan: l.vlan, mode: l.mode }, { vlan: v, mode: v.includes(',') ? 'trunk' : 'access' });
       }
     }
     s.select([]); s.runValidation();`,
    { plan },
  );
  if (look) await fit(page);
}
const select = (page, ...names) =>
  store(page, 's.select(a.map((n) => s.devicesAll().find((d) => d.name === n).id))', names);
const inspector = '[aria-label="Properties inspector"]';

picture('launch', async (page) => {
  await page.getByRole('button', { name: /^Network Designer/ }).first().waitFor();
  await wait(page, 1500);
});

picture('templates', async (page) => {
  await page.getByRole('button', { name: /^Network Designer/ }).first().click();
  await page.getByRole('dialog', { name: 'Start a new project' }).waitFor();
  await wait(page, 600);
});

picture('network', async (page) => {
  await office(page, { plan: false });
});

picture('screen-map', async (page) => {
  await office(page);
  await select(page, 'PC-1');
  await wait(page);
  await page.evaluate(() => {
    const box = (el) => el.getBoundingClientRect();
    const q = (sel) => document.querySelector(sel);
    const bar = box(q('[role="toolbar"][aria-label="Canvas tools"]'));
    const canvas = box(q('[data-canvas-surface]'));
    const top = box(q('header'));
    const [W, H] = [innerWidth, innerHeight];
    const tabs = box([...document.querySelectorAll('button')].find((b) => /^Inventory/.test(b.textContent)));
    const areas = [
      [0, 0, W, top.bottom, 300, 21],
      [0, top.bottom, canvas.left, tabs.top - 8 - top.bottom, canvas.left - 24, top.bottom + 24],
      [bar.left - 3, bar.top - 3, bar.width + 6, bar.height + 6, bar.right + 6, bar.bottom + 6],
      [canvas.left + 3, bar.bottom + 8, canvas.width - 6, canvas.bottom - bar.bottom - 12, canvas.left + 28, bar.bottom + 34],
      [canvas.right, top.bottom, W - canvas.right, tabs.top - 8 - top.bottom, W - 24, top.bottom + 24],
      [0, tabs.top - 6, W, tabs.height + 10, W - 120, tabs.top + tabs.height / 2],
      [0, H - 26, W, 26, W - 120, H - 13],
    ];
    const layer = document.createElement('div');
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
});

picture(
  'finding-fix',
  async (page) => {
    await office(page);
    await tab(page, 'IP Plan');
    await page.getByLabel('Gateway').first().fill('198.51.100.1');
    await page.getByLabel('Gateway').first().press('Tab');
    await wait(page, 600);
    await tab(page, 'Validation');
    await page.getByRole('button', { name: /Gateway 198\.51\.100\.1 is outside/ }).click();
    await wait(page, 500);
    await page.getByLabel('Gateway').first().hover();
    await wait(page, 700);
    return panelShot(page, 1000);
  },
  { scale: 1.6, park: false },
);

picture(
  'device',
  async (page) => {
    await office(page);
    await store(
      page,
      `const d = s.devicesAll().find((x) => x.name === 'Core SW');
       const add = (name, speed, vlan, ip) => { s.addInterface(d.id); const i = s.getDevice(d.id).interfaces.at(-1); s.updateInterface(d.id, i.id, { name, speed, vlan, ip }); };
       add('Gi1/0/1', '10G', undefined, '192.0.2.2'); add('Gi1/0/2', '1G', 10); add('Gi1/0/3', '1G', 10);
       s.updateDevice(d.id, { managementIp: d.managementIp }, { managementIp: '192.0.2.5/26' }); s.select([d.id]);`,
    );
    await wait(page);
    return around(page, [inspector]);
  },
  { scale: 2, height: 920 },
);

picture(
  'link',
  async (page) => {
    await office(page);
    await store(page, `const l = s.linksAll().find((x) => x.vlan === '10,20,30'); s.updateLink(l.id, {}, { name: 'Uplink', linkType: 'fiber', bandwidth: '10G' }); s.select([l.id]);`);
    await wait(page);
    const all = await around(page, [inspector]);
    const top = await around(page, [page.locator(inspector).getByText('Endpoints', { exact: true })]);
    const end = await around(page, [page.locator(inspector).getByText('Circuit ID', { exact: true })]);
    return { x: all.x, y: top.y - 14, width: all.width, height: end.y - top.y + 62 };
  },
  { scale: 2, height: 1500 },
);

picture(
  'selection',
  async (page) => {
    await office(page);
    await select(page, 'PC-1', 'PC-2', 'AP');
    await wait(page);
    const c = await around(page, ['[aria-label="Selection actions"]'], 90);
    return { x: 242, y: c.y - 30, width: 736, height: Math.min(330, 740 - c.y) };
  },
  { scale: 2 },
);

picture(
  'note',
  async (page) => {
    await office(page);
    await store(
      page,
      `const fw = s.devicesAll().find((d) => d.name === 'Edge FW');
       const id = s.addText(fw.x + 190, fw.y + 10);
       const o = s.getObject(id);
       s.updateObject(id, { blocks: o.blocks, anchor: o.anchor, leader: o.leader }, { anchor: { type: 'device', id: fw.id }, leader: { color: '#2563eb', dash: 'dotted' }, blocks: [
         { kind: 'heading', spans: [{ text: 'Replace in May' }] },
         { kind: 'paragraph', spans: [{ text: 'Support ends this year.' }] },
       ] });
       s.select([id]);`,
    );
    await wait(page);
    return { x: 330, y: 100, width: 648, height: 330 };
  },
  { scale: 2 },
);

picture('isometric', async (page) => {
  await office(page);
  await button(page, 'Toggle isometric view').click();
  await wait(page, 1200);
  await fit(page);
  return around(page, ['[data-canvas-surface]']);
}, { scale: 1.8 });

picture('blueprint', async (page) => {
  await office(page);
  await button(page, 'Toggle blueprint view').click();
  await wait(page, 800);
  await fit(page);
  return around(page, ['[data-canvas-surface]']);
}, { scale: 1.8 });

picture('color-by-vlan', async (page) => {
  await office(page);
  await button(page, 'Color by').first().click();
  await page.getByRole('menuitemradio', { name: 'VLAN' }).click();
  await page.evaluate(() => document.activeElement?.blur());
  await page.mouse.move(300, 700);
  await wait(page, 1200);
  return around(page, ['[data-canvas-surface]']);
}, { scale: 1.8 });

picture(
  'layers',
  async (page) => {
    await office(page);
    await store(page, `const first = s.layersAll()[0]; s.renameLayer(first.id, 'Wired'); s.addLayer(); s.renameLayer(s.layersAll()[1].id, 'Wi-Fi'); s.addLayer(); s.renameLayer(s.layersAll()[2].id, 'Floor plan'); s.setLayerLocked(s.layersAll()[2].id, true); s.setLayerVisible(s.layersAll()[2].id, false); s.setActiveLayer(first.id);`);
    await wait(page);
    const from = await around(page, [page.getByRole('button', { name: 'Add layer' })]);
    return { x: 0, y: from.y - 10, width: 240, height: 1000 - 57 - from.y + 10 };
  },
  { scale: 2.5, height: 1000 },
);

picture(
  'locations',
  async (page) => {
    await office(page);
    await store(page, `for (const n of ['RK001', 'RK002']) { s.addRack(); const r = s.racksAll().at(-1); s.updateRack(r.id, { name: r.name, site: r.site }, { name: n, site: 'HQ' }); } s.convertSitesToLocations();`);
    await wait(page);
    const a = await around(page, [page.getByRole('button', { name: 'Add a site' })]);
    const b = await around(page, [page.getByRole('button', { name: 'Add layer' })]);
    return { x: 0, y: a.y - 10, width: 240, height: b.y - a.y };
  },
  { scale: 2.5, height: 1000 },
);

picture('palette', async (page) => {
  await office(page);
  await page.keyboard.press('Control+k');
  await page.keyboard.type('address');
  await wait(page, 500);
  return around(page, ['[role="dialog"][aria-label="Command palette"]'], 24);
}, { scale: 2 });

picture('nextext', async (page) => {
  await office(page);
  await button(page, 'NexText').click();
  const field = page.getByLabel('NexText source');
  const text = await field.inputValue();
  await field.fill(`${text.trim().replace('switch "Core SW"', 'switch "Core SW" notes="Ground floor"')}\npc "Front desk" ip=192.0.2.23\n"Access SW-1" - "Front desk" vlan=10\n`);
  await wait(page, 500);
  return around(page, ['[role="dialog"]'], 16);
}, { scale: 2 });

const dialogShot = (page, air = 16) => around(page, [page.getByRole('dialog').last()], air);
const panelShot = async (page, width = 1280) => {
  const a = await around(page, [page.getByRole('button', { name: /^Inventory/ })]);
  return { x: 0, y: a.y - 12, width, height: page.viewportSize().height - a.y + 12 - 31 };
};

picture('ip-plan', async (page) => {
  await office(page);
  await tab(page, 'IP Plan');
  return panelShot(page);
}, { scale: 1.25 });

picture('subnet-calculator', async (page) => {
  await office(page);
  await tab(page, 'IP Plan');
  await page.getByRole('button', { name: 'Subnet calculator' }).last().click();
  await page.getByRole('tab', { name: 'Plan (VLSM)' }).click();
  await page.getByLabel('Range to plan inside').fill('198.51.100.0/24');
  const names = page.getByLabel(/^Network \d+ name$/);
  while ((await names.count()) < 3) await page.getByRole('button', { name: /Add (a )?(network|another|row)/i }).first().click();
  for (const [i, [n, h]] of [['Staff', 60], ['Phones', 25], ['Cameras', 12]].entries()) {
    await page.getByLabel(`Network ${i + 1} name`).fill(n);
    await page.getByLabel(`Network ${i + 1} hosts needed`).fill(String(h));
  }
  await wait(page, 500);
  return dialogShot(page);
}, { scale: 1.8, height: 1000 });

picture('validation', async (page) => {
  await office(page);
  await store(page, `const d = (n) => s.devicesAll().find((x) => x.name === n);
    s.updateDevice(d('PC-2').id, {}, { managementIp: '192.0.2.20' });
    s.updateDevice(d('Printer').id, {}, { managementIp: '203.0.113.9' });
    const g = s.subnetsAll()[2]; s.updateSubnet(g.id, { gateway: g.gateway }, { gateway: undefined });
    s.addDeviceAt('laptop', 60, 420); s.select([]); s.runValidation();`);
  await tab(page, 'Validation');
  await wait(page, 500);
  return panelShot(page);
}, { scale: 1.25 });

picture('rules', async (page) => {
  await office(page);
  await store(page, `s.toggleInvariant('every-device-named'); s.toggleInvariant('no-single-point-of-failure'); s.addCustomRule('count', 'Core', '', 2); s.addCustomRule('connectivity', 'Access', 'Core', 1);`);
  await tab(page, 'Rules');
  await wait(page, 500);
  return panelShot(page);
}, { scale: 1.25, height: 900 });

picture('health', async (page) => {
  await office(page);
  await tab(page, 'Health');
  await page.getByLabel('From device').selectOption({ label: 'PC-1' });
  await page.getByLabel('To device').selectOption({ label: 'Printer' });
  await button(page, 'Check').click();
  await fit(page);
}, {});

picture('path-check', async (page) => {
  await office(page);
  await select(page, 'PC-1', 'Printer');
  await tab(page, 'Path check');
  await page.getByRole('button', { name: 'Use selection' }).click();
  await store(page, 's.select([])');
  await wait(page, 700);
  await fit(page);
}, {});

picture('stress-test', async (page) => {
  await office(page);
  await button(page, 'Stress-test (Flow)').click();
  await wait(page, 400);
  const core = await store(page, 'return s.devicesAll().find((d) => d.name === a).id', 'Core SW');
  const b = await page.locator(`[data-flow-hit="${core}"]`).boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await wait(page, 700);
  return around(page, ['[data-canvas-surface]']);
}, { scale: 1.8 });

// ── Files ───────────────────────────────────────────────────────────────────

picture('export', async (page) => {
  await office(page);
  await button(page, 'Export').click();
  await button(page, 'PNG').click();
  await wait(page, 700);
  return dialogShot(page);
}, { scale: 2, height: 960 });

const SHOW = `core-sw#show interfaces status
Port      Name               Status       Vlan       Duplex  Speed Type
Gi1/0/1   Reception          connected    10         a-full  a-1000 10/100/1000BaseTX
Gi1/0/2   Camera door        connected    40         a-full  a-100  10/100/1000BaseTX
core-sw#show vlan brief
VLAN Name                             Status    Ports
---- -------------------------------- --------- -------------------------------
10   Staff                            active    Gi1/0/1
40   Cameras                          active    Gi1/0/2
core-sw#show inventory
NAME: "Switch 1", DESCR: "C9300-24T"
PID: C9300-24T , VID: V01 , SN: EXAMPLE0001
`;
const paste = async (page) => {
  await button(page, 'Import').click();
  await button(page, 'Paste command output').click();
  await page.locator('#import-paste-text').fill(SHOW);
  await wait(page, 500);
};
picture('import-paste', async (page) => {
  await office(page);
  await paste(page);
  return dialogShot(page);
}, { scale: 2, height: 900 });

picture('import-review', async (page) => {
  await office(page);
  await store(page, `const d = s.devicesAll().find((x) => x.name === 'Core SW'); s.updateDevice(d.id, { name: d.name }, { name: 'core-sw', serial: 'EXAMPLE0009' });`);
  await paste(page);
  await button(page, 'Preview').click();
  await wait(page, 600);
  return dialogShot(page);
}, { scale: 1.8, height: 1000 });

picture('import-csv', async (page) => {
  await office(page);
  await button(page, 'Import').click();
  await page.locator('input[type="file"][accept*=".csv"]').setInputFiles({
    name: 'devices.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('name,type,vendor,model,role,location,management_ip,notes\nedge-fw,firewall,Fortinet,FortiGate 100F,Edge,Server room,192.0.2.1,\ncore-sw,switch,Cisco,Catalyst 9300-24T,Core,Server room,192.0.2.2,Replaced in May\nfront-desk,pc,,,,Reception,192.0.2.20,\n'),
  });
  await wait(page, 600);
  return dialogShot(page);
}, { scale: 2, height: 900 });

picture('device-configs', async (page) => {
  await office(page);
  await store(page, `const d = s.devicesAll().find((x) => x.name === 'Core SW');
    const ports = ['Gi1/0/1', 'Gi1/0/2', 'Gi1/0/3'].map((name) => { s.addInterface(d.id); const i = s.getDevice(d.id).interfaces.at(-1); s.updateInterface(d.id, i.id, { name }); return i.id; });
    s.linksAll().filter((l) => l.sourceId === d.id || l.targetId === d.id).forEach((l, i) => s.updateLink(l.id, {}, l.sourceId === d.id ? { sourceIfaceId: ports[i], sourceInterface: 'Gi1/0/' + (i + 1) } : { targetIfaceId: ports[i], targetInterface: 'Gi1/0/' + (i + 1) }));
    s.select([d.id]);`);
  await button(page, 'Config…').click();
  await wait(page, 900);
  return dialogShot(page);
}, { scale: 1.45 });

picture('safe-copy', async (page) => {
  await office(page);
  // Private addresses stay private in a copy; others would become somebody's real ones.
  await store(page, `for (const d of s.devicesAll()) if (d.managementIp) s.updateDevice(d.id, { managementIp: d.managementIp }, { managementIp: d.managementIp.replace('192.0.2', '10.20.30') });`);
  await button(page, 'More actions').click();
  await button(page, 'Share a safe copy…').click();
  await wait(page, 600);
  return dialogShot(page);
}, { scale: 2, height: 900 });

picture('password', async (page) => {
  await office(page);
  await button(page, 'More actions').click();
  await button(page, 'Protect with password…').click();
  await wait(page, 500);
  return dialogShot(page);
}, { scale: 2 });

picture('recover', async (page) => {
  await office(page);
  await wait(page, 1600);
  // A second project, so that the list is one.
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('radio', { name: /^Racks/ }).click();
  await page.getByRole('button', { name: /^Home media/ }).click();
  await page.getByRole('button', { name: 'Discard changes' }).click();
  await wait(page, 1600);
  await page.reload();
  await page.getByText('Recover your work?').waitFor();
  await wait(page, 500);
  return dialogShot(page, 20);
}, { scale: 2 });

picture('history', async (page) => {
  await office(page);
  const keep = async (name) => {
    await page.getByLabel('Name for a new version').fill(name);
    await button(page, 'Save version').click();
    await wait(page, 700);
  };
  const open = async () => {
    await page.keyboard.press('Alt+h');
    await wait(page, 700);
  };
  await open();
  await keep('First draft');
  await page.keyboard.press('Escape');
  await store(page, `s.hardenDesign(); s.renameDevice; s.select([]);`);
  await wait(page, 600);
  await open();
  await keep('Agreed with the client');
  await page.getByText('Agreed with the client').first().click();
  await wait(page, 900);
  return dialogShot(page);
}, { scale: 1.45 });

picture('compare', async (page) => {
  await office(page);
  const old = await store(page, 'return JSON.stringify(s.getDocument())');
  await store(page, `const d = (n) => s.devicesAll().find((x) => x.name === n);
    const c = d('Core SW'); s.updateDevice(c.id, { status: c.status, notes: c.notes }, { status: 'maintenance', notes: 'Replaced in May' });
    const p = d('Printer'); s.updateDevice(p.id, { managementIp: p.managementIp }, { managementIp: '192.0.2.71' });
    const id = s.addDeviceAt('ip-phone', 600, 460); s.updateDevice(id, {}, { name: 'Phone-1' }); s.select([d('PC-2').id]); s.deleteSelection();`);
  await button(page, 'More actions').click();
  await button(page, 'Compare versions').click();
  await page.getByLabel('Choose a .nexmap file to compare').setInputFiles({ name: 'Harbour office, March.nexmap', mimeType: 'application/json', buffer: Buffer.from(old) });
  await wait(page, 800);
  return dialogShot(page);
}, { scale: 1.8, height: 900 });

picture('settings', async (page) => {
  await office(page);
  await page.keyboard.press('Control+,');
  await wait(page, 400);
  await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Canvas' }).click();
  await wait(page, 500);
  return dialogShot(page);
}, { scale: 1.8 });

picture('outline', async (page) => {
  await office(page);
  await button(page, 'More actions').click();
  await button(page, 'Topology outline').click();
  await wait(page, 500);
  return dialogShot(page);
}, { scale: 2 });

picture('phone', async (page) => {
  await network(page, 'Home Wi-Fi');
  await wait(page, 500);
}, { width: 390, height: 780, scale: 2, mobile: true });

// ── Racks ───────────────────────────────────────────────────────────────────

async function rack(page, view, template = /Enterprise core \(42U\)/) {
  await page.getByRole('button', { name: /^Rack Designer/ }).first().click();
  await page.getByRole('button', { name: template }).click();
  await wait(page, 900);
  await store(page, `s.renameProject('Untitled NexMap Project', 'Harbour office')`);
  if (view) await button(page, view).click();
  await wait(page, 900);
}
const CABLES = `const by = (n) => s.devicesAll().find((d) => d.name === n);
  const run = (a, b, color, n) => s.connectRackCables(Array.from({ length: n }, (_, i) => ({
    aEnd: { deviceId: by(a).id, ifaceId: by(a).interfaces[i].id },
    bEnd: { deviceId: by(b).id, ifaceId: by(b).interfaces[i].id }, color })));
  run('patch-01', 'dist-01', '#2563eb', 24); run('patch-02', 'dist-03', '#f59e0b', 16);
  s.autoLengthRackCables(); s.select([]);`;

picture('rack', async (page) => {
  await rack(page, 'Single rack');
  await store(page, CABLES);
  await wait(page, 500);
}, { width: 1440, height: 900, scale: 1.1 });

picture('rack-row', async (page) => {
  await rack(page);
  await button(page, 'Templates').first().click();
  await page.getByRole('button', { name: /Enterprise compute/ }).click();
  await wait(page, 900);
  await button(page, 'Row view').click();
  await store(page, 's.select([])');
  await fit(page);
}, { width: 1440, height: 900, scale: 1.1 });

picture('rack-3d', async (page) => {
  await rack(page);
  await store(page, CABLES);
  await button(page, '3D').click();
  await page.getByTestId('rack-3d').locator('canvas').waitFor();
  await wait(page, 5000);
  await page.getByTestId('rack-3d').hover();
  for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -120);
  await wait(page, 2500);
  const b = await around(page, [page.getByTestId('rack-3d')]);
  return { ...b, height: b.height - 60 };
}, { width: 1440, height: 900, scale: 1.7 });

const SITE = /^Server room with three racks/;
picture('rack-areas', async (page) => {
  await rack(page, undefined, SITE);
  await page.mouse.move(700, 880);
  await wait(page, 400);
  await fit(page);
  return around(page, ['[data-canvas-surface]']);
}, { width: 1440, height: 900, scale: 1.7 });

picture('room-menu', async (page) => {
  await rack(page, undefined, SITE);
  await fit(page);
  await button(page, 'Server room').first().click();
  await button(page, 'Green').click();
  await wait(page, 500);
  await button(page, 'More for Server room').first().click();
  await page.mouse.move(700, 890);
  await wait(page, 700);
  return { x: 250, y: 96, width: 1190, height: 778 };
}, { width: 1440, height: 900, scale: 1.3 });

picture('rack-areas-3d', async (page) => {
  await rack(page, undefined, SITE);
  await button(page, '3D').click();
  await page.getByTestId('rack-3d').locator('canvas').waitFor();
  await wait(page, 7000);
  const b = await around(page, [page.getByTestId('rack-3d')]);
  return { ...b, height: b.height - 60 };
}, { width: 1440, height: 900, scale: 1.7 });

// ── Ten sites, the network the site features are measured on ─────────────────

async function tenSites(page) {
  await network(page, 'Blank project').catch(() => undefined);
  await page.evaluate(async () => {
    const { tenSites } = await import('/src/model/__fixtures__/tenSites.ts');
    window.__nexmap.getState().loadDoc(tenSites());
  });
  await page.locator('g[data-id][role="button"]').first().waitFor();
  await wait(page, 400);
}
const sitesOverview = async (page) => {
  await page.getByRole('toolbar', { name: 'Canvas tools' }).getByRole('button', { name: 'Sites overview' }).click();
  await wait(page, 700);
};
const tidySites = async (page) => {
  await sitesOverview(page);
  await button(page, 'Tidy up by site…').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Tidy up', exact: true }).click();
  await wait(page, 300);
  await store(page, 's.setFlash(null)');
};
const noHint = (page) => page.getByRole('button', { name: 'Hide this note' }).click();

picture('sites', async (page) => {
  await tenSites(page);
  await sitesOverview(page);
}, { width: 1440, height: 860, scale: 1.1 });

picture('tidy-sites', async (page) => {
  await tenSites(page);
  await tidySites(page);
  await noHint(page);
  await button(page, 'Library').click();
  await button(page, 'Inspector').click();
  await fit(page);
}, { width: 1600, height: 1100, scale: 1 });

picture('site', async (page) => {
  await tenSites(page);
  await tidySites(page);
  await sitesOverview(page);
  await page.getByRole('button', { name: /^Recovery site\. / }).click();
  await wait(page, 700);
}, { width: 1440, height: 860, scale: 1.1 });

picture('handoff', async (page) => {
  await tenSites(page);
  await button(page, 'Export').first().click();
  await button(page, 'PDF').click();
  await page.getByTestId('page-preview').waitFor();
  await page.getByRole('list', { name: 'Pages' }).getByRole('button', { name: /^Head office/ }).click();
  await wait(page, 1500);
  return around(page, [page.getByRole('dialog', { name: 'Export' })], 8);
}, { width: 1280, height: 900, scale: 1.7 });

/** An invented organisation, drawn by us (e2e/fixtures). */
const logoFile = (side) => new URL(`../e2e/fixtures/logo-on-${side}.svg`, import.meta.url).pathname;
async function withLogo(page) {
  await office(page);
  await page.getByRole('button', { name: 'Add a logo…' }).click();
  for (const side of ['light', 'dark']) {
    await page.getByTestId(`logo-file-${side}`).setInputFiles(logoFile(side));
    await page.waitForFunction((k) => window.__nexmap.getState().brand()?.[k], side);
  }
  await page.getByLabel('Organisation (optional)').fill('Quillhaven');
  await page.getByLabel(/Use for new projects/).focus();
  await wait(page, 500);
}

picture('whats-new', async (page) => {
  await page.evaluate(() => localStorage.setItem('nexmap.lastVersion', '0.11.0'));
  await page.reload();
  const dialog = page.getByRole('dialog', { name: /^What.s new in/ });
  await dialog.waitFor();
  await wait(page, 500);
  return around(page, [dialog], 8);
}, { width: 1280, height: 860, scale: 1.7 });

picture('logo', async (page) => {
  await withLogo(page);
  return around(page, [page.getByRole('dialog', { name: 'Logo' })], 8);
}, { width: 1280, height: 860, scale: 1.7 });

picture('logo-export', async (page) => {
  await withLogo(page);
  await button(page, 'Done').click();
  await button(page, 'Export').first().click();
  await page.getByLabel('Transparent').uncheck();
  await wait(page, 1200);
  return around(page, [page.getByRole('dialog', { name: 'Export' })], 8);
}, { width: 1280, height: 1080, scale: 1.5 });

picture('guided', async (page) => {
  await page.getByRole('button', { name: /^Network Designer/ }).first().click();
  await page.getByRole('button', { name: /^Guided example/ }).click();
  await page.getByTestId('tour').waitFor();
  await wait(page, 1200);
});

picture('tour', async (page) => {
  await page.getByRole('button', { name: /^Network Designer/ }).first().click();
  await page.getByRole('button', { name: /^Home Wi-Fi/ }).click();
  await wait(page, 600);
  await button(page, 'More actions').click();
  await button(page, 'Take the tour').click();
  await page.getByTestId('tour').getByRole('button', { name: 'Next' }).click();
  await page.locator('[data-testid="tour"][data-step="2"]:not([data-aside])').waitFor();
  await page.mouse.move(700, 700);
  await wait(page, 900);
  return { x: 0, y: 0, width: 960, height: 560 };
}, { width: 1280, height: 800, scale: 1.6 });

const BRACKET = 'Behind the door (4U bracket)';
picture('rack-bracket-left', async (page) => {
  await rack(page, 'Single rack', BRACKET);
  await page.getByLabel('Ports face').selectOption('left');
  await wait(page, 500);
  const r = await around(page, [page.locator('[data-bracket-wall]')], 0);
  const hung = await around(page, ['[data-hangs]'], 0);
  return { x: r.x - 60, y: r.y - 24, width: r.width + 120, height: hung.y + hung.height - r.y + 60 };
}, { width: 1440, height: 1000, scale: 1.7 });
picture('rack-bracket', async (page) => {
  await rack(page, 'Single rack', BRACKET);
  await fit(page);
  const b = await around(page, ['[data-canvas-surface]']);
  const r = await around(page, [page.locator('[data-bracket-wall]')], 0);
  // The empty wall below it says nothing.
  return { x: r.x - 60, y: r.y - 24, width: r.width + 120, height: Math.min(b.y + b.height, r.y + r.width * 0.86) - r.y + 24 };
}, { width: 1440, height: 1000, scale: 1.7 });

picture('rack-bracket-3d', async (page) => {
  await rack(page, undefined, BRACKET);
  await button(page, '3D').click();
  await page.getByTestId('rack-3d').locator('canvas').waitFor();
  await wait(page, 7000);
  const b = await around(page, [page.getByTestId('rack-3d')]);
  return { ...b, height: b.height - 60 };
}, { width: 1300, height: 860, scale: 1.4 });

picture('rack-cables', async (page) => {
  await rack(page, 'Single rack');
  await button(page, 'Cable').click();
  // Device faces are read as "patch-01, U42".
  for (const [a, b] of [['patch-01', 'dist-01'], ['patch-02', 'dist-03']]) {
    for (const n of [a, b]) {
      const at = await page.getByLabel(new RegExp(`^${n}, U`)).first().boundingBox();
      await page.mouse.click(at.x + 60, at.y + at.height / 2);
      await wait(page, 300);
    }
    if (a === 'patch-01') await page.getByRole('button', { name: /^Fill \d+ more/ }).click();
    else for (let i = 0; i < 5; i++) await button(page, 'Next pair').click();
    await wait(page, 300);
  }
  await wait(page, 700);
  return { x: 250, y: 130, width: 878, height: 735 };
}, { width: 1440, height: 900, scale: 1.7 });

picture('rack-callouts', async (page) => {
  await rack(page, 'Single rack');
  await button(page, 'Annotate all').click();
  await button(page, 'Title block').click();
  await button(page, 'Hide names').click();
  await store(page, 's.select([])');
  await wait(page, 500);
  await fit(page);
  return { x: 250, y: 130, width: 878, height: 735 };
}, { width: 1440, height: 900, scale: 1.7 });

picture('rack-power-tab', async (page) => {
  await rack(page, 'Single rack');
  await store(page, `const d = s.devicesAll().find((x) => x.name === 'pdu-a'); s.updateDevice(d.id, {}, { ratedAmps: 32, ratedVolts: 230 }); s.select([d.id]);`);
  await wait(page, 500);
  await button(page, 'power').click();
  await wait(page, 500);
  const b = await around(page, ['#rack-pane-inspect']);
  return { ...b, height: Math.min(b.height, 720) };
}, { width: 1440, height: 1000, scale: 2 });

picture('rack-export', async (page) => {
  await rack(page);
  await store(page, CABLES);
  await button(page, 'Export handoff').click();
  await wait(page, 600);
  return around(page, [page.getByRole('dialog', { name: 'Export handoff' })]);
}, { width: 1440, height: 1000, scale: 1.8 });

picture('labels', async (page) => {
  await rack(page);
  await store(page, CABLES);
  await store(page, `s.rackCablesAll().forEach((c, i) => s.updateRackCable(c.id, { label: c.label }, { label: 'P-' + String(i + 1).padStart(3, '0') }))`);
  await button(page, 'Export handoff').click();
  await button(page, 'Print labels…').click();
  await wait(page, 1200);
  return around(page, [page.getByRole('dialog', { name: 'Print labels' })], 12);
}, { scale: 1.45, height: 860 });

// ── Ports, parts and kinds of cable ─────────────────────────────────────────

/** A small rack of gear with ports on both sides, two power strips, and most kinds of cable. */
async function composed(page) {
  await page.getByRole('button', { name: /^Rack Designer/ }).first().click();
  await page.evaluate(async () => {
    const s = () => window.__nexmap.getState();
    const [L, M, P, K] = await Promise.all(['/src/rack/deviceLayouts.ts', '/src/model/schema.ts', '/src/model/parts.ts', '/src/model/between.ts'].map((m) => import(m)));
    const F = await import('/src/model/portFit.ts');
    s().newProject('2026-01-01T00:00:00.000Z');
    s().renameProject('Untitled NexMap Project', 'Harbour office racks');
    const rack = s().addRack('Rack A');
    s().updateRack(rack, {}, { ruHeight: 12 });
    const put = (key, name, ru) => {
      const l = L.deviceLayout(key);
      const f = L.freshLayout(l);
      s().mountNewDevice(l.type, { name, interfaces: f.interfaces, parts: f.parts, redundancy: f.redundancy, watts: l.watts, weightKg: l.weightKg, powerFeed: P.feedOfSupplies({ parts: f.parts }) }, rack, { ru, ruSpan: l.span, mount: 'rack', side: 'front', bay: 'full', depth: 'full' });
    };
    for (const g of [['panel-24-rear', 'patch-01', 12], ['switch-48-stack', 'sw-01', 11], ['switch-48-stack', 'sw-02', 10], ['firewall-2psu', 'fw-01', 9], ['server-2u-2', 'web-01', 6], ['server-1u-2', 'db-01', 5], ['san-shelf', 'san-01', 2]]) put(...g);
    for (const [feed, bay] of [['A', 'left'], ['B', 'right']])
      s().mountNewDevice('ups', { name: `PDU ${feed}`, powerFeed: feed, ratedAmps: 16, ratedVolts: 230, interfaces: Array.from({ length: 10 }, (_, i) => M.createInterface(`C13-${i + 1}`)) }, rack, { ru: 1, ruSpan: 12, mount: 'rail', side: 'rear', bay, depth: 'shallow' });
    const end = (name, port) => {
      const d = s().devicesAll().find((x) => x.name === name);
      return { deviceId: d.id, ifaceId: d.interfaces.find((i) => i.name === port).id };
    };
    const c = (a, pa, b, pb, key) => {
      const [x, y] = [end(a, pa), end(b, pb)];
      const at = (e) => F.endAt((id) => s().getDevice(id), e);
      const way = key && K.answer(at(x), at(y)).ways.find((w) => w.key === key);
      if (!s().connectRackCable(x, y, null, undefined, 5, way && { way })) throw new Error(`${a} ${pa} to ${b} ${pb}: ${s().joinRefusal()}`);
    };
    for (let i = 1; i <= 8; i++) c('patch-01', String(i), 'sw-01', `Gi1/0/${i}`);
    c('sw-01', 'Te1/1/1', 'fw-01', 'x1', 'dac');
    c('sw-02', 'Te1/1/1', 'fw-01', 'x2', 'optics-multi');
    c('sw-01', 'Stack 1', 'sw-02', 'Stack 2'); c('sw-01', 'Stack 2', 'sw-02', 'Stack 1');
    ['sw-01', 'sw-02', 'fw-01', 'web-01', 'db-01', 'san-01'].forEach((n, i) => { c('PDU A', `C13-${i + 1}`, n, 'PSU 1'); c('PDU B', `C13-${i + 1}`, n, 'PSU 2'); });
    c('sw-01', 'MGMT', 'web-01', 'MGMT'); c('sw-02', 'MGMT', 'db-01', 'MGMT');
    c('web-01', 'slot1-p1', 'db-01', 'nic0', 'copper-1g');
    s().select([]);
  });
  await button(page, 'Single rack').click();
  await wait(page, 600);
}

picture('cable-kinds', async (page) => {
  await composed(page);
  await page.getByRole('button', { name: /^Rear/ }).click();
  await page.mouse.move(2, 890);
  await wait(page, 700);
  return { x: 250, y: 130, width: 878, height: 735 };
}, { width: 1440, height: 900, scale: 1.7 });

picture('join-window', async (page) => {
  await composed(page);
  const at = async (name, port) => {
    const id = await store(page, 'const d = s.devicesAll().find((x) => x.name === a[0]); return `${d.id}:${d.interfaces.find((i) => i.name === a[1]).id}`;', [name, port]);
    const b = await page.locator(`[data-port="${id}"]`).boundingBox();
    return [b.x + b.width / 2, b.y + b.height / 2];
  };
  const [from, to] = [await at('sw-02', 'Te1/1/3'), await at('fw-01', 'port4')];
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 6 });
  await page.mouse.up();
  await page.getByTestId('join-window').waitFor();
  await wait(page, 700);
  return { x: 250, y: 130, width: 1100, height: 765 };
}, { width: 1440, height: 900, scale: 1.4 });

picture('ports-editor', async (page) => {
  await composed(page);
  await store(page, "s.select([s.devicesAll().find((d) => d.name === 'web-01').id])");
  await page.getByRole('button', { name: /^hardware$/i }).click();
  await button(page, 'Ports and parts…').click();
  const editor = page.getByTestId('port-editor');
  await editor.getByRole('button', { name: /^Back/ }).click();
  await editor.getByRole('button', { name: /^Slot 1/ }).click();
  await wait(page, 700);
  return around(page, [editor]);
}, { width: 1240, height: 780, scale: 1.4 });

// ── Take them ───────────────────────────────────────────────────────────────

const wanted = args.length ? pictures.filter((p) => args.includes(p.name)) : pictures;
if (!wanted.length) throw new Error(`No such picture. There are: ${pictures.map((p) => p.name).join(', ')}`);
let failed = 0;
for (const p of wanted) {
  for (const theme of ['light', 'dark']) {
    const { width = 1280, height = 800, scale = 1.25, mobile = false, park = true } = p;
    const context = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: scale,
      colorScheme: theme,
      isMobile: mobile,
      hasTouch: mobile,
      locale: 'en-GB',
      timezoneId: 'UTC',
      reducedMotion: 'reduce', // still frames: no half-drawn animation in a picture
    });
    await context.addInitScript((t) => {
      if (!localStorage.getItem('nexmap.theme')) localStorage.setItem('nexmap.theme', t);
    }, theme);
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    try {
      await page.goto(BASE);
      const clip = await p.steps(page);
      // Park the pointer where it shows no tooltip or hover state.
      if (park) await page.mouse.move(2, height - 2);
      await wait(page, 300);
      await writeWebp(`${p.name}-${theme}`, await page.screenshot({ type: 'png', ...(clip ? { clip } : {}) }));
    } catch (err) {
      failed++;
      console.error(`  ${p.name}-${theme} FAILED: ${String(err).split('\n').slice(0, 4).join(' | ')}`);
    }
    await context.close();
  }
}
await browser.close();
if (failed) process.exitCode = 1;
