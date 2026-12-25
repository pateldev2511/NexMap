import { test, expect, type Page } from '@playwright/test';

/**
 * The 3D rack room. CI has no graphics card, so WebGL runs on the CPU: one test at a time, a
 * small window, no camera flights, and generous time. Only this file gets the software-GL
 * flags, because they slow every other page down as well.
 */
test.use({
  viewport: { width: 1100, height: 700 },
  launchOptions: ({ browserName }, use) =>
    use(browserName === 'chromium' ? { args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] } : {}),
});
test.describe.configure({ mode: 'serial', timeout: 120_000 });

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.getByRole('button', { name: /Rack designer/i }).first().click();
  await page.getByRole('button', { name: /Enterprise core \(42U\)/ }).click();
});

type Dev = { id: string; name: string; ru?: number; type: string };
const all = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __nexmap: { getState(): { devicesAll(): Dev[] } } }).__nexmap.getState().devicesAll(),
  );
const devices = async (page: Page) => (await all(page)).length;
const ruOf = async (page: Page, name: string) => (await all(page)).find((d) => d.name === name)?.ru;
const schedule = (page: Page, n: number) =>
  expect(page.getByRole('heading', { name: `Cable schedule · ${n}` })).toBeVisible();
async function dragChipTo(page: Page, at: { x: number; y: number }) {
  const c = (await page.getByRole('button', { name: /^.*24-port switch/ }).first().boundingBox())!;
  await page.mouse.move(c.x + 60, c.y + 20);
  await page.mouse.down();
  await page.mouse.move(at.x - 40, at.y, { steps: 4 });
  await page.mouse.move(at.x, at.y, { steps: 4 });
}

test('3D: tap a jack, tap another → the same cable', async ({ page }) => {
  await page.getByRole('button', { name: /^3D$/ }).click();
  await expect(page.getByTestId('rack-3d').locator('canvas')).toBeVisible();
  await page.getByRole('button', { name: 'front', exact: true }).click();
  const at = (dev: number, port: number) =>
    page.evaluate(
      ([d, p]) => {
        const w = window as unknown as {
          __nexmap: { getState(): { devicesAll(): { id: string; type: string; interfaces?: { id: string }[] }[] } };
          __rack3d?: { portClient(k: string): { x: number; y: number } | null };
        };
        const sw = w.__nexmap.getState().devicesAll().filter((x) => x.type === 'switch')[d!]!;
        return w.__rack3d?.portClient(`${sw.id}:${sw.interfaces![p!]!.id}`) ?? null;
      },
      [dev, port],
    );
  // Wait out the camera move: the port has to hold still.
  let last = '';
  await expect
    .poll(async () => {
      const now = JSON.stringify(await at(0, 0));
      const still = now !== 'null' && now === last;
      last = now;
      return still;
    }, { intervals: [300], timeout: 20_000 })
    .toBe(true);
  const a = (await at(0, 0))!;
  const b = (await at(1, 0))!;
  await page.mouse.click(a.x, a.y);
  await page.mouse.move(b.x, b.y, { steps: 3 });
  await page.mouse.click(b.x, b.y);
  await schedule(page, 1);
});

test('3D: drag from the library onto the rack', async ({ page }) => {
  const before = await devices(page);
  await page.getByRole('button', { name: /^3D$/ }).click();
  await expect(page.getByTestId('rack-3d').locator('canvas')).toBeVisible();
  await page.getByRole('button', { name: 'front', exact: true }).click();
  await page.waitForTimeout(1500); // camera move
  const b = (await page.getByTestId('rack-3d').boundingBox())!;
  await dragChipTo(page, { x: b.x + b.width / 2, y: b.y + b.height * 0.66 });
  await expect(page.getByText(/→ U\d+/)).toBeVisible();
  await page.mouse.up();
  await expect.poll(() => devices(page)).toBe(before + 1);
});

test('3D: the selected device can be dragged to a new slot; the room does not turn', async ({ page }) => {
  await page.getByRole('button', { name: /^3D$/ }).click();
  await page.getByRole('button', { name: 'front', exact: true }).click();
  await page.waitForTimeout(1500);
  const sw = (await all(page)).filter((d) => d.type === 'switch').at(-1)!;
  // Aim just left of its first jack: chassis, not port.
  const jack = await page.evaluate((id) => {
    const w = window as unknown as {
      __nexmap: { getState(): { getDevice(i: string): { interfaces: { id: string }[] } } };
      __rack3d: { portClient(k: string): { x: number; y: number } };
    };
    return w.__rack3d.portClient(`${id}:${w.__nexmap.getState().getDevice(id).interfaces[0]!.id}`);
  }, sw.id);
  // A port on gear that isn't moving: if the camera orbits, this shifts on screen.
  const still = (await all(page)).find((d) => d.type === 'patch-panel')!;
  const landmark = () =>
    page.evaluate((id) => {
      const w = window as unknown as {
        __nexmap: { getState(): { getDevice(i: string): { interfaces: { id: string }[] } } };
        __rack3d: { portClient(k: string): { x: number; y: number } };
      };
      const p = w.__rack3d.portClient(`${id}:${w.__nexmap.getState().getDevice(id).interfaces[0]!.id}`);
      return [Math.round(p.x), Math.round(p.y)];
    }, still.id);
  const fixed = await landmark();
  const grab = { x: jack.x - 22, y: jack.y + 1 };
  await page.mouse.click(grab.x, grab.y); // select
  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  const b = (await page.getByTestId('rack-3d').boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height * 0.66, { steps: 8 });
  await expect(page.getByText(new RegExp(`${sw.name} → U\\d+`))).toBeVisible();
  await page.mouse.up();
  await expect.poll(() => ruOf(page, sw.name)).toBeLessThan(sw.ru!);
  expect(await landmark()).toEqual(fixed);
});

test('3D: a sideways two-finger swipe turns the room', { tag: '@desktop' }, async ({ page }) => {
  await page.getByRole('button', { name: /^3D$/ }).click();
  await page.getByRole('button', { name: 'front', exact: true }).click();
  await page.waitForTimeout(1500);
  const x = () =>
    page.evaluate(() => {
      const w = window as unknown as {
        __nexmap: { getState(): { devicesAll(): { id: string; interfaces?: { id: string }[] }[] } };
        __rack3d: { portClient(k: string): { x: number } };
      };
      const d = w.__nexmap.getState().devicesAll().find((k) => (k.interfaces?.length ?? 0) > 20)!;
      return w.__rack3d.portClient(`${d.id}:${d.interfaces![0]!.id}`).x;
    });
  const before = await x();
  const b = (await page.getByTestId('rack-3d').boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(40, 2);
  await expect.poll(async () => Math.abs((await x()) - before)).toBeGreaterThan(20);
});

test('3D: each area is a room, and a wall rack hangs above the gear on the floor', async ({ page }) => {
  await page.getByRole('button', { name: 'New', exact: true }).first().click();
  await page.getByRole('radio', { name: /^Racks/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Small company, two rooms/ }).click();
  const discard = page.getByRole('button', { name: /don.t save|discard/i });
  if (await discard.isVisible().catch(() => false)) await discard.click();
  await expect(page.getByRole('region', { name: 'Room: Reception' })).toBeVisible();
  await page.getByRole('button', { name: /^3D$/ }).click();
  await expect(page.getByTestId('rack-3d').locator('canvas')).toBeVisible();
  await page.getByRole('button', { name: 'front', exact: true }).click();
  const heights = () =>
    page.evaluate(() => {
      const w = window as unknown as {
        __nexmap: { getState(): { devicesAll(): { id: string; name: string; interfaces?: { id: string }[] }[] } };
        __rack3d?: { portClient(k: string): { x: number; y: number } | null };
      };
      const at = (name: string) => {
        const d = w.__nexmap.getState().devicesAll().find((x) => x.name === name);
        return d ? w.__rack3d?.portClient(`${d.id}:${d.interfaces![0]!.id}`) ?? null : null;
      };
      const [floor, wall] = [at('core-sw'), at('reception-sw')];
      return floor && wall ? { up: floor.y - wall.y, across: wall.x - floor.x } : null;
    });
  await expect.poll(async () => (await heights())?.up ?? 0, { timeout: 60_000 }).toBeGreaterThan(60);
  expect((await heights())!.across).toBeGreaterThan(100);
});

test('3D: gear in a vertical bracket has its ports on top, and is cabled there', async ({ page }) => {
  await page.getByRole('button', { name: 'New', exact: true }).first().click();
  await page.getByRole('radio', { name: /^Racks/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Behind the door/ }).click();
  const discard = page.getByRole('button', { name: /don.t save|discard/i });
  if (await discard.isVisible().catch(() => false)) await discard.click();
  await expect(page.locator('[data-bracket-wall]').first()).toBeAttached();
  const before = await page.evaluate(
    () => (window as unknown as { __nexmap: { getState(): { rackCablesAll(): unknown[] } } }).__nexmap.getState().rackCablesAll().length,
  );
  await page.getByRole('button', { name: /^3D$/ }).click();
  await expect(page.getByTestId('rack-3d').locator('canvas')).toBeVisible();
  await page.getByRole('button', { name: 'front', exact: true }).click();
  const port = (name: string, i: number) =>
    page.evaluate(
      ([n, k]) => {
        const w = window as unknown as {
          __nexmap: { getState(): { devicesAll(): { id: string; name: string; interfaces?: { id: string }[] }[] } };
          __rack3d?: { portClient(k: string): { x: number; y: number } | null };
        };
        const d = w.__nexmap.getState().devicesAll().find((x) => x.name === n)!;
        return w.__rack3d?.portClient(`${d.id}:${d.interfaces![k as number]!.id}`) ?? null;
      },
      [name, i] as const,
    );
  let last = '';
  await expect
    .poll(async () => {
      const now = JSON.stringify(await port('home-sw', 17));
      const still = now !== 'null' && now === last;
      last = now;
      return still;
    }, { intervals: [300], timeout: 60_000 })
    .toBe(true);
  // Seen from above: what is nearer the wall is higher in the view.
  const [near, far] = [(await port('edge-rtr', 3))!, (await port('panel-01', 19))!];
  expect(near.y).toBeLessThan(far.y - 10);
  const to = (await port('home-sw', 17))!;
  await page.mouse.click(far.x, far.y);
  await page.mouse.move(to.x, to.y, { steps: 3 });
  await page.mouse.click(to.x, to.y);
  await schedule(page, before + 1);
});
