import { test, expect, type Page } from '@playwright/test';
import { startHost, type Host } from './host';

/**
 * Offline support, against the real production build. The everyday e2e suite runs
 * on the dev server, where the service worker is never registered, so these are the
 * only browser checks of public/sw.js. Every test starts from an empty profile.
 */

let host: Host;
test.beforeEach(async () => {
  host = await startHost();
});
test.afterEach(async () => {
  await host.dispose();
});

/** Waits for the first visit's worker to finish precaching and take control. */
async function waitUntilOfflineReady(page: Page) {
  await expect(page.getByText('NexMap is ready to work offline.')).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
}

const cachedPaths = (page: Page) =>
  page.evaluate(async () => {
    const out: string[] = [];
    for (const name of await caches.keys()) {
      for (const req of await (await caches.open(name)).keys()) out.push(new URL(req.url).pathname);
    }
    return out;
  });

test('one online visit is enough to open the Network Designer offline', async ({ page }) => {
  await page.goto(host.url);
  await waitUntilOfflineReady(page);

  await host.stop();
  await page.reload();
  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: /Branch office/ }).click();
  await expect(page.locator('g[data-id][role="button"]').first()).toBeVisible();

  // A lazy chunk the first visit never loaded (the PDF exporter) is there too.
  const pdf = await page.evaluate(async () => {
    const paths = (await (await caches.open('nexmap-app-v1')).keys()).map((r) => new URL(r.url).pathname);
    const res = await fetch(paths.find((p) => p.includes('jspdf'))!);
    return { ok: res.ok, type: res.headers.get('content-type') };
  });
  expect(pdf).toEqual({ ok: true, type: 'text/javascript' });
});

test('one online visit is enough to open the Rack Designer offline', async ({ page }) => {
  await page.goto(host.url);
  await waitUntilOfflineReady(page);

  await host.stop();
  await page.reload();
  await page.getByRole('button', { name: /Rack Designer/ }).click();
  await expect(page.getByText(/No racks yet/)).toBeVisible();
});

test('a new deploy reaches the next load, replaces the old bundle and works offline', async ({
  page,
}) => {
  await page.goto(host.url);
  await waitUntilOfflineReady(page);

  const { oldBundle, newBundle } = host.deploy();
  await page.reload();
  const scripts = await page.evaluate(() =>
    [...document.scripts].map((s) => new URL(s.src || location.href).pathname),
  );
  expect(scripts).toContain(newBundle);
  await expect.poll(() => cachedPaths(page), { timeout: 15_000 }).toContain(newBundle);
  await expect.poll(() => cachedPaths(page)).not.toContain(oldBundle);
  expect(await cachedPaths(page)).not.toContainEqual(expect.stringMatching(/assets\/.*gone/));
  // The page is the new version already, so nobody is told to reload for it.
  await page.waitForTimeout(500);
  await expect(page.getByText('A new version of NexMap is available.')).toHaveCount(0);

  await host.stop();
  await page.reload();
  await expect(page.getByRole('button', { name: /Network Designer/ })).toBeVisible();
});

test('someone who has the app open is told about a new version, and a reload brings it', async ({ page }) => {
  await page.goto(host.url);
  await waitUntilOfflineReady(page);
  const { newBundle } = host.deploy();
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())!.update());
  await expect(page.getByText('A new version of NexMap is available.')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect
    .poll(() => page.evaluate(() => [...document.scripts].map((s) => s.src).join()).catch(() => ''))
    .toContain(newBundle);
  await expect(page.getByText('A new version of NexMap is available.')).toHaveCount(0);
});

test('the worker keeps to its own folder, and so do the icons and manifest', async ({ page }) => {
  await page.goto(host.url);
  await waitUntilOfflineReady(page);
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
  expect(new URL(scope).pathname).toBe(host.base);
  for (const path of await cachedPaths(page)) expect(path.startsWith(host.base)).toBe(true);

  const app = await page.evaluate(async () => {
    const link = document.querySelector<HTMLLinkElement>('link[rel=manifest]')!;
    const m = await (await fetch(link.href)).json();
    const at = (p: string) => new URL(p, link.href);
    const icons = await Promise.all(
      m.icons.map(async (i: { src: string }) => (await fetch(at(i.src))).headers.get('content-type')),
    );
    return { id: at(m.id).pathname, start: at(m.start_url).pathname, scope: at(m.scope).pathname, icons };
  });
  expect(app).toMatchObject({ id: '/', start: host.base, scope: host.base });
  expect(app.icons.every((t: string) => t.startsWith('image/'))).toBe(true);
});

test('an interrupted cache fill does not claim offline readiness, and the next visit recovers', async ({
  page,
}) => {
  host.fail(`${host.base}icon.svg`);
  await page.goto(host.url);
  await expect(page.getByRole('button', { name: /Network Designer/ })).toBeVisible();
  // Give the failed install time to settle: no worker controls the page, no toast.
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(false);
  await expect(page.getByText('NexMap is ready to work offline.')).toHaveCount(0);

  host.fail(null);
  await page.reload();
  await waitUntilOfflineReady(page);
  await host.stop();
  await page.reload();
  await expect(page.getByRole('button', { name: /Network Designer/ })).toBeVisible();
});
