import { test, expect, type Page } from '@playwright/test';

/**
 * Looking after rooms with several racks, from where a person looks for it: a room's own sign
 * and menu, its details, the list of rooms, the keyboard and a finger. Each action is undone,
 * and what is left is there again after a reload. Run at full speed and on a slow machine.
 */
type S = {
  racksInOrder(): { id: string; name: string; locationId?: string }[];
  locationsAll(): { id: string; name: string; parentId?: string; kind: string }[];
  devicesAll(): { id: string; name: string; rackId?: string }[];
};
/** Rooms with their racks, by the names the row shows, left to right. */
const signs = (page: Page) =>
  page.evaluate(() => {
    const at = (e: Element) => e.getBoundingClientRect().left;
    const rooms = [...document.querySelectorAll('[data-area]')].sort((a, b) => at(a) - at(b));
    const racks = [...document.querySelectorAll('[data-rack-sign]')].sort((a, b) => at(a) - at(b));
    const s = (window as unknown as { __nexmap: { getState(): S } }).__nexmap.getState();
    const name = new Map(s.racksInOrder().map((r) => [r.id, r.name]));
    return rooms.map((r) => {
      const b = r.getBoundingClientRect();
      const inIt = racks.filter((k) => at(k) >= b.left && at(k) < b.right).map((k) => name.get(k.getAttribute('data-rack-sign')!));
      return `${r.getAttribute('aria-label')!.replace('Room: ', '')}: ${inIt.join(' ')}`.trim();
    });
  });
const shows = (page: Page, rooms: string[]) => expect.poll(() => signs(page), { timeout: 15_000 }).toEqual(rooms);
const room = (page: Page, name: string) => page.getByRole('region', { name: `Room: ${name}`, exact: true });
const sign = (page: Page, rack: string) => page.locator(`[data-rack-sign][aria-label^="${rack}, "]`);
/** The bar that says how many are picked (it is announced in the same words). */
const picked = (page: Page, text: string) => page.locator('[data-canvas-chrome]').getByText(text, { exact: true });
const canvas = (page: Page) => page.locator('[data-canvas-surface]');
const pause = (page: Page) => page.waitForTimeout(250); // a person looks before they go on
const undo = (page: Page) => page.keyboard.press('ControlOrMeta+z');
const redo = (page: Page) => page.keyboard.press('ControlOrMeta+Shift+z');

async function menu(page: Page, of: string, item: string | RegExp) {
  await page.getByRole('button', { name: `More for ${of}`, exact: true }).first().click();
  await pause(page);
  await page.getByRole('menuitem', { name: item }).click();
}
async function hold(page: Page, rack: string, to: { x: number; y: number }) {
  const b = (await sign(page, rack).boundingBox())!;
  await page.mouse.move(b.x + 12, b.y + b.height / 2);
  await page.mouse.down();
  await pause(page);
  await page.mouse.move(b.x + 40, b.y + 40, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await pause(page);
}
async function under(page: Page, name: string, across = 0.5) {
  const b = (await room(page, name).boundingBox())!;
  const c = (await canvas(page).boundingBox())!;
  return { x: b.x + b.width * across, y: Math.min(b.y + b.height + 60, c.y + c.height - 120) };
}
async function reload(page: Page) {
  await expect(page.getByText(/^Autosaved/)).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1500); // the last edit is saved a moment after it is made
  await page.reload();
  // The project is offered again, and opens in the designer it was in.
  await page.getByRole('button', { name: 'Recover', exact: true }).click({ timeout: 30_000 });
  await expect(canvas(page)).toBeVisible({ timeout: 30_000 });
}
async function start(page: Page, example: RegExp, slow: number) {
  await page.goto('/');
  await page.getByRole('button', { name: /^Rack Designer/ }).first().click();
  await page.getByRole('button', { name: example }).first().click();
  await expect(page.locator('[data-area]').first()).toBeVisible();
  if (slow > 1 && page.context().browser()?.browserType().name() === 'chromium') await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: slow });
  await pause(page);
}

for (const slow of [1, 8]) {
  test.describe(slow > 1 ? `on a machine ${slow} times slower` : 'at full speed', () => {
    test.setTimeout(slow > 1 ? 240_000 : 60_000);
    test.skip(({ browserName }) => slow > 1 && browserName !== 'chromium', 'only Chromium can be slowed down');
    const EXAMPLE = /^Server room with three racks/;
    const START = ['Server room: Network Servers Storage', 'Workshop: Workshop'];

    test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width: 1500, height: 1000 });
      await start(page, EXAMPLE, slow);
    });

    test('racks are added to a room by its plus, several at once, and are there after a reload', async ({ page }) => {
      await page.getByRole('button', { name: 'Add a rack to Server room' }).first().click();
      const dialog = page.getByRole('dialog', { name: 'Add a rack' });
      await expect(dialog.getByLabel('Room').locator('option:checked')).toHaveText(/Server room/);
      await dialog.getByLabel('Name').fill('Spare 1');
      await dialog.getByLabel('How many').fill('3');
      await expect(dialog.getByRole('status')).toHaveText('Spare 1, Spare 2, Spare 3');
      await dialog.getByRole('button', { name: 'Add 3 racks' }).click();
      const now = ['Server room: Network Servers Storage Spare 1 Spare 2 Spare 3', 'Workshop: Workshop'];
      await shows(page, now);
      await undo(page);
      await shows(page, START);
      await redo(page);
      await shows(page, now);
      await reload(page);
      await shows(page, now);
    });

    test('a new room is empty until a rack or gear is put in it, and stays', async ({ page }) => {
      await page.getByRole('button', { name: '+ Room', exact: true }).click();
      await page.getByLabel('Name', { exact: true }).fill('Reception');
      await page.keyboard.press('Enter');
      await shows(page, [...START, 'Reception:']);
      await reload(page);
      await shows(page, [...START, 'Reception:']);

      // Gear from the library, dropped where there is no rack to take it.
      const at = await under(page, 'Reception');
      await page.getByRole('button', { name: /^24-port switch/ }).click();
      await page.mouse.move(at.x, at.y + 60);
      await expect(page.getByTestId('room-preview')).toBeVisible();
      await page.mouse.click(at.x, at.y + 100);
      const dialog = page.getByRole('dialog', { name: 'Add a rack' });
      await expect(dialog).toContainText('the 24-port switch goes in it');
      await dialog.getByRole('radio', { name: 'On a wall' }).click();
      await dialog.getByLabel('Name').fill('Desk');
      await dialog.getByRole('button', { name: 'Add rack', exact: true }).click();
      await shows(page, [...START, 'Reception: Desk']);
      const inDesk = () => page.evaluate(() => {
        const s = (window as unknown as { __nexmap: { getState(): S } }).__nexmap.getState();
        const desk = s.racksInOrder().find((r) => r.name === 'Desk');
        return desk ? s.devicesAll().filter((d) => d.rackId === desk.id).length : -1;
      });
      expect(await inDesk()).toBe(1);
      await undo(page); // the rack and what is in it are one step
      await shows(page, [...START, 'Reception:']);
      expect(await inDesk()).toBe(-1);
    });

    test('racks are picked with Shift and Ctrl and dragged to another room together', async ({ page }) => {
      await sign(page, 'Network').click({ modifiers: ['Shift'] });
      await pause(page);
      await sign(page, 'Storage').click({ modifiers: ['Shift'] });
      await expect(picked(page, '3 racks picked')).toBeVisible();
      await sign(page, 'Servers').click({ modifiers: ['ControlOrMeta'] });
      await expect(picked(page, '2 racks picked')).toBeVisible();
      await hold(page, 'Storage', await under(page, 'Workshop', 0.95));
      await expect(page.getByText('to Workshop').locator('visible=true').first()).toBeVisible();
      await expect(page.getByTestId('rack-slot')).toBeVisible();
      await page.mouse.up();
      await shows(page, ['Server room: Servers', 'Workshop: Workshop Network Storage']);
      await undo(page);
      await shows(page, START);
    });

    test('a box round racks picks them; Escape lets go of a drag and then of the pick', async ({ page }) => {
      const [a, b] = [(await sign(page, 'Network').boundingBox())!, (await sign(page, 'Servers').boundingBox())!];
      await page.keyboard.down('Shift');
      await page.mouse.move(a.x - 8, a.y + a.height + 160);
      await page.mouse.down();
      await page.mouse.move(b.x + 40, a.y + a.height + 60, { steps: 6 });
      await expect(page.getByTestId('rack-box')).toBeVisible();
      await page.mouse.up();
      await page.keyboard.up('Shift');
      await expect(picked(page, '2 racks picked')).toBeVisible();
      await hold(page, 'Network', await under(page, 'Workshop'));
      await page.keyboard.press('Escape');
      await pause(page);
      await page.mouse.up();
      await pause(page);
      await shows(page, START);
      await expect(picked(page, '2 racks picked')).toBeVisible();
      await canvas(page).focus();
      await page.keyboard.press('Escape');
      await expect(picked(page, '2 racks picked')).toHaveCount(0);
    });

    test('picked racks go to a room from the menu, or become one', async ({ page }) => {
      await menu(page, 'the rack Servers', 'Pick it, to do more at once');
      await page.getByRole('button', { name: 'Move to room…' }).click();
      const dialog = page.getByRole('dialog', { name: 'Move Servers to' });
      await dialog.getByRole('button', { name: /^Workshop/ }).click();
      await shows(page, ['Server room: Network Storage', 'Workshop: Workshop Servers']);
      await undo(page);
      await sign(page, 'Servers').click({ modifiers: ['ControlOrMeta'] });
      await sign(page, 'Storage').click({ modifiers: ['ControlOrMeta'] });
      await page.getByRole('button', { name: /^Make a room of these/ }).click();
      await page.getByLabel('Name', { exact: true }).fill('Cold room');
      await page.keyboard.press('Enter');
      await shows(page, ['Server room: Network', 'Cold room: Servers Storage', 'Workshop: Workshop']);
      await undo(page);
      await shows(page, START);
    });

    test('a room is renamed in place while it is the only one shown', async ({ page }) => {
      await page.getByRole('button', { name: 'Look at Server room alone' }).first().click();
      await shows(page, ['Server room: Network Servers Storage']);
      await room(page, 'Server room').getByRole('button', { name: 'Server room', exact: true }).dblclick();
      await page.getByLabel('New name for Server room').fill('Machine room');
      await page.keyboard.press('Enter');
      await shows(page, ['Machine room: Network Servers Storage']);
      await room(page, 'Machine room').getByRole('button', { name: 'Machine room', exact: true }).focus();
      await page.keyboard.press('F2');
      await page.getByLabel('New name for Machine room').fill('Nothing');
      await page.keyboard.press('Escape');
      await shows(page, ['Machine room: Network Servers Storage']);
      await room(page, 'Machine room').getByRole('button', { name: 'Show all rooms' }).click();
      await undo(page);
      await shows(page, START);
    });

    test('deleting a room asks what becomes of its racks', async ({ page }) => {
      const ask = async () => {
        await menu(page, 'Server room', 'Delete room…');
        return page.getByRole('dialog', { name: 'Delete Server room?' });
      };
      let dialog = await ask();
      await expect(dialog).toContainText('3 racks are in it.');
      await expect(dialog).toContainText(/3 racks, \d+ devices and \d+ cables/);
      await dialog.getByRole('button', { name: 'Delete room' }).click();
      await shows(page, ['Workshop: Workshop', 'No room yet: Network Servers Storage']);
      await undo(page);
      await shows(page, START);

      dialog = await ask();
      await dialog.getByRole('radio', { name: /^Move the 3 racks/ }).check();
      await expect(dialog.getByLabel('Room to move to').locator('option:checked')).toHaveText(/^Workshop/);
      await dialog.getByRole('button', { name: 'Delete room' }).click();
      await shows(page, ['Workshop: Workshop Network Servers Storage']);
      await undo(page);
      await shows(page, START);

      dialog = await ask();
      await dialog.getByRole('radio', { name: /^Delete the 3 racks/ }).check();
      await dialog.getByRole('button', { name: 'Delete room and 3 racks' }).click();
      await shows(page, ['Workshop: Workshop']);
      await reload(page);
      await shows(page, ['Workshop: Workshop']);
    });

    test('rooms are duplicated, moved and merged; racks are copied into one', async ({ page }) => {
      await menu(page, 'Workshop', 'Duplicate');
      await shows(page, [...START, 'Workshop 2: Workshop 2']);
      await menu(page, 'Workshop 2', 'Move left');
      await shows(page, [START[0]!, 'Workshop 2: Workshop 2', START[1]!]);
      await menu(page, 'Workshop 2', 'Merge into…');
      await page.getByRole('dialog', { name: 'Merge Workshop 2 into' }).getByRole('button', { name: /^Server room/ }).click();
      await shows(page, ['Server room: Network Servers Storage Workshop 2', 'Workshop: Workshop']);
      for (let i = 0; i < 3; i++) await undo(page);
      await shows(page, START);
      await menu(page, 'the rack Storage', 'Copy');
      await menu(page, 'Workshop', 'Paste 1 rack');
      await shows(page, [START[0]!, 'Workshop: Workshop Storage 2']);
      await undo(page);
      await shows(page, START);
    });

    test('all of it with the keyboard', async ({ page }) => {
      await room(page, 'Workshop').getByRole('button', { name: 'Workshop', exact: true }).focus();
      await page.keyboard.press('Enter');
      await expect(page.getByLabel('Room name')).toHaveValue('Workshop');
      await room(page, 'Workshop').getByRole('button', { name: 'More for Workshop' }).focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('menuitem', { name: 'Add a rack…' })).toBeFocused();
      await page.keyboard.press('End');
      await expect(page.getByRole('menuitem', { name: 'Delete room…' })).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'More for Workshop' }).first()).toBeFocused();

      await sign(page, 'Storage').focus();
      await page.keyboard.press('Shift+Enter');
      await expect(picked(page, '1 rack picked')).toBeVisible();
      await page.keyboard.press('Delete');
      await shows(page, ['Server room: Network Servers', 'Workshop: Workshop']);
      await undo(page);
      await shows(page, START);

      // Command search knows the old word, too.
      await page.keyboard.press('ControlOrMeta+k');
      await page.getByLabel('Command', { exact: true }).fill('area');
      await expect(page.getByRole('option', { name: /New room for racks/ })).toBeVisible();
      await page.getByLabel('Command', { exact: true }).fill('delete this room');
      await page.keyboard.press('Enter');
      await expect(page.getByRole('dialog', { name: 'Delete Workshop?' })).toBeVisible();
      await page.keyboard.press('Escape');
    });

    test('right-click works on a room, a rack and the space beside them', async ({ page }) => {
      const s = (await sign(page, 'Network').boundingBox())!;
      await page.mouse.click(s.x + 20, s.y + s.height + 60, { button: 'right' });
      await expect(page.getByRole('menuitem', { name: 'Move this rack to a room…' })).toBeVisible();
      await page.keyboard.press('Escape');
      const w = await under(page, 'Workshop');
      await page.mouse.click(w.x + 20, w.y + 130, { button: 'right' });
      await expect(page.getByRole('menuitem', { name: 'Merge into…' })).toBeVisible();
      await page.keyboard.press('Escape');
      const c = (await canvas(page).boundingBox())!;
      await page.mouse.click(c.x + 30, c.y + 20, { button: 'right' });
      await page.getByRole('menuitem', { name: 'New room…' }).click();
      await expect(page.getByRole('dialog', { name: 'New room' })).toBeVisible();
    });
  });
}

test('rooms come before racks in an empty design', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await start(page, /^Small company, two rooms/, 1);
  await page.evaluate(() => {
    const s = (window as unknown as { __nexmap: { getState(): { deleteRacks(ids: string[]): void; racksInOrder(): { id: string }[] } } }).__nexmap.getState();
    s.deleteRacks(s.racksInOrder().map((r) => r.id));
  });
  await shows(page, ['Server room:', 'Reception:']);
  await room(page, 'Reception').getByRole('button', { name: 'More for Reception' }).click();
  await page.getByRole('menuitem', { name: 'Delete room…' }).click(); // nothing in it: no question
  await shows(page, ['Server room:']);
  await page.getByRole('button', { name: 'Add a rack to the empty room Server room' }).click();
  await page.getByRole('button', { name: 'Add rack', exact: true }).click();
  await shows(page, ['Server room: 42U']);
});

test('sixty rooms: found by typing, and the row goes there', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await start(page, /^Small company, two rooms/, 1);
  await page.evaluate(() => {
    const s = (window as unknown as { __nexmap: { getState(): { addRacks(w: object, r: object): void } } }).__nexmap.getState();
    for (let i = 1; i <= 58; i++) s.addRacks({ name: `F${i}a`, count: 2, fields: { ruHeight: 12, postType: 'wall' } }, { name: `Floor ${i}` });
  });
  const list = page.getByRole('list', { name: 'All rooms' });
  await expect(list.getByRole('listitem')).toHaveCount(60);
  await page.getByLabel(/^Find a room by/).fill('floor 57');
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await list.getByRole('button', { name: /^Floor 57/ }).click();
  await expect(room(page, 'Floor 57')).toBeInViewport();
  await expect(page.getByLabel('Room name')).toHaveValue('Floor 57');
  // At the edge the row comes along with a rack that is dragged.
  const c = (await canvas(page).boundingBox())!;
  await hold(page, 'F57a', { x: c.x + 6, y: c.y + c.height / 2 });
  await expect(room(page, 'Floor 50')).toBeInViewport({ timeout: 10_000 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: ({ browserName }, use) => use(browserName !== 'firefox') });
  test('a room is looked after with a finger', async ({ page }) => {
    await start(page, /^Server room with three racks/, 4);
    await page.getByRole('button', { name: 'More for Server room' }).first().tap();
    await expect(page.getByRole('menu')).toBeVisible();
    const box = (await page.getByRole('menu').boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    await page.getByRole('menuitem', { name: 'Details' }).tap();
    await expect(page.getByLabel('Room name')).toHaveValue('Server room');
    await page.getByRole('button', { name: 'Green' }).tap();
    await page.getByRole('list', { name: 'All rooms' }).getByRole('button', { name: 'More for Workshop' }).tap();
    await page.getByRole('menuitem', { name: 'Delete room…' }).tap();
    await page.getByRole('dialog', { name: 'Delete Workshop?' }).getByRole('button', { name: 'Delete room' }).tap();
    await page.getByRole('tab', { name: /^Rack/ }).tap();
    await shows(page, ['Server room: Network Servers Storage', 'No room yet: Workshop']);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
