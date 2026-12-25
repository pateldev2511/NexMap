import { expect, test, type Page } from '@playwright/test';
import { openTenSites, type SitesWindow } from './sites';
import { boxOf, touchInput } from './support';

/** A network of ten sites: the overview, one site by itself, and tidying by site. */

const overview = (page: Page) => page.getByRole('region', { name: 'Sites overview' });
const card = (page: Page, name: string) => overview(page).getByRole('button', { name: new RegExp(`^${name}\\. `) });
const nodes = (page: Page) => page.locator('g[data-id][role="button"]');
const design = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as SitesWindow).__nexmap.getState();
    return JSON.stringify([s.devicesAll(), s.linksAll(), s.objectsAll()]);
  });
const openOverview = async (page: Page) => {
  await page.getByRole('toolbar', { name: 'Canvas tools' }).getByRole('button', { name: 'Sites overview' }).click();
  await expect(overview(page)).toBeVisible();
};
const tidy = async (page: Page) => {
  await overview(page).getByRole('button', { name: 'Tidy up by site…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Tidy up by site' });
  await expect(dialog.getByRole('status')).toContainText('10 sites, 88 devices.');
  await dialog.getByRole('button', { name: 'Tidy up', exact: true }).click();
  await expect(page.getByText('Put 10 sites in order. Undo puts everything back.').first()).toBeVisible();
};

test('the overview shows each site, and opening one shows its own drawing as it was', async ({ page }) => {
  await openTenSites(page);
  const before = await design(page);
  await openOverview(page);
  await overview(page).getByRole('button', { name: 'Map', exact: true }).click();
  await expect(overview(page).locator('[data-site]')).toHaveCount(11);
  await expect(card(page, 'Head office')).toHaveAttribute('aria-label', /28 devices, 15 more in racks\. .*Links to .*Recovery site \(2\)/);
  await expect(card(page, 'Cedar branch')).toContainText('Error');

  await card(page, 'Recovery site').click();
  await expect(overview(page)).toHaveCount(0);
  await expect(nodes(page)).toHaveCount(12);
  const bar = page.getByRole('region', { name: 'Site shown' });
  await expect(bar.getByLabel('Site shown')).toHaveValue('loc:loc-dr');

  // Where a link goes on, and there.
  await bar.getByRole('button', { name: '4 links to others' }).click();
  await bar.getByRole('button', { name: /^dr-core-1 to hq-core-1/ }).click();
  await expect(bar.getByLabel('Site shown')).toHaveValue('loc:loc-hq');
  await expect(page.locator('g[data-id="d-hq-core-1"][role="button"]')).toBeVisible();

  await bar.getByRole('button', { name: 'Show everything' }).click();
  await expect(bar).toHaveCount(0);
  await expect.poll(() => nodes(page).count()).toBeGreaterThan(28);
  expect(await design(page)).toBe(before);
});

test('tidying puts each site together, in one step to undo', async ({ page }) => {
  await openTenSites(page);
  const before = await design(page);
  await openOverview(page);
  await tidy(page);
  const apart = await page.evaluate(() => {
    const s = (window as unknown as SitesWindow).__nexmap.getState();
    const frames = s.objectsAll().filter((o) => o.kind === 'shape');
    const inside = (o: (typeof frames)[number]) => s.devicesAll().filter((d) => d.x > o.x && d.x < o.x + o.width && d.y > o.y && d.y < o.y + o.height).length;
    return { frames: frames.length, devices: frames.map(inside).sort((a, b) => a - b) };
  });
  expect(apart).toEqual({ frames: 10, devices: [6, 6, 6, 6, 6, 6, 6, 6, 12, 28] });
  await page.getByRole('button', { name: 'Undo', exact: true }).last().click();
  expect(await design(page)).toBe(before);
});

test('is worked with the keyboard alone', { tag: '@desktop' }, async ({ page }) => {
  await openTenSites(page);
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('Sites overview');
  await page.keyboard.press('Enter');
  await expect(overview(page)).toBeFocused();
  await card(page, 'Alder branch').focus();
  await page.keyboard.press('ArrowRight');
  await expect(card(page, 'Head office')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(nodes(page)).toHaveCount(28);

  // Straight to one by name.
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('Go to Elm');
  await page.keyboard.press('Enter');
  await expect(nodes(page)).toHaveCount(6);

  // Nothing typed in the overview reaches the canvas under it.
  const before = await design(page);
  await page.getByRole('region', { name: 'Site shown' }).getByRole('button', { name: 'All sites' }).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
  await page.keyboard.press('Escape');
  await expect(overview(page)).toHaveCount(0);
  expect(await design(page)).toBe(before);
});

test('finds a site by its name or by a device in it', async ({ page }) => {
  await openTenSites(page);
  await openOverview(page);
  const find = overview(page).getByRole('searchbox', { name: 'Find a site or a device' });
  await overview(page).getByRole('button', { name: 'List', exact: true }).click();
  await find.fill('198.51.100.65');
  await expect(overview(page).getByRole('listitem')).toHaveCount(1);
  await expect(overview(page).getByRole('listitem')).toContainText('Has cedar-rtr');
  await find.fill('nowhere');
  await expect(overview(page).getByText('No site or device has that name.')).toBeVisible();
  await find.fill('maple');
  await find.press('Enter');
  await expect(nodes(page)).toHaveCount(6);
});

test('dragging the map moves it as one picture, and opens nothing', { tag: '@desktop' }, async ({ page }) => {
  await openTenSites(page);
  await openOverview(page);
  const map = page.getByTestId('sites-map');
  await page.waitForTimeout(300); // the first fit
  const was = await boxOf(card(page, 'Head office'));
  // Only the picture's own place changes: no card or line is drawn again.
  await map.evaluate((el) => {
    const w = window as unknown as { __drawn: number };
    w.__drawn = 0;
    new MutationObserver((all) => (w.__drawn += all.length)).observe(el.firstElementChild!, { subtree: true, childList: true, characterData: true, attributes: true });
  });
  // From the middle of a card, as people do.
  await page.mouse.move(was.x + 60, was.y + 30);
  await page.mouse.down();
  await page.mouse.move(was.x + 100, was.y + 60, { steps: 5 });
  // What is under the pointer lights up its links once; after that nothing does.
  const from = await page.evaluate(() => (window as unknown as { __drawn: number }).__drawn);
  await page.mouse.move(was.x + 260, was.y + 130, { steps: 30 });
  expect(await page.evaluate(() => (window as unknown as { __drawn: number }).__drawn)).toBeLessThan(from + 40); // the picture's own attributes
  await page.mouse.up();
  await expect.poll(async () => Math.round((await boxOf(card(page, 'Head office'))).x - was.x)).toBeGreaterThan(150);
  await expect(overview(page)).toBeVisible();
});

test('a design without places says how to get some', async ({ page }) => {
  await openTenSites(page, (doc) => {
    doc.locations = [];
    for (const d of doc.devices) delete d.locationId;
    for (const r of doc.racks) delete r.locationId;
  });
  await openOverview(page);
  await expect(overview(page).getByRole('heading', { name: 'No device has a site yet' })).toBeVisible();
  await overview(page).getByRole('button', { name: 'Back to the diagram' }).click();
  await expect(overview(page)).toHaveCount(0);
});

test('a device added while a site is open is seen, and can be put in it', async ({ page }) => {
  await openTenSites(page);
  await openOverview(page);
  await card(page, 'Elm branch').click();
  await page.evaluate(() => {
    const s = (window as unknown as { __nexmap: { getState(): { addDeviceAt(t: string, x: number, y: number): string; devicesAll(): { name: string; x: number; y: number }[] } } }).__nexmap.getState();
    const near = s.devicesAll().find((d) => d.name === 'elm-sw')!;
    s.addDeviceAt('camera', near.x + 120, near.y);
  });
  await expect(nodes(page)).toHaveCount(7);
  await page.getByRole('button', { name: 'Put 1 new device in Elm branch' }).click();
  await expect(page.getByRole('button', { name: /^Put 1 new device/ })).toHaveCount(0);
  await expect(nodes(page)).toHaveCount(7);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 780 }, hasTouch: true });

  test('it starts as a list, the map follows a finger, and nothing is wider than the screen', async ({ page }) => {
    await openTenSites(page);
    await openOverview(page);
    await expect(overview(page).getByRole('list', { name: 'Sites' }).getByRole('listitem')).toHaveCount(11);
    await overview(page).getByRole('button', { name: 'Map', exact: true }).click();
    await page.waitForTimeout(300);
    const was = await boxOf(card(page, 'Head office'));
    const touch = await touchInput(page);
    const at = { x: 195, y: 420 };
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
    for (const dy of [20, 50, 80]) await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: at.x, y: at.y + dy }] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(async () => (await boxOf(card(page, 'Head office'))).y - was.y).toBeGreaterThan(50);

    await overview(page).getByRole('button', { name: 'List', exact: true }).click();
    await card(page, 'Elm branch').click();
    const bar = page.getByRole('region', { name: 'Site shown' });
    const b = await boxOf(bar);
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(390);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
