import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { cpSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startHost, type Host } from './host';

/**
 * The app moved from `/` to `/app/` on the same origin, and `/` became a website. People who
 * used it before still have the old service worker, which answers for the whole site, and their
 * projects in this origin's storage. These follow such a person across the move, with real
 * workers, caches and IndexedDB: the old site is served, visited, then replaced on disk.
 *
 * The old site is the current build dressed in the worker 0.6.2 shipped. To use a real old
 * build: `NEXMAP_OLD_DIST=/path/to/dist npm run e2e:preview -- move`.
 */
const SITE_TITLE = 'A website about NexMap';
const APP_CACHE = 'nexmap-app-v1';

let host: Host;
test.beforeEach(async () => {
  host = await startHost({ spa: false });
  serveOldSite();
});
test.afterEach(async () => {
  await host.dispose();
});

const at = (path: string) => new URL(path, host.url).href;

function empty() {
  for (const f of readdirSync(host.root)) rmSync(join(host.root, f), { recursive: true });
}

function serveOldSite() {
  empty();
  const real = process.env.NEXMAP_OLD_DIST;
  cpSync(real ?? 'dist', host.root, { recursive: true });
  if (real) return;
  const list = /const PRECACHE = \[.*\];/.exec(readFileSync('dist/sw.js', 'utf8'))![0];
  const old = readFileSync('e2e-preview/fixtures/old-root-sw.js', 'utf8');
  writeFileSync(join(host.root, 'sw.js'), old.replace('const PRECACHE = [];', list));
}

/** What the website repository does with this one's build and deploy/ files. */
function moveSite() {
  empty();
  cpSync('dist-app', join(host.root, 'app'), { recursive: true });
  cpSync('deploy/root-sw.js', join(host.root, 'sw.js'));
  cpSync('deploy/root-boot.js', join(host.root, 'root-boot.js'));
  writeFileSync(
    join(host.root, 'index.html'),
    `<!doctype html><script src="/root-boot.js"></script><title>${SITE_TITLE}</title><a href="/app/">Open the app</a>`,
  );
}

const scopes = (page: Page) =>
  page.evaluate(async () =>
    (await navigator.serviceWorker.getRegistrations()).map((r) => new URL(r.scope).pathname).sort(),
  );
const cacheNames = (page: Page) => page.evaluate(() => caches.keys());

/** The app's autosaved projects, straight from IndexedDB. */
const drafts = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<{ name: string; devices: string[] }[]>((resolve, reject) => {
        const open = indexedDB.open('nexmap');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          if (!db.objectStoreNames.contains('drafts')) return resolve([]);
          const all = db.transaction('drafts').objectStore('drafts').getAll();
          all.onsuccess = () => {
            db.close();
            resolve(all.result.map((d) => ({ name: d.name, devices: d.doc.devices.map((x: { name: string }) => x.name) })));
          };
        };
      }),
  );

/** Use the app at `/` the way someone did before the move: a project, a setting, offline-ready. */
async function useOldApp(page: Page) {
  await page.goto(at('/'));
  await expect(page.getByText('NexMap is ready to work offline.')).toBeVisible({ timeout: 15_000 });
  expect(await scopes(page)).toEqual(['/']);
  expect(await cacheNames(page)).toEqual(['nexmap-v2']);
  await page.evaluate(() => localStorage.setItem('nexmap.theme', 'dark'));
  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: /Branch office/ }).click();
  await expect(page.getByText(/^Autosaved/)).toBeVisible();
  const saved = await drafts(page);
  expect(saved).toHaveLength(1);
  expect(saved[0]!.devices.length).toBeGreaterThan(3);
  return saved;
}

async function expectProjectInApp(page: Page, saved: Awaited<ReturnType<typeof drafts>>) {
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await drafts(page)).toEqual(saved);
  // The designer they used last is remembered too, so there is no launch screen to pass.
  await expect(page.getByText('Recover your work?')).toBeVisible();
  await page.getByRole('button', { name: 'Recover', exact: true }).click();
  await expect(page.locator('g[data-id][role="button"]')).toHaveCount(saved[0]!.devices.length);
}

async function expectOldWorkerGone(page: Page) {
  await expect.poll(() => scopes(page), { timeout: 15_000 }).toEqual(['/app/']);
  await expect.poll(() => cacheNames(page), { timeout: 15_000 }).toEqual([APP_CACHE]);
}

/** The app's worker has stored the whole build (it takes over only then). */
const untilStored = (page: Page) =>
  expect
    .poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration('/app/'))?.active), { timeout: 15_000 })
    .toBe(true);

test('a returning visitor gets the website at / and their project at /app/, online and offline', async ({ page, browserName }) => {
  const saved = await useOldApp(page);
  moveSite();

  await page.goto(at('/'));
  await expect(page).toHaveTitle(SITE_TITLE);
  await expectOldWorkerGone(page);
  await untilStored(page);

  // The website alone was enough to bring their offline use across to /app/.
  await host.stop();
  await page.goto(at('/app/'));
  await expectProjectInApp(page, saved);

  // Nothing answers for `/` any more, least of all the old app.
  await expect(page.goto(at('/'))).rejects.toThrow(/ERR_CONNECTION_REFUSED|Could not connect|NS_ERROR_CONNECTION_REFUSED/);
  if (browserName === 'chromium') await expect(page).toHaveURL(/^chrome-error:/); // let the browser's own error page settle
  await host.start();
  await page.goto(at('/'));
  await expect(page).toHaveTitle(SITE_TITLE);
  await page.getByRole('link', { name: 'Open the app' }).click();
  await expectProjectInApp(page, saved);
});

test('opening /app/ first works too, and retires the old worker without a visit to /', async ({ page }) => {
  const saved = await useOldApp(page);
  moveSite();

  await page.goto(at('/app/'));
  await expectOldWorkerGone(page);
  await expect(page.getByText('NexMap is ready to work offline.')).toBeVisible();
  await expect(page.getByText('A new version of NexMap is available.')).toHaveCount(0);
  await expectProjectInApp(page, saved);

  await host.stop();
  await page.reload();
  await expectProjectInApp(page, saved);
  await host.start();
  await page.goto(at('/'));
  await expect(page).toHaveTitle(SITE_TITLE);
});

test('someone offline since before the move keeps the app they have, then gets the new one', async ({ page }) => {
  const saved = await useOldApp(page);
  moveSite();
  await host.stop();

  for (const path of ['/', '/app/']) {
    await page.goto(at(path));
    await expectProjectInApp(page, saved);
  }

  await host.start();
  await page.goto(at('/'));
  await expect(page).toHaveTitle(SITE_TITLE);
  await expectOldWorkerGone(page);
  await page.goto(at('/app/'));
  await expectProjectInApp(page, saved);
});

/** What a page in an installed app's own window sees. */
const asInstalledApp = (context: BrowserContext) =>
  context.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (q: string) =>
      q.includes('(display-mode: standalone)') ? ({ ...real('all'), matches: true } as MediaQueryList) : real(q);
  });

test('an installed app that still starts at / opens the app', async ({ page, context }) => {
  const saved = await useOldApp(page);
  moveSite();
  await asInstalledApp(context);

  await page.goto(at('/'));
  await expect(page).toHaveURL(at('/app/'));
  await expectProjectInApp(page, saved);
  await expectOldWorkerGone(page);
});

test('a tab left open on the old app keeps saving, and its work is there after the move', async ({ page, context }) => {
  await useOldApp(page);
  moveSite();
  const other = await context.newPage();
  await other.goto(at('/'));
  await expect(other).toHaveTitle(SITE_TITLE);
  // The old tab still belongs to the old worker's registration until it closes.
  await expect.poll(() => cacheNames(other), { timeout: 15_000 }).toEqual([APP_CACHE]);

  await page.locator('g[data-id][role="button"]').first().click();
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await drafts(other))[0]!.devices.length).toBeGreaterThan(0);
  const left = await page.locator('g[data-id][role="button"]').count();
  await expect.poll(async () => (await drafts(other))[0]!.devices.length).toBe(left);
  const saved = await drafts(other);

  await page.reload();
  await expect(page).toHaveTitle(SITE_TITLE);
  await page.goto(at('/app/'));
  await expectProjectInApp(page, saved);
  await other.close();
  await page.reload();
  await expectOldWorkerGone(page);
});

test('the website leaves a new visitor alone', async ({ page }) => {
  moveSite();
  await page.goto(at('/'));
  await page.waitForTimeout(500);
  expect(await scopes(page)).toEqual([]);
  expect(await cacheNames(page)).toEqual([]);
});
