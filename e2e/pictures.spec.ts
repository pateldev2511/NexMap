import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

/**
 * The picture pipeline (src/pictures), tried as an attacker would and in a real browser: files
 * that lie, explode, never end or bring something along. Through the Logo window, its first user.
 */
const FIXTURE = (name: string) => `e2e/fixtures/${name}`;
type Asset = { id: string; kind: string; href: string; width: number; height: number };
type Doc = { project: { logo?: { light?: string } }; assets: Asset[] };

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('fresh')) return;
    sessionStorage.setItem('fresh', '1');
    for (const db of ['nexmap', 'nexmap-logo']) indexedDB.deleteDatabase(db);
    localStorage.clear();
  });
});

async function openLogo(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: /Branch office/ }).click();
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('button', { name: 'Project logo…' }).click();
  await expect(page.getByRole('dialog', { name: 'Logo' })).toBeVisible();
}
const doc = (page: Page) =>
  page.evaluate(() => (window as unknown as { __nexmap: { getState(): { getDocument(): unknown } } }).__nexmap.getState().getDocument()) as Promise<Doc>;
const choose = (page: Page, name: string, mimeType: string, buffer: Buffer | string) =>
  page.getByTestId('logo-file-light').setInputFiles({ name, mimeType, buffer: Buffer.from(buffer) });
const alert = (page: Page) => page.getByRole('dialog', { name: 'Logo' }).getByRole('alert');

function crc(b: Buffer): Buffer {
  let c = ~0;
  for (const x of b) {
    c ^= x;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  const out = Buffer.alloc(4);
  out.writeUInt32BE(~c >>> 0);
  return out;
}
const chunk = (kind: string, data: Buffer) => {
  const body = Buffer.concat([Buffer.from(kind), data]);
  const n = Buffer.alloc(4);
  n.writeUInt32BE(data.length);
  return Buffer.concat([n, body, crc(body)]);
};
/** A PNG whose header says `w`×`h` and whose pixels are `rows` bytes of the caller's. */
function png(w: number, h: number, rows: Buffer, more: Buffer[] = []): Buffer {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), ...more, chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
/** Left half red, right half blue. */
function halves(w: number, h: number): Buffer {
  const row = Buffer.alloc(1 + w * 3);
  for (let x = 0; x < w; x++) row.set(x < w / 2 ? [200, 0, 0] : [0, 0, 200], 1 + x * 3);
  return Buffer.concat(Array.from({ length: h }, () => row));
}
const SVG = (inner: string, attrs = 'viewBox="0 0 100 100"') => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ${attrs}>${inner}</svg>`;

test('NexMap draws an SVG as the browser would, without ever giving it the SVG', async ({ page }) => {
  await openLogo(page);
  const source = readFileSync(FIXTURE('svg-features.svg'), 'utf8');
  await choose(page, 'x.svg', 'image/svg+xml', source);
  await expect.poll(async () => (await doc(page)).assets.length).toBe(1);
  const [a] = (await doc(page)).assets;
  expect([a!.width, a!.height]).toEqual([2048, 1365]);
  const { mean, far } = await page.evaluate(
    async ([mine, theirs, w, h]) => {
      const read = async (src: string) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const c = document.createElement('canvas');
        [c.width, c.height] = [w as number, h as number];
        const ctx = c.getContext('2d', { willReadFrequently: true })!;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        return ctx.getImageData(0, 0, c.width, c.height).data;
      };
      const [x, y] = [await read(mine as string), await read(theirs as string)];
      let [sum, off] = [0, 0];
      for (let i = 0; i < x.length; i += 4) {
        const d = Math.max(Math.abs(x[i]! - y[i]!), Math.abs(x[i + 1]! - y[i + 1]!), Math.abs(x[i + 2]! - y[i + 2]!));
        sum += d;
        if (d > 60) off++;
      }
      return { mean: (sum * 4) / x.length, far: (off * 4) / x.length };
    },
    [a!.href, `data:image/svg+xml,${encodeURIComponent(source.replace(' width="300" height="200"', ` width="${a!.width}" height="${a!.height}"`))}`, a!.width, a!.height] as const,
  );
  expect(mean).toBeLessThan(1);
  expect(far).toBeLessThan(0.002);
  // Nothing of it is in the page.
  expect(await page.evaluate(() => document.documentElement.innerHTML.includes('svg-features') || !!document.querySelector('#special, #kb'))).toBe(false);
});

test('files that lie, explode or bring something along', async ({ page }) => {
  await openLogo(page);
  const good = png(300, 100, halves(300, 100));
  const refused = async (what: string, message: RegExp, ...file: [string, string, Buffer | string]) => {
    await choose(page, ...file);
    await expect(alert(page), what).toHaveText(message, { timeout: 15_000 });
  };
  await refused('49 million pixels in 50 KB', /nothing to see/, 'a.png', 'image/png', png(7000, 7000, Buffer.alloc(7000 * 21_001)));
  await refused('a header over the limit', /300,000 × 20/, 'a.png', 'image/png', png(300_000, 20, Buffer.alloc(100)));
  await refused('too many pixels', /9,000 × 9,000/, 'a.png', 'image/png', png(9000, 9000, Buffer.alloc(100)));
  await refused('no end', /its end is missing/, 'a.png', 'image/png', good.subarray(0, good.length - 20));
  await refused('a GIF called PNG', /This is a GIF picture/, 'a.png', 'image/png', 'GIF89a\x01\x00\x01\x00');
  await refused('a PDF', /This is a PDF/, 'a.svg', 'image/svg+xml', '%PDF-1.7');
  await refused('HTML called SVG', /damaged/, 'a.svg', 'image/svg+xml', '<!doctype html><svg onload=x()>');
  await refused('entities', /entities/, 'a.svg', 'image/svg+xml', `<!DOCTYPE svg [<!ENTITY a "aa"><!ENTITY b "&a;&a;">]>${SVG('<text>&b;</text>')}`);
  const levels = Array.from({ length: 12 }, (_, i) => `<g id="g${i + 1}">${`<use href="#g${i}"/>`.repeat(12)}</g>`).join('');
  await refused('use in use in use', /too much in it/, 'a.svg', 'image/svg+xml', SVG(`<defs><g id="g0"><rect width="9" height="9"/></g>${levels}</defs><use href="#g12"/>`));
  await refused('a loop', /nothing to see/, 'a.svg', 'image/svg+xml', SVG('<g id="a"><use href="#b"/></g><g id="b"><use href="#a"/></g>'));
  await refused('a huge part with nothing in it', /nothing to see/, 'a.svg', 'image/svg+xml', SVG('<rect width="1" height="1"/>', 'viewBox="-1e11 -1e11 2e11 2e11"'));
  expect((await doc(page)).assets).toEqual([]);

  // Behind the end of the picture hangs a script and a ZIP: neither gets through.
  await choose(page, 'a.png', 'image/png', Buffer.concat([good, Buffer.from('<script>alert("SMUGGLED")</script>PK\x03\x04SMUGGLED')]));
  await expect.poll(async () => (await doc(page)).assets.length).toBe(1);
  const kept = (await doc(page)).assets[0]!;
  expect([kept.width, kept.height]).toEqual([300, 100]);
  expect(Buffer.from(kept.href.split(',')[1]!, 'base64').toString('latin1')).not.toContain('SMUGGLED');

  // Filters are not drawn, so an endless one costs nothing. Fine dashes on a long line neither.
  const blur = '<filter id="f" x="-9" y="-9" width="99" height="99">' + '<feGaussianBlur stdDeviation="9999"/><feTurbulence numOctaves="9999"/>'.repeat(500) + '</filter>';
  await choose(page, 'a.svg', 'image/svg+xml', SVG(`${blur}<g filter="url(#f)"><rect width="50" height="50" fill="#0f766e"/></g><path d="M0 90H1e9" stroke="#000" stroke-width="5" stroke-dasharray=".00001"/>`));
  await expect(page.getByText('An effect in this SVG, such as a shadow, was left out.')).toBeVisible({ timeout: 15_000 });
});

test('a drawing that never ends is ended, and the page goes on meanwhile', async ({ page }) => {
  test.slow();
  await openLogo(page);
  let x = 7;
  const next = () => (x = (x * 1103515245 + 12345) % 2147483648) % 1000;
  const tangle = `M0 0${Array.from({ length: 60_000 }, () => `L${next()} ${next()}`).join('')}`;
  const heavy = SVG(`<defs><path id="p" d="${tangle}"/></defs>${'<use href="#p" fill-rule="evenodd" stroke="#123456" stroke-width="3" stroke-linejoin="round" opacity=".5"/>'.repeat(70)}`, 'viewBox="0 0 1000 1000"');
  await page.evaluate(() => {
    const w = window as unknown as { gaps: number[] };
    w.gaps = [];
    let last = performance.now();
    const tick = () => {
      const now = performance.now();
      w.gaps.push(now - last);
      last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await choose(page, 'a.svg', 'image/svg+xml', heavy);
  await expect(page.getByText('Reading the picture…')).toBeVisible();
  await expect(alert(page)).toHaveText(/takes too long to draw/, { timeout: 25_000 });
  const worst = await page.evaluate(() => Math.max(...(window as unknown as { gaps: number[] }).gaps.slice(5)));
  expect(worst).toBeLessThan(1500); // the drawing itself takes far longer than that

  // Closing the window ends the work too, and the next picture comes through at once.
  await choose(page, 'a.svg', 'image/svg+xml', heavy);
  await expect(page.getByText('Reading the picture…')).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('button', { name: 'Project logo…' }).click();
  await choose(page, 'a.png', 'image/png', png(300, 100, halves(300, 100)));
  await expect.poll(async () => (await doc(page)).assets.length, { timeout: 5000 }).toBe(1);
});

test('a browser that can’t draw in a worker does the same on the page', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { Worker?: unknown }).Worker = undefined;
    (window as unknown as { OffscreenCanvas?: unknown }).OffscreenCanvas = undefined;
  });
  await openLogo(page);
  await choose(page, 'a.svg', 'image/svg+xml', readFileSync(FIXTURE('logo-on-light.svg')));
  await expect.poll(async () => (await doc(page)).assets.length).toBe(1);
  await expect(page.getByTestId('logo-light').getByTestId('project-logo')).toBeVisible();
  expect((await doc(page)).assets[0]!.width).toBe(2048);
  await choose(page, 'a.png', 'image/png', png(300, 100, halves(300, 100)).subarray(0, 90));
  await expect(alert(page)).toHaveText(/its end is missing/);
});

test('a project from somebody else: a picture that isn’t what it says stays in the file and is not shown', async ({ page }) => {
  await openLogo(page);
  await choose(page, 'a.svg', 'image/svg+xml', readFileSync(FIXTURE('logo-on-light.svg')));
  await expect.poll(async () => (await doc(page)).assets.length).toBe(1);
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByTestId('project-logo').first()).toBeAttached(); // hidden on a phone, for want of room
  const mine = await doc(page);
  const open = async (d: unknown) => {
    await page.getByTestId('open-file-input').setInputFiles({ name: 'x.nexmap', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(d)) });
    const ask = page.getByRole('button', { name: 'Discard changes' });
    await ask.click({ timeout: 2000 }).catch(() => undefined);
  };
  const other = png(300, 100, halves(300, 100)).toString('base64');
  const swapped = { ...mine, project: { ...mine.project, id: 'p2', name: 'Swapped' }, assets: [{ ...mine.assets[0]!, href: `data:image/png;base64,${other}` }] };
  await open(swapped);
  await expect(page.getByLabel('Project name')).toHaveValue('Swapped');
  await page.waitForTimeout(800);
  await expect(page.getByTestId('project-logo')).toHaveCount(0);
  expect((await doc(page)).assets).toEqual(swapped.assets);
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('button', { name: 'Project logo…' }).click();
  await expect(page.getByText('A logo in this project is damaged. It stays in the file, and is not shown.')).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
  await open({ ...mine, project: { ...mine.project, id: 'p3', name: 'Sound' } });
  await expect(page.getByLabel('Project name')).toHaveValue('Sound');
  await expect(page.getByTestId('project-logo').first()).toBeAttached(); // hidden on a phone, for want of room
});
