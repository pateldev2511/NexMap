import { test, expect, type Page } from '@playwright/test';

/**
 * The home screen (the page before a design is open): every way in is reachable
 * without scrolling, the scroll story drives the model, motion can be turned off,
 * and nothing is fetched from anywhere else.
 */

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try {
      indexedDB.deleteDatabase('nexmap');
      localStorage.clear();
    } catch {
      /* ignore */
    }
  });
});

const home = (page: Page) => page.getByRole('dialog', { name: 'Choose a designer' });

/** The scroll story position the page reports (0 hero … 3 document). */
const stage = (page: Page) =>
  home(page).evaluate((el) =>
    Number((el as HTMLElement).style.getPropertyValue('--stage')),
  );

async function expectAboveFold(page: Page, name: string | RegExp) {
  const box = await page.getByRole('button', { name }).boundingBox();
  const height = page.viewportSize()!.height;
  expect(box, `${String(name)} is rendered`).not.toBeNull();
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.y + box!.height, `${String(name)} is above the fold`).toBeLessThanOrEqual(
    height,
  );
}

test('desktop: every way in is above the fold, and the model draws', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await expectAboveFold(page, /Network Designer/);
  await expectAboveFold(page, /Rack Designer/);
  await expectAboveFold(page, 'Open a .nexmap file');
  await expectAboveFold(page, /Start from a template/);
  await expectAboveFold(page, /^Search/);
  // The Network Designer has focus on arrival: Enter goes straight in.
  await expect(page.getByRole('button', { name: /Network Designer/ })).toBeFocused();

  // The 3D model is a lazy chunk: it arrives after the buttons and paints something.
  const canvas = home(page).locator('canvas');
  await expect(canvas).toBeVisible();
  await expect
    .poll(() =>
      canvas.evaluate((c) => {
        const el = c as HTMLCanvasElement;
        const data = el.getContext('2d')!.getImageData(0, 0, el.width, el.height).data;
        for (let i = 3; i < data.length; i += 4 * 97) if (data[i] !== 0) return true;
        return false;
      }),
    )
    .toBe(true);
});

test('phone: both designers and Open are above the fold, and nothing overflows sideways', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expectAboveFold(page, /Network Designer/);
  await expectAboveFold(page, /Rack Designer/);
  await expectAboveFold(page, 'Open a .nexmap file');
  const overflow = await home(page).evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBe(0);
});

// A wide window that is not tall (a laptop with the dock and devtools open, a browser at
// half height) and a phone on its side: the hero tightens so the way in needs no scroll.
for (const size of [
  { width: 1280, height: 560 },
  { width: 1024, height: 560 },
  { width: 1440, height: 600 },
  { width: 844, height: 390 },
]) {
  test(`short window ${size.width}x${size.height}: both designers are above the fold`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await page.goto('/');
    await expectAboveFold(page, /Network Designer/);
    await expectAboveFold(page, /Rack Designer/);
    expect(await home(page).evaluate((el) => el.scrollTop)).toBe(0);
    const overflow = await home(page).evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow).toBe(0);
    // And the model is beside them, not on top of them.
    await page.getByRole('button', { name: /Network Designer/ }).click({ trial: true });
    await page.getByRole('button', { name: /Rack Designer/ }).click({ trial: true });
  });
}

test('motion at Subtle: the model stops drawing once it is at rest, and wakes for a scroll', async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem('nexmap.motionLevel', 'subtle');
    // Every frame of the model starts by clearing the canvas: count those.
    const counter = window as unknown as { __clears: number };
    counter.__clears = 0;
    const clearRect = CanvasRenderingContext2D.prototype.clearRect;
    CanvasRenderingContext2D.prototype.clearRect = function (...args) {
      counter.__clears++;
      return clearRect.apply(this, args);
    };
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await expect(home(page)).toHaveAttribute('data-motion-level', 'subtle');
  await expect(home(page).locator('canvas')).toBeVisible();
  const clears = () => page.evaluate(() => (window as unknown as { __clears: number }).__clears);
  await expect.poll(clears).toBeGreaterThan(0);

  // At rest: over most of a second (some 50 frames) nothing more is drawn.
  // (Polled, so late-arriving faceplate art or fonts on a slow machine can settle first.)
  let last = -1;
  await expect
    .poll(
      async () => {
        const now = await clears();
        const same = now === last;
        last = now;
        return same;
      },
      { intervals: [800] },
    )
    .toBe(true);

  // Scrolling moves the camera, so the model draws again…
  const atRest = await clears();
  await page.getByRole('button', { name: 'Cut another cable' }).scrollIntoViewIfNeeded();
  await expect.poll(() => stage(page)).toBeGreaterThan(1);
  await expect.poll(clears).toBeGreaterThan(atRest + 5);
  await expect(page.getByTestId('test-result')).toContainText('is cut');
  // …and comes to rest once more.
  last = -1;
  await expect
    .poll(
      async () => {
        const now = await clears();
        const same = now === last;
        last = now;
        return same;
      },
      { intervals: [800] },
    )
    .toBe(true);
});

test('scrolling walks the story: room, map, test, paperwork', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  expect(await stage(page)).toBe(0);

  // Step 2 is where a cable is pulled: its status line names what goes dark.
  await page.getByRole('button', { name: 'Cut another cable' }).scrollIntoViewIfNeeded();
  await expect.poll(() => stage(page)).toBeGreaterThan(1);

  // Scrolling here pulls the story's own cable; that is shown, but not read out unasked.
  const result = page.getByTestId('test-result');
  await expect(result).toContainText('is cut');
  await expect(page.getByRole('status')).toHaveText('');
  const before = await result.textContent();

  await page.getByRole('button', { name: 'Cut another cable' }).click();
  await expect(result).not.toHaveText(before!);
  await expect(page.getByRole('status')).toContainText('is cut');
  // Repaired straight away, while the model may still be settling: it stays repaired.
  await page.getByRole('button', { name: 'Repair it' }).click();
  await expect(page.getByRole('status')).toContainText('Every cable is up');
  await expect(page.getByRole('button', { name: 'Repair it' })).toBeDisabled();
  await page.waitForTimeout(600);
  await expect(result).toContainText('Every cable is up');

  await home(page).evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect.poll(() => stage(page)).toBe(3);
});

test('the wheel scrolls the page (smooth scrolling is on)', { tag: '@desktop' }, async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await expect(home(page)).toHaveAttribute('data-motion-level', 'full');
  await expect(home(page)).toHaveClass(/\blenis\b/);
  await page.mouse.move(300, 400);
  await page.mouse.wheel(0, 600);
  await expect.poll(() => home(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(300);
});

test('a template from the home screen opens in the editor, ready to edit', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Start from a template/ }).click();
  // The page glides there. A press in the middle of that lets go over something else.
  let at = -1;
  await expect
    .poll(async () => {
      const was = at;
      at = await home(page).evaluate((el) => Math.round(el.scrollTop));
      return at > 0 && at === was;
    }, { intervals: [150] })
    .toBe(true);
  await page.getByRole('button', { name: /Branch office/ }).click();
  await expect(home(page)).toHaveCount(0);
  await expect(page.getByPlaceholder('Search components')).toBeVisible();
  // The design is on the canvas, and the template gallery does not cover it.
  await expect(page.getByRole('dialog', { name: 'Start a new project' })).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (
            window as unknown as { __nexmap: { getState(): { devicesAll(): unknown[] } } }
          ).__nexmap
            .getState()
            .devicesAll().length,
      ),
    )
    .toBeGreaterThan(3);
});

test('reduced motion: a static page that still scrolls and still gets you in', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await expect(home(page)).toHaveAttribute('data-motion-level', 'off');
  const canvas = home(page).locator('canvas');
  await expect(canvas).toBeVisible();

  // Nothing moves on its own: two frames a moment apart are identical.
  // (Polled, so late-arriving faceplate art or fonts on a slow machine can settle first.)
  const snap = () => canvas.evaluate((c) => (c as HTMLCanvasElement).toDataURL());
  let last = '';
  await expect
    .poll(
      async () => {
        const now = await snap();
        const same = now === last;
        last = now;
        return same;
      },
      { intervals: [700] },
    )
    .toBe(true);
  await expect(home(page)).not.toHaveClass(/\blenis\b/);

  // Native scrolling still reaches the end of the story, without easing.
  await home(page).evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect.poll(() => stage(page)).toBe(3);

  await home(page).evaluate((el) => el.scrollTo(0, 0));
  await page.getByRole('button', { name: /Rack Designer/ }).click();
  await expect(page.getByText('No racks yet')).toBeVisible();
});

test('the Settings motion dial at Off also gives a static home screen', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('nexmap.motionLevel', 'off'));
  await page.goto('/');
  await expect(home(page)).toHaveAttribute('data-motion-level', 'off');
  await expect(home(page).locator('canvas')).toBeVisible();
  await expect(home(page)).not.toHaveClass(/\blenis\b/);
});

test('keyboard: Tab goes through the entry actions in order', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await expect(page.getByRole('button', { name: /Network Designer/ })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: /Rack Designer/ })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Open a .nexmap file' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByText('No racks yet')).toBeVisible();
});

test('nothing on the home screen is fetched from another origin', async ({ page, baseURL }) => {
  const own = new URL(baseURL!).origin;
  const foreign: string[] = [];
  page.on('request', (req) => {
    const url = new URL(req.url());
    if (url.protocol.startsWith('http') && url.origin !== own)
      foreign.push(req.url());
  });
  await page.goto('/');
  await expect(home(page).locator('canvas')).toBeVisible();
  await home(page).evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await page.waitForTimeout(500);
  expect(foreign).toEqual([]);
});

for (const size of [
  { width: 844, height: 390 },
  { width: 320, height: 568 },
]) {
  test(`short screen ${size.width}x${size.height}: arrives at the top, and the way in can be pressed`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await page.goto('/');
    const network = page.getByRole('button', { name: /Network Designer/ });
    await expect(network).toBeFocused();
    expect(await home(page).evaluate((el) => el.scrollTop)).toBe(0);
    // Wherever the button ends up, the model never sits on top of it.
    await network.scrollIntoViewIfNeeded();
    await network.click({ trial: true });
    await page.getByRole('button', { name: /Rack Designer/ }).click();
    await expect(page.getByText('No racks yet')).toBeVisible();
  });
}

test('quick launch keeps the keyboard, closes on Escape, and hands focus back', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  const search = page.getByRole('button', { name: /^Search/ });
  await search.click();
  const launch = page.getByRole('dialog', { name: 'Quick launch' });
  const input = page.getByLabel('Quick launch search');
  await expect(input).toBeFocused();
  for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
  expect(await launch.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(launch).toHaveCount(0);
  await expect(search).toBeFocused();
});
