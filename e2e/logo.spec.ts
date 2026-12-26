import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';

/**
 * A project's logo, from the file somebody chooses to the export it ends up on. What is tested
 * here needs a real browser: decoding, drawing anew, encoding and the clipboard.
 */
const FIXTURE = (name: string) => `e2e/fixtures/${name}`;
type Doc = { project: { id: string; name: string; logo?: { light?: string; dark?: string; organisation?: string } }; assets: { id: string; href: string; width: number; height: number; edge: { color: string }[] }[] };

test.beforeEach(async ({ page }) => {
  // Once: a test that loads the page again wants to find what it left.
  await page.addInitScript(() => {
    if (sessionStorage.getItem('fresh')) return;
    sessionStorage.setItem('fresh', '1');
    for (const db of ['nexmap', 'nexmap-logo']) indexedDB.deleteDatabase(db);
    localStorage.clear();
  });
});

async function openBranchOffice(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: /Branch office/ }).click();
  await expect(page.locator('g[data-id][role="button"]').first()).toBeVisible();
}
const logoWindow = (page: Page) => page.getByRole('dialog', { name: 'Logo' });
async function openLogo(page: Page) {
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('button', { name: 'Project logo…' }).click();
  await expect(logoWindow(page)).toBeVisible();
}
const doc = (page: Page) =>
  page.evaluate(() => (window as unknown as { __nexmap: { getState(): { getDocument(): unknown } } }).__nexmap.getState().getDocument()) as Promise<Doc>;
const choose = (page: Page, side: 'light' | 'dark', file: string | { name: string; mimeType: string; buffer: Buffer }) =>
  page.getByTestId(`logo-file-${side}`).setInputFiles(typeof file === 'string' ? FIXTURE(file) : file);
const has = (page: Page, side: 'light' | 'dark') => expect.poll(async () => !!(await doc(page)).project.logo?.[side]).toBe(true);
/** The colour of one pixel of a picture, 0 to 1 across and down. */
const pixelAt = (page: Page, href: string, x: number, y: number) =>
  page.evaluate(
    async ([src, fx, fy]) => {
      const img = new Image();
      img.src = src as string;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      return [...ctx.getImageData(Math.floor(c.width * (fx as number)), Math.floor(c.height * (fy as number)), 1, 1).data];
    },
    [href, x, y] as const,
  );
const dataUrl = (path: string, type: string) => `data:${type};base64,${readFileSync(path).toString('base64')}`;
async function exportAs(page: Page, format: string) {
  const dialog = page.getByRole('dialog', { name: 'Export' });
  await dialog.getByRole('button', { name: format, exact: true }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Export', exact: true }).click()]);
  return (await download.path())!;
}
const openExport = (page: Page) => page.getByRole('button', { name: 'Export', exact: true }).first().click();

test('two pictures: drawn anew, beside the name, on the exports, and each a step to undo', async ({ page }) => {
  await openBranchOffice(page);
  await openLogo(page);
  await choose(page, 'light', 'logo-on-light.svg');
  await has(page, 'light');
  await expect(logoWindow(page).getByText('The one for light backgrounds is used here too. It stands on a plate')).toBeVisible();
  await choose(page, 'dark', 'logo-on-dark.svg');
  await has(page, 'dark');
  await page.getByLabel('Organisation (optional)').fill('Quillhaven');
  await page.keyboard.press('Escape');
  await expect(logoWindow(page)).toBeHidden();

  const d = await doc(page);
  expect(d.project.logo!.organisation).toBe('Quillhaven');
  expect(d.assets).toHaveLength(2);
  for (const a of d.assets) {
    expect(a.href).toMatch(/^data:image\/(png|webp);base64,/);
    expect(a.width).toBe(2048);
    // Its margins are cut off: the hexagon touches the left edge half way down, and is solid there.
    expect((await pixelAt(page, a.href, 0.01, 0.5))[3]).toBeGreaterThan(200);
    expect((await pixelAt(page, a.href, 0.001, 0.02))[3]).toBeLessThan(60);
  }
  // A phone has no room for it beside the name.
  const beside = page.getByTestId('project-logo').first();
  if (page.viewportSize()!.width > 760) {
    await expect(page.getByRole('button', { name: 'Logo of Quillhaven. Change it' })).toBeVisible();
  } else {
    await expect(beside).toBeHidden();
    await expect(beside).toBeAttached();
  }

  await openExport(page);
  const svg = readFileSync(await exportAs(page, 'SVG'), 'utf8');
  expect(svg).toContain(d.assets[0]!.href);
  expect(svg).not.toContain(d.assets[1]!.href);
  // The picture has it in the corner: the middle of the hexagon is teal, not see-through.
  const png = await exportAs(page, 'PNG');
  const at = await page.evaluate((text) => {
    const root = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement as unknown as SVGSVGElement;
    const [x, y, w, h] = root.getAttribute('viewBox')!.split(' ').map(Number) as [number, number, number, number];
    const img = root.querySelector('[data-logo] image')!;
    const n = (a: string) => Number(img.getAttribute(a));
    return [(n('x') + n('width') * 0.055 - x) / w, (n('y') + n('height') * 0.82 - y) / h] as const;
  }, svg);
  const [r, g, b, a] = await pixelAt(page, dataUrl(png, 'image/png'), at[0], at[1]);
  expect(a).toBe(255);
  expect(g!).toBeGreaterThan(r! + 50);
  expect(b!).toBeGreaterThan(r! + 50);

  const zip = unzipSync(readFileSync(await exportAs(page, 'ZIP package')));
  expect(strFromU8(zip['documentation.html']!)).toContain(d.assets[1]!.href);
  expect(strFromU8(zip['diagram.svg']!)).toContain(d.assets[0]!.href);
  const pdf = readFileSync(await exportAs(page, 'PDF')).toString('latin1');
  expect(pdf).toMatch(/\/Subtype \/Image/);

  // The switch, remembered; and no logo where the names are left out.
  const dialog = page.getByRole('dialog', { name: 'Export' });
  await dialog.getByLabel(/Show the project’s logo/).uncheck();
  expect(readFileSync(await exportAs(page, 'SVG'), 'utf8')).not.toContain('data-logo');
  await page.keyboard.press('Escape');
  await openExport(page);
  await expect(dialog.getByLabel(/Show the project’s logo/)).not.toBeChecked();
  await dialog.getByLabel(/Show the project’s logo/).check();
  await dialog.getByLabel('Include device names').uncheck();
  await expect(dialog.getByText('Left out, because the names are.')).toBeVisible();
  expect(readFileSync(await exportAs(page, 'PNG'))).toBeTruthy();
  await page.keyboard.press('Escape');

  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+z');
  expect((await doc(page)).project.logo).toEqual({ light: d.project.logo!.light });
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.getByTestId('project-logo')).toHaveCount(0);
  expect((await doc(page)).assets).toEqual([]);
});

test('a photograph is turned upright and loses what the camera wrote into it', async ({ page }) => {
  await openBranchOffice(page);
  await openLogo(page);
  await choose(page, 'light', {
    name: 'logo.jpg', mimeType: 'image/jpeg',
    buffer: await page.evaluate(async (src) => {
      // Two colours, so that it isn't an empty picture; the camera's notes are put back in front.
      const c = document.createElement('canvas');
      [c.width, c.height] = [400, 200];
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#187850';
      ctx.fillRect(0, 0, 400, 200);
      ctx.fillStyle = '#d02040';
      ctx.fillRect(0, 0, 100, 200);
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.95));
      const bytes = new Uint8Array(await blob!.arrayBuffer());
      const old = Uint8Array.from(atob(src), (x) => x.charCodeAt(0));
      const at = old.findIndex((b, i) => b === 0xff && old[i + 1] === 0xe1);
      const exif = old.slice(at, at + 2 + ((old[at + 2]! << 8) | old[at + 3]!));
      return [0xff, 0xd8, ...exif, ...bytes.slice(2)];
    }, readFileSync(FIXTURE('logo-camera.jpg')).toString('base64')).then((b) => Buffer.from(b)),
  });
  await has(page, 'light');
  const [a] = (await doc(page)).assets;
  expect([a!.width, a!.height]).toEqual([200, 400]);
  expect((await pixelAt(page, a!.href, 0.5, 0.1))[0]).toBeGreaterThan(150); // the red end is on top
  expect(Buffer.from(a!.href.split(',')[1]!, 'base64').toString('latin1')).not.toMatch(/SECRET-META|Exif/);
  expect(a!.edge).toEqual([]);
});

test('what can’t be used is refused in plain words, and changes nothing', async ({ page }) => {
  await openBranchOffice(page);
  await openLogo(page);
  const text = (name: string, body: string, mimeType = 'image/svg+xml') => ({ name, mimeType, buffer: Buffer.from(body) });
  const SVG = 'xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"';
  const refused: [Parameters<typeof choose>[2], RegExp][] = [
    ['logo-empty.png', /nothing to see/],
    [text('x.png', ''), /file is empty/],
    [text('x.png', 'not a picture', 'image/png'), /damaged/],
    [text('x.txt', 'hello', 'text/plain'), /not a picture/],
    [text('x.gif', 'GIF89a\x01\x00\x01\x00\x00\x00\x00', 'image/gif'), /GIF/],
    [{ name: 'x.png', mimeType: 'image/png', buffer: Buffer.concat([readFileSync(FIXTURE('logo-tiny.png')).subarray(0, 60)]) }, /damaged/],
    [{ name: 'x.png', mimeType: 'image/png', buffer: Buffer.alloc(10 * 1024 * 1024 + 1) }, /10 MB at most/],
    [{ name: 'x.png', mimeType: 'image/png', buffer: Buffer.concat([readFileSync(FIXTURE('logo-tiny.png')).subarray(0, 16), Buffer.from([0, 0, 0x4e, 0x20, 0, 0, 0x4e, 0x20]), Buffer.alloc(100)]) }, /20,000 × 20,000|20.000 × 20.000/],
    [text('x.svg', `<!DOCTYPE svg [<!ENTITY a "b">]><svg ${SVG}><text>&a;</text></svg>`), /entities/],
    [text('x.svg', '<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>'), /how large it is/],
    [text('x.svg', `<svg ${SVG}></svg>`), /nothing to see/],
  ];
  for (const [file, message] of refused) {
    await choose(page, 'light', file);
    await expect(logoWindow(page).getByRole('alert')).toHaveText(message);
  }
  expect((await doc(page)).assets).toEqual([]);

  await choose(page, 'light', 'logo-moving.webp');
  await expect(logoWindow(page).getByText('This picture moves. Its first picture is used.')).toBeVisible();
  await choose(page, 'light', 'logo-tiny.png');
  await expect(logoWindow(page).getByText(/This picture is small/)).toBeVisible();
  expect((await doc(page)).assets).toHaveLength(1);
});

test('an SVG from outside runs nothing and loads nothing', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (r) => /example\.com/.test(r.url()) && asked.push(r.url()));
  await openBranchOffice(page);
  await openLogo(page);
  await choose(page, 'light', {
    name: 'x.svg', mimeType: 'image/svg+xml',
    buffer: Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 10" onload="window.hacked=1"><script>window.hacked=1</script><style>@import url(https://example.com/a.css);</style>
       <image href="https://example.com/a.png" width="9" height="9"/><rect x="10" width="20" height="10" fill="#0f766e"/></svg>`,
    ),
  });
  await has(page, 'light');
  const [a] = (await doc(page)).assets;
  expect([a!.width, a!.height]).toEqual([2048, 1022]);
  expect(await page.evaluate(() => 'hacked' in window)).toBe(false);
  expect(asked).toEqual([]);
});

test('drop and paste', async ({ page }) => {
  await openBranchOffice(page);
  await openLogo(page);
  const send = (target: string, kind: 'drop' | 'paste') =>
    page.evaluate(
      ([sel, type, body]) => {
        const data = new DataTransfer();
        data.items.add(new File([body!], 'logo.svg', { type: 'image/svg+xml' }));
        const el = document.querySelector(sel!)!;
        const e = type === 'drop' ? new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data }) : new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data });
        // Firefox makes the event without its data.
        if (type === 'paste' && !(e as ClipboardEvent).clipboardData?.files.length) Object.defineProperty(e, 'clipboardData', { value: data });
        el.dispatchEvent(e);
        return e.defaultPrevented;
      },
      [target, kind, readFileSync(FIXTURE('logo-on-light.svg'), 'utf8')],
    );
  expect(await send('[data-testid="logo-dark"]', 'drop')).toBe(true);
  await has(page, 'dark');
  // Pasted anywhere in the window it goes where there is none.
  expect(await send('[role="dialog"]', 'paste')).toBe(true);
  await has(page, 'light');
  // The same picture for both is there once.
  expect((await doc(page)).assets).toHaveLength(1);
  await expect(page.locator('g[data-id][role="button"]')).toHaveCount(10); // nothing reached the canvas
});

test('new projects start with it, another project can take it over, and a locked one doesn’t show it', async ({ page }) => {
  await openBranchOffice(page);
  await openLogo(page);
  await choose(page, 'light', 'logo-on-light.svg');
  await has(page, 'light');
  await logoWindow(page).getByLabel(/Use for new projects/).check();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText(/^Autosaved|Saved/).first()).toBeVisible();
  const first = await doc(page);
  await page.waitForTimeout(1200); // past the autosave

  await page.reload();
  await expect(page.getByRole('dialog', { name: 'Recover your work?' })).toBeVisible();
  await expect(page.getByRole('dialog').getByTestId('project-logo')).toHaveCount(1);
  await page.getByRole('button', { name: 'Start fresh' }).click();
  await page.getByRole('button', { name: /^Small office|^Branch office/ }).first().click();
  await expect.poll(async () => (await doc(page)).project.logo?.light).toBeTruthy();
  const second = await doc(page);
  expect(second.project.id).not.toBe(first.project.id);
  expect(second.assets[0]!.href).toBe(first.assets[0]!.href);

  await openLogo(page);
  await logoWindow(page).getByLabel(/Use for new projects/).uncheck();
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect.poll(async () => (await doc(page)).assets.length).toBe(0);
  await page.getByRole('button', { name: 'Use the logo of another project…' }).click();
  await page.getByRole('list', { name: 'Other projects with a logo' }).getByRole('button').first().click();
  await expect.poll(async () => (await doc(page)).assets[0]?.href).toBe(first.assets[0]!.href);
  await page.getByRole('button', { name: 'Done' }).click();

  // The same draft, of a project with a password: no logo on its card, and none to take.
  await page.evaluate(
    (id) =>
      new Promise<void>((done) => {
        const open = indexedDB.open('nexmap');
        open.onsuccess = () => {
          const store = open.result.transaction('drafts', 'readwrite').objectStore('drafts');
          const get = store.get(id);
          get.onsuccess = () => {
            store.put({ ...get.result, protected: true }).onsuccess = () => {
              open.result.close();
              done();
            };
          };
        };
      }),
    first.project.id,
  );
  await openLogo(page);
  await page.getByRole('button', { name: 'Use the logo of another project…' }).click();
  await expect(page.getByText('No other project in this browser has a logo.')).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('button', { name: 'Autosaved projects…' }).click();
  await expect(page.getByRole('dialog', { name: 'Recover your work?' })).toBeVisible();
  await expect(page.getByRole('dialog').getByTestId('project-logo')).toHaveCount(0);
});

test('racks: on the PDF and the picture, not when their names are hidden', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^Rack Designer/ }).first().click();
  await page.getByRole('button', { name: /^Home media/ }).first().click();
  await openLogo(page);
  await choose(page, 'light', 'logo-wide-white.png');
  await has(page, 'light');
  expect((await doc(page)).assets[0]!.edge[0]!.color).toBe('#ffffff');
  await page.getByRole('button', { name: 'Done' }).click();
  await page.keyboard.press('ControlOrMeta+e');
  const drawer = page.getByRole('dialog', { name: 'Export handoff' });
  await expect(drawer.getByLabel(/Show the project’s logo/)).toBeChecked();
  const get = async (name: string) => {
    const [d] = await Promise.all([page.waitForEvent('download'), drawer.getByRole('button', { name, exact: true }).last().click()]);
    return readFileSync((await d.path())!);
  };
  const height = (png: Buffer) => png.readUInt32BE(20);
  const images = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Subtype \/Image/g) ?? []).length;
  const [png, pdf] = [await get('PNG'), await get('PDF')];
  await drawer.getByLabel(/Show the project’s logo/).uncheck();
  expect(height(png)).toBeGreaterThan(height(await get('PNG')));
  expect(images(pdf)).toBeGreaterThan(images(await get('PDF')));
  await page.evaluate(() => {
    const s = (window as unknown as { __nexmap: { getState(): { racksAll(): { id: string }[]; updateRack(id: string, a: unknown, b: unknown): void } } }).__nexmap.getState();
    for (const r of s.racksAll()) s.updateRack(r.id, {}, { hideFaceplateText: true });
  });
  await expect(drawer.getByText('Left out, because names are hidden on these racks.')).toBeVisible();
});
