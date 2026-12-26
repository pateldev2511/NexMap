import { expect, test, type Page } from '@playwright/test';
import { asAPerson, touchInput } from './support';

/**
 * The tours: the first design and the first rack get one each, once; the menu and What's new have
 * them on a sample. Every step points at something that is there, and nothing is ever blocked.
 */
interface S {
  sample: boolean;
  dirty: boolean;
  canUndo: boolean;
  projectName: string;
  devicesAll(): { id: string; name: string }[];
  linksAll(): unknown[];
  rackCablesAll(): unknown[];
}
const store = <T,>(page: Page, f: (s: S) => T) =>
  page.evaluate((src) => new Function('s', `return (${src})(s)`)((window as unknown as { __nexmap: { getState(): S } }).__nexmap.getState()), f.toString()) as Promise<T>;
const card = (page: Page) => page.getByTestId('tour');
const ring = (page: Page) => page.getByTestId('tour-ring');
const press = (page: Page, name: string | RegExp) => card(page).getByRole('button', { name }).click();
/** The step is told, and what it is about is there. */
async function at(page: Page, step: number) {
  await expect(card(page)).toHaveAttribute('data-step', String(step), { timeout: 15_000 });
  await expect(card(page)).toBeVisible();
}

async function firstDesign(page: Page, template = /^Home Wi-Fi/) {
  await page.goto('/');
  await page.getByRole('button', { name: /Network Designer/ }).first().click();
  await page.getByRole('button', { name: template }).first().click();
}
/** The first design with its tour, begun by itself. */
async function welcome(page: Page, template?: RegExp) {
  await asAPerson(page);
  await firstDesign(page, template);
  await expect(card(page)).toBeVisible({ timeout: 15_000 });
}

test.describe('the first design', () => {
  test('its tour goes on by itself as each thing is done, by mouse', { tag: '@desktop' }, async ({ page }) => {
    await welcome(page);
    await at(page, 1);
    await expect(card(page)).toContainText('Here is a network to begin with');
    await page.locator('g[data-id][role="button"]', { hasText: 'Wi-Fi Router' }).first().click();
    await expect(card(page)).toContainText('There it is, on the right');

    await at(page, 2);
    const before = await store(page, (s) => s.devicesAll().length);
    // To where the card stands, which makes room while something is carried.
    const from = (await page.locator('[data-library-item="switch"]').boundingBox())!;
    const over = (await card(page).boundingBox())!;
    await page.mouse.move(from.x + 40, from.y + 30);
    await page.mouse.down();
    await page.mouse.move(from.x + 80, from.y + 60, { steps: 4 });
    await expect(card(page)).toBeHidden();
    await page.mouse.move(over.x + 120, over.y + 90, { steps: 6 });
    await page.mouse.up();
    await expect(card(page)).toContainText('Nicely placed.');
    expect(await store(page, (s) => s.devicesAll().length)).toBe(before + 1);

    await at(page, 3);
    const links = await store(page, (s) => s.linksAll().length);
    await page.getByTitle('Connect (C)').click();
    for (const name of ['Switch', 'Laptop']) await page.locator(`g[data-id][aria-label^="${name}"]`).first().click();
    await expect(card(page)).toContainText('Connected.');
    expect(await store(page, (s) => s.linksAll().length)).toBe(links + 1);

    await at(page, 4);
    await page.getByRole('button', { name: /^Validation/ }).click();
    await at(page, 5);
    await page.getByRole('button', { name: 'Stress-test (Flow)' }).click();
    await page.locator('[data-flow-hit]').first().click();
    await at(page, 6);
    await press(page, 'Done');
    await expect(card(page)).toHaveCount(0);

    // Once, and their own design stays.
    expect(await store(page, (s) => [s.sample, s.devicesAll().length])).toEqual([false, before + 1]);
    await page.waitForTimeout(1200);
    await page.reload();
    await page.waitForTimeout(2500);
    await expect(card(page)).toHaveCount(0);
  });

  test('is there for a blank project, which has nothing to click yet', async ({ page }) => {
    await welcome(page, /^Blank project/);
    await at(page, 1);
    await expect(card(page)).toContainText('Add something');
    await press(page, 'Show me');
    await at(page, 2);
    await expect(card(page)).toContainText('Add one more device');
    await press(page, 'Show me');
    await expect(card(page)).toContainText('Connected.');
  });

  test('Escape ends it, Alt and Enter goes on, and Back goes back', async ({ page }) => {
    await welcome(page);
    await at(page, 1);
    await page.keyboard.press('Alt+Enter');
    await at(page, 2);
    await press(page, 'Back');
    await at(page, 1);
    await page.keyboard.press('Escape');
    await expect(card(page)).toHaveCount(0);
    await expect(ring(page)).toHaveCount(0);
  });

  test('it makes way for a window, and nothing else waits for it', { tag: '@desktop' }, async ({ page }) => {
    await welcome(page);
    await at(page, 1);
    await page.keyboard.press('ControlOrMeta+k');
    await expect(card(page)).toBeHidden();
    await page.keyboard.press('Escape'); // for the window that is in front
    await expect(card(page)).toBeVisible();
    // The design is worked on as ever.
    await page.locator('g[data-id][aria-label^="Laptop"]').first().click();
    await page.keyboard.press('Delete');
    expect(await store(page, (s) => s.devicesAll().some((d) => d.name === 'Laptop'))).toBe(false);
    await page.keyboard.press('ControlOrMeta+z');
    expect(await store(page, (s) => s.devicesAll().some((d) => d.name === 'Laptop'))).toBe(true);
  });

  test('it does not come over a design from a file, nor after an update', async ({ page }) => {
    await asAPerson(page);
    await page.goto('/');
    await page.getByRole('button', { name: /Network Designer/ }).first().click();
    const file = await page.evaluate(async () => {
      const w = window as unknown as { __nexmap: { getState(): { insertTemplate(k: string): void; getDocument(): unknown; newProject(now: string): void } } };
      w.__nexmap.getState().insertTemplate('small-office');
      const text = JSON.stringify(w.__nexmap.getState().getDocument());
      w.__nexmap.getState().newProject('2026-01-01T00:00:00.000Z');
      return text;
    });
    await page.getByTestId('open-file-input').setInputFiles({ name: 'office.nexmap', mimeType: 'application/json', buffer: Buffer.from(file) });
    await expect(page.locator('g[data-id][aria-label^="SW-1"]')).toBeVisible();
    await page.waitForTimeout(2500);
    await expect(card(page)).toHaveCount(0);

    await page.evaluate(() => {
      localStorage.clear();
      localStorage.setItem('nexmap.lastVersion', '0.12.0');
      localStorage.setItem('nexmap.mode', 'network');
    });
    await page.goto('about:blank');
    await page.goto('/');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: 'Start fresh' }).or(page.getByRole('button', { name: /^Home Wi-Fi/ })).first().click();
    await page.waitForTimeout(2500);
    await expect(card(page)).toHaveCount(0);
  });
});

test('the first rack has one of its own', async ({ page }) => {
  await asAPerson(page);
  await page.goto('/');
  await page.getByRole('button', { name: /Rack Designer/ }).first().click();
  await page.waitForTimeout(1800);
  await expect(card(page)).toHaveCount(0); // not before there is a rack
  await page.getByRole('button', { name: /^Home lab \(6U\)/ }).first().click();
  await expect(card(page)).toContainText('This is a rack, seen from the front', { timeout: 15_000 });
});

test.describe('from the menu', () => {
  test('on a sample, with their own work left exactly as it was', async ({ page }) => {
    await firstDesign(page, /^Small office/);
    await page.locator('g[data-id]').first().waitFor();
    await page.evaluate(() => {
      const w = window as unknown as { __nexmap: { getState(): { addDeviceAt(t: string, x: number, y: number): string; endEdit(): void } } };
      w.__nexmap.getState().addDeviceAt('server', 600, 600);
      w.__nexmap.getState().endEdit();
    });
    await page.waitForTimeout(1200); // autosaved
    const mine = await store(page, (s) => JSON.stringify([s.devicesAll(), s.linksAll(), s.projectName, s.dirty, s.canUndo]));
    await page.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('button', { name: 'Take the tour' }).click();
    await at(page, 1);
    expect(await store(page, (s) => [s.sample, s.projectName])).toEqual([true, 'A sample to try']);
    await expect(page.locator('footer')).toContainText('It is not kept');
    await press(page, 'Show me');
    await at(page, 2);
    await press(page, 'Show me');
    await at(page, 3);
    await page.keyboard.press('ControlOrMeta+s');
    await expect(page.getByText(/This is a sample to try things on, so it is not saved/)).toBeVisible();
    await page.waitForTimeout(1000);
    await press(page, 'Skip the tour');
    expect(await store(page, (s) => JSON.stringify([s.devicesAll(), s.linksAll(), s.projectName, s.dirty, s.canUndo]))).toBe(mine);
    await expect(page.getByLabel('Project name')).toHaveValue('Small office');

    // Nothing of the sample was kept, and what is theirs comes back after a reload.
    await page.reload();
    const recover = page.getByRole('dialog', { name: 'Recover your work?' });
    await expect(recover).toContainText('Small office');
    await expect(recover).not.toContainText('A sample to try');
  });

  for (const [tour, begin, last] of [
    ['the diagram', 'Take the tour', 6],
    ['the racks', 'Take the tour', 6],
    ['ports, parts and cables', 'Tour of ports, parts and cables', 5],
  ] as const)
    test(`every step of ${tour} points at something, and Show me does it`, async ({ page }) => {
      test.setTimeout(90_000);
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto('/');
      if (tour === 'the diagram') {
        await page.getByRole('button', { name: /Network Designer/ }).first().click();
        await page.getByRole('button', { name: /^Blank project/ }).click();
      } else await page.getByRole('button', { name: /Rack Designer/ }).first().click();
      await page.getByRole('button', { name: 'Open command menu' }).click();
      await page.getByRole('dialog').locator('input').first().fill(begin);
      await page.keyboard.press('Enter');
      const view = page.viewportSize()!;
      for (let i = 1; i <= last; i++) {
        await at(page, i);
        await expect(ring(page), `step ${i}`).toBeVisible();
        for (const part of [card(page), ring(page)]) {
          await expect
            .poll(async () => {
              const b = (await part.boundingBox())!;
              return b.x >= 0 && b.y >= 0 && b.x + b.width <= view.width + 1 && b.y + b.height <= view.height + 1;
            }, `step ${i} is in the window`)
            .toBe(true);
        }
        const show = card(page).getByRole('button', { name: 'Show me' });
        if (await show.count()) {
          await show.click();
          await expect(card(page).locator('[data-done]'), `step ${i} is done`).toBeVisible();
        }
      }
      await press(page, 'Back to my work');
      await expect(card(page)).toHaveCount(0);
      expect(await store(page, (s) => [s.sample, s.devicesAll().length])).toEqual([false, 0]);
      expect(errors).toEqual([]);
    });
});

test('Show me in What’s new, and back to where they were', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('set')) return;
    sessionStorage.setItem('set', '1');
    localStorage.setItem('nexmap.lastVersion', '0.12.0');
    localStorage.setItem('nexmap.mode', 'network');
  });
  await page.goto('/');
  await page.getByRole('dialog', { name: /^What’s new in / }).getByRole('button', { name: 'Show me' }).click();
  await at(page, 1);
  await expect(card(page)).toContainText('nothing here touches your own designs');
  await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Start a new project' })).toBeVisible();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('by touch, from the first design on, and it never makes the page wider', async ({ page }) => {
    await asAPerson(page);
    await page.goto('/');
    await page.getByRole('button', { name: /Network Designer/ }).first().tap();
    await page.getByRole('button', { name: /^Home Wi-Fi/ }).tap();
    await at(page, 1);
    const box = (await page.locator('g[data-id][aria-label^="Wi-Fi Router"]').first().boundingBox())!;
    const touch = await touchInput(page);
    const point = { x: box.x + box.width / 2, y: box.y + box.height * 0.7 };
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await at(page, 2);
    await expect(ring(page)).toBeInViewport();
    await page.locator('[data-library-item="switch"]').tap();
    await at(page, 3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await card(page).getByRole('button', { name: 'Skip the tour' }).tap();
    await expect(card(page)).toHaveCount(0);
  });
});
