import { expect, test, type Page } from '@playwright/test';

/**
 * Two tabs, real Web Locks and real IndexedDB: different projects are edited side by side and
 * neither loses anything; one project has one editor. (The same project handed over from one
 * tab to the other is in persistence.spec.ts.)
 */
test.use({ viewport: { width: 1680, height: 900 } });

const title = (page: Page) => page.getByLabel('Project name');
const readOnly = (page: Page) => page.getByText(/this tab is view-only/);
const autosaved = (page: Page) => expect(page.getByText(/^Autosaved /)).toBeVisible();
const recovery = (page: Page) => page.getByRole('dialog', { name: 'Recover your work?' });
/** Every stored autosave, by project name. */
const drafts = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const open = indexedDB.open('nexmap');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const all = open.result.transaction('drafts').objectStore('drafts').getAll();
          all.onsuccess = () => resolve((all.result as { name: string }[]).map((d) => d.name).sort());
        };
      }),
  );

async function network(page: Page, template: RegExp, name: string) {
  await page.goto('/');
  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: template }).click();
  await title(page).fill(name);
  await autosaved(page);
}

test('two projects in two tabs are both edited, autosaved and offered again', async ({ context }) => {
  test.slow(); // Two pages, one after the other: close to a minute on a slow machine.
  const one = await context.newPage();
  await network(one, /^Branch office/, 'Tab one');

  const two = await context.newPage();
  await two.goto('/');
  // The other tab's project is there to look at, not to take.
  await expect(recovery(two).getByText('Open in another tab.', { exact: false })).toBeVisible();
  await expect(recovery(two).getByRole('button', { name: 'Discard' })).toBeDisabled();
  await recovery(two).getByRole('button', { name: 'Start fresh' }).click();
  await two.getByRole('button', { name: /^Home Wi-Fi/ }).click();
  await expect(readOnly(two)).toHaveCount(0);
  await title(two).fill('Tab two');
  await title(one).fill('Tab one, still going');
  await expect.poll(() => drafts(one)).toEqual(['Tab one, still going', 'Tab two']);

  // Both go down at once, inside the autosave delay.
  await title(one).fill('Tab one, last words');
  await title(two).fill('Tab two, last words');
  await Promise.all([one.close({ runBeforeUnload: true }), two.close({ runBeforeUnload: true })]);

  const later = await context.newPage();
  await later.goto('/');
  await expect(recovery(later).getByRole('listitem')).toHaveCount(2);
  await expect(recovery(later).getByText('Tab one, last words')).toBeVisible();
  await expect(recovery(later).getByText('Tab two, last words')).toBeVisible();

  // Discarding asks once more, and takes only that one.
  await recovery(later).getByRole('button', { name: 'Discard: Tab one, last words' }).click();
  await recovery(later).getByRole('button', { name: 'Keep' }).click();
  await expect(recovery(later).getByRole('listitem')).toHaveCount(2);
  await recovery(later).getByRole('button', { name: 'Discard: Tab one, last words' }).click();
  await recovery(later).getByRole('button', { name: 'Discard for good' }).click();
  await expect(recovery(later).getByRole('listitem')).toHaveCount(1);
  await recovery(later).getByRole('button', { name: 'Recover' }).click();
  await expect(title(later)).toHaveValue('Tab two, last words');
});

test('leaving a project for another one frees it for the tab that waits', async ({ context }) => {
  const one = await context.newPage();
  await network(one, /^Branch office/, 'Shared');
  const two = await context.newPage();
  await two.goto('/');
  await two.getByRole('button', { name: 'Open view-only' }).click();
  await expect(readOnly(two)).toBeVisible();

  // The first tab makes a last change and starts something else straight away.
  await title(one).fill('Shared, final');
  await one.getByRole('button', { name: 'New', exact: true }).click();
  await one.getByRole('button', { name: /^Blank project/ }).click();
  await one.getByRole('alertdialog').getByRole('button', { name: 'Discard changes' }).click();
  await expect(title(one)).toHaveValue('Untitled NexMap Project');
  await expect(readOnly(two)).toHaveCount(0);
  await title(two).fill('Taken over');
  await autosaved(two);
  // And a view-only tab can go on to a project of its own.
  await expect.poll(() => drafts(two)).toContain('Taken over');
  await expect(readOnly(one)).toHaveCount(0);
});

test('a view-only tab can start a project of its own', async ({ context }) => {
  const one = await context.newPage();
  await network(one, /^Branch office/, 'Busy');
  const two = await context.newPage();
  await two.goto('/');
  await two.getByRole('button', { name: 'Open view-only' }).click();
  await expect(readOnly(two)).toBeVisible();
  // The recovery window takes the keyboard until it is really gone, a frame after the banner shows.
  await expect(async () => {
    await two.keyboard.press('Alt+n');
    await expect(two.getByRole('radio', { name: /^Racks/ })).toBeVisible({ timeout: 500 });
  }).toPass();
  await two.getByRole('radio', { name: /^Racks/ }).click();
  await two.getByRole('button', { name: /^Home lab \(6U\)/ }).click();
  await expect(readOnly(two)).toHaveCount(0);
  await title(two).fill('Mine');
  await expect.poll(() => drafts(two)).toEqual(['Busy', 'Mine']);
  await expect(title(one)).toHaveValue('Busy');
});

test('six tabs that open one project at the same moment: one editor', async ({ context }) => {
  test.slow();
  const first = await context.newPage();
  await network(first, /^Branch office/, 'Popular');
  await first.close({ runBeforeUnload: true });
  const tabs = await Promise.all(Array.from({ length: 6 }, () => context.newPage()));
  await Promise.all(tabs.map((t) => t.goto('/')));
  await Promise.all(tabs.map((t) => t.getByRole('button', { name: /^(Recover|Open view-only)$/ }).waitFor()));
  await Promise.all(tabs.map((t) => t.getByRole('button', { name: /^(Recover|Open view-only)$/ }).click()));
  await Promise.all(tabs.map((t) => expect(title(t)).toHaveValue('Popular')));
  const editors = () => Promise.all(tabs.map((t) => title(t).evaluate((el) => !(el as HTMLInputElement).readOnly)));
  await expect.poll(async () => (await editors()).filter(Boolean).length).toBe(1);
  // It closes: exactly one other takes over, with its last words.
  const at = (await editors()).indexOf(true);
  await title(tabs[at]!).fill('Popular, edited');
  await tabs[at]!.close({ runBeforeUnload: true });
  tabs.splice(at, 1);
  await expect.poll(async () => (await editors()).filter(Boolean).length).toBe(1);
  await expect(title(tabs[(await editors()).indexOf(true)]!)).toHaveValue('Popular, edited');
});
