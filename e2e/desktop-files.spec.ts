import { expect, test, type Page } from '@playwright/test';

/** Files the desktop app made are refused, kindly, at every way into the web app. */
const NOW = '2026-01-01T00:00:00.000Z';
const MESSAGE = /made with the NexMap desktop app\. Desktop and web projects are separate/;

const desktopFile = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    schemaVersion: 8,
    appVersion: '0.3.0',
    madeWith: 'nexmap-desktop',
    project: { id: 'p-desktop', name: 'From the desktop', createdAt: NOW, updatedAt: NOW, description: '', units: 'px' },
    layers: [{ id: 'L', name: 'Default', visible: true, locked: false, order: 0 }],
    devices: [
      { id: 'd1', kind: 'device', type: 'router', name: 'DESKTOP-R1', x: 200, y: 200, width: 56, height: 40, layerId: 'L', interfaces: [] },
    ],
    links: [],
    ...over,
  });
const upload = (text: string, name = 'plan.nexmap') => ({ name, mimeType: 'application/json', buffer: Buffer.from(text) });

type Win = {
  __nexmap: { getState(): { devicesAll(): { name: string }[]; getDocument(): unknown; addDeviceAt(t: string, x: number, y: number): string } };
};
const names = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).__nexmap.getState().devicesAll().map((d) => d.name));

async function start(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: /Blank project/ }).click();
  await page.evaluate(() => void (window as unknown as Win).__nexmap.getState().addDeviceAt('switch', 300, 200));
}

/** The message is showing, with a link to the desktop app that can really be clicked. */
async function expectRefusal(page: Page) {
  await expect(page.getByText(MESSAGE)).toBeVisible();
  const link = page.getByText(MESSAGE).getByRole('link', { name: 'nexmap.xyz' });
  await expect(link).toHaveAttribute('href', 'https://nexmap.xyz/');
  await link.click({ trial: true });
}

test.beforeEach(({ page }) =>
  page.addInitScript(() => {
    for (const k of ['showSaveFilePicker', 'showOpenFilePicker']) delete (window as unknown as Record<string, unknown>)[k];
  }),
);

test('opening from the launch screen stays there and says why', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('open-file-input').setInputFiles(upload(desktopFile()));
  await expectRefusal(page);
  await expect(page.getByRole('button', { name: /Network Designer/ })).toBeVisible();
});

test('a protected one is refused on the launch screen without asking for its password', async ({ page }) => {
  await page.goto('/');
  const envelope = JSON.stringify({ format: 'nexmap-protected', version: 1, madeWith: 'nexmap-desktop', kdf: {}, cipher: {}, data: '' });
  await page.getByTestId('open-file-input').setInputFiles(upload(envelope));
  await expectRefusal(page);
  await expect(page.getByRole('dialog', { name: /password/ })).toHaveCount(0);
});

test('opening in the editor, importing, dropping, pasting and comparing leave the open project alone', async ({ page }) => {
  await start(page);
  const before = await names(page);

  await page.getByTestId('open-file-input').setInputFiles(upload(desktopFile()));
  await expectRefusal(page);

  await page.getByRole('button', { name: 'Import', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: /Import/ });
  for (const name of ['plan.nexmap', 'plan.json']) {
    await dialog.locator('input[type=file]').setInputFiles(upload(desktopFile(), name));
    await expect(dialog.getByText(MESSAGE)).toBeVisible();
    await expect(dialog.getByRole('link', { name: 'nexmap.xyz' })).toBeVisible();
  }
  await dialog.getByRole('button', { name: 'Close' }).first().click();

  await page.evaluate((text) => {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    document.body.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
  }, desktopFile());
  await expect(page.getByRole('status').getByText(MESSAGE)).toBeVisible();

  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('compare with another');
  await page.keyboard.press('Enter');
  const compare = page.getByRole('dialog', { name: 'Compare with another version' });
  await compare.evaluate((el, text) => {
    const data = new DataTransfer();
    data.items.add(new File([text], 'plan.nexmap'));
    el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data }));
  }, desktopFile());
  await expect(compare.getByRole('alert')).toContainText(MESSAGE);
  await expect(compare.getByRole('link', { name: 'nexmap.xyz' })).toBeVisible();

  expect(await names(page)).toEqual(before);
});

test('a recovery copy marked as the desktop app’s is not loaded', async ({ page }) => {
  await page.addInitScript(
    ([doc, now]) => {
      const d = JSON.parse(doc!);
      localStorage.setItem(
        'nexmap.pendingDraft',
        JSON.stringify({ projectId: d.project.id, name: d.project.name, generation: 1, updatedAt: now, deviceCount: 1, doc: d }),
      );
    },
    [desktopFile(), NOW],
  );
  await page.goto('/');
  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: 'Recover', exact: true }).click();
  await expectRefusal(page);
  expect(await names(page)).toEqual([]);
});
