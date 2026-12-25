import { test, expect, type Page } from '@playwright/test';

/**
 * Cabling the lazy way: device-to-device at any zoom, fill the rest, grab a plug to move or
 * unplug it — in 2D and 3D — plus the one switch that turns the effects off.
 */
test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await page.getByRole('button', { name: /Rack designer/i }).first().click();
  await page.getByRole('button', { name: /Enterprise core \(42U\)/ }).click();
});

const schedule = (page: Page, n: number) =>
  expect(page.getByRole('heading', { name: `Cable schedule · ${n}` })).toBeVisible();
const cableTool = (page: Page) => page.getByRole('button', { name: 'Cable', exact: true });

/** Centre of the nth device drawn in the row view. */
async function rowDevice(page: Page, n: number) {
  const b = (await page.locator('[data-dev-id]').nth(n).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
async function drag(page: Page, a: { x: number; y: number }, b: { x: number; y: number }) {
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 });
}

test('Cable tool: drag device → device at fit zoom, then fill the rest, then undo it all', async ({
  page,
}) => {
  await cableTool(page).click();
  await drag(page, await rowDevice(page, 0), await rowDevice(page, 6));
  await expect(page.getByTestId('cable-drag')).toHaveAttribute('data-state', 'ready');
  await page.mouse.up();
  await schedule(page, 1);
  await page.getByRole('button', { name: 'Fill 47 more' }).click();
  await schedule(page, 48);
  await page.getByRole('button', { name: 'Undo', exact: true }).last().click();
  await schedule(page, 1); // the whole fill was one step
});

test('Cable tool: click one device, then another; Escape puts the cable down', async ({ page }) => {
  await page.keyboard.press('c');
  const [a, b] = [await rowDevice(page, 0), await rowDevice(page, 6)];
  await page.mouse.click(a.x, a.y);
  await page.mouse.move(b.x, b.y);
  await expect(page.getByTestId('cable-drag')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('cable-drag')).toHaveCount(0);
  await schedule(page, 0);

  await page.mouse.click(a.x, a.y);
  await page.mouse.click(b.x, b.y);
  await schedule(page, 1);
});

test('grab a plug: move it, refuse a taken port, drop it in space to unplug', async ({ page }) => {
  await page.getByRole('button', { name: /^Single rack$/ }).click();
  const jacks = page.locator('[data-port]');
  await expect(jacks.first()).toBeVisible();
  const ids = await jacks.evaluateAll((els) => els.map((e) => e.getAttribute('data-port')!));
  const devs = [...new Set(ids.map((i) => i.split(':')[0]))];
  const jack = async (dev: number, n: number) => {
    const id = ids.filter((i) => i.startsWith(`${devs[dev]}:`))[n]!;
    const b = (await page.locator(`[data-port="${id}"]`).boundingBox())!;
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  await drag(page, await jack(0, 0), await jack(2, 0));
  await page.mouse.up();
  await drag(page, await jack(0, 1), await jack(2, 1));
  await page.mouse.up();
  await schedule(page, 2);
  const ends = () =>
    page.evaluate(() =>
      (window as unknown as { __nexmap: { getState(): { rackCablesAll(): { bEnd: { ifaceId: string } }[] } } })
        .__nexmap.getState().rackCablesAll().map((c) => c.bEnd.ifaceId),
    );
  const before = await ends();

  // Onto the port the second cable holds: refused, nothing moves.
  await drag(page, await jack(2, 0), await jack(2, 1));
  await expect(page.getByTestId('cable-drag')).toHaveAttribute('data-state', 'blocked');
  await page.mouse.up();
  await expect(page.getByText(/is already in use/).first()).toBeVisible();
  expect(await ends()).toEqual(before);

  // Onto a free one: moved.
  await drag(page, await jack(2, 0), await jack(3, 5));
  await page.mouse.up();
  expect((await ends())[0]).not.toBe(before[0]);
  await schedule(page, 2);

  // Into open space: unplugged.
  const canvas = (await page.locator('[data-canvas-surface]').boundingBox())!;
  await drag(page, await jack(3, 5), { x: canvas.x + 30, y: canvas.y + 60 });
  await expect(page.getByTestId('cable-drag')).toHaveAttribute('data-state', 'unplug');
  await page.mouse.up();
  await schedule(page, 1);
});

test('one button turns every effect off, and it stays off', async ({ page }) => {
  const button = page.getByRole('button', { name: 'Sounds and effects' });
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-fx', 'on');
  await button.click();
  await expect(html).toHaveAttribute('data-fx', 'off');
  await page.reload();
  await expect(html).toHaveAttribute('data-fx', 'off');
});

test('a data cable is refused by a power inlet: dimmed, blocked, with the reason', async ({ page }) => {
  await page.getByRole('button', { name: /^Single rack$/ }).click();
  const jacks = page.locator('[data-port]');
  await expect(jacks.first()).toBeVisible();
  const ids = await jacks.evaluateAll((els) => els.map((e) => e.getAttribute('data-port')!));
  const from = ids[0]!;
  const to = ids.find((i) => i.split(':')[0] !== from.split(':')[0])!;
  await page.evaluate(
    ([a, b]) => {
      const st = (window as unknown as { __nexmap: { getState(): { updateInterface(d: string, i: string, p: object): void } } }).__nexmap.getState();
      const [ad, ai] = a!.split(':');
      const [bd, bi] = b!.split(':');
      st.updateInterface(ad!, ai!, { name: 'Gi1/0/1', kind: 'RJ45' });
      st.updateInterface(bd!, bi!, { name: 'PSU-A' });
    },
    [from, to],
  );
  const centre = async (id: string) => {
    const b = (await page.locator(`[data-port="${id}"]`).boundingBox())!;
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  await drag(page, await centre(from), await centre(to));
  await expect(page.getByTestId('cable-drag')).toHaveAttribute('data-state', 'blocked');
  await expect(page.getByTestId('port-misfit').first()).toBeAttached();
  await page.mouse.up();
  await expect(page.getByText('PSU-A is a power inlet. It takes a power cord, not a network cable.').first()).toBeVisible();
  await schedule(page, 0);
});

test('Ctrl+E exports the racks', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+e');
  await expect(page.getByText('Nothing to preview')).toHaveCount(0);
  await expect(page.getByText(/All racks/i).first()).toBeVisible();
});
