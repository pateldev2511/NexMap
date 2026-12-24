import { test, expect, type Page } from '@playwright/test';

/**
 * Command output pasted into a design that already has the device: a review of new,
 * changed and conflicting values, applied as one undo step (never a second copy).
 */

interface Store {
  devicesAll(): { id: string; name: string; model?: string; serial?: string; interfaces?: { name: string; vlan?: number }[] }[];
  linksAll(): unknown[];
  vlansAll(): { vlanId: number; name: string }[];
  addDeviceAt(type: string, x: number, y: number): string;
  updateDevice(id: string, before: unknown, after: unknown): void;
  endEdit(): void;
}
type Win = { __nexmap: { getState(): Store } };

test.use({ viewport: { width: 1600, height: 900 } });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try {
      indexedDB.deleteDatabase('nexmap');
      localStorage.clear();
    } catch {
      /* ignore */
    }
  });
  await page.goto('/');
  await page.getByRole('button', { name: /Network Designer/ }).click();
  await page.getByRole('button', { name: /Blank project/ }).click();
});

const OUTPUT = `core-sw1#show interfaces status
Port      Name               Status       Vlan       Duplex  Speed Type
Gi1/0/1   Reception          connected    10         a-full a-1000 10/100/1000BaseTX
Gi1/0/2   Door camera        connected    20         a-full a-100 10/100/1000BaseTX
Gi1/0/24  Uplink             connected    trunk      a-full a-1000 10/100/1000BaseTX
core-sw1#show vlan brief
VLAN Name                             Status    Ports
---- -------------------------------- --------- -------------------------------
10   Front desk                       active    Gi1/0/1
20   Cameras                          active    Gi1/0/2
core-sw1#show inventory
NAME: "1", DESCR: "C9300-24T"
PID: C9300-24T         , VID: V02  , SN: FCW1111AAAA
core-sw1#show cdp neighbors detail
Device ID: dist-sw2.corp.local
  IP address: 10.0.0.2
Platform: cisco WS-C3850-48P,  Capabilities: Switch IGMP
Interface: GigabitEthernet1/0/24,  Port ID (outgoing port): GigabitEthernet1/0/1
`;

const state = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as Win).__nexmap.getState();
    return {
      devices: s.devicesAll().map((d) => ({
        name: d.name,
        model: d.model,
        serial: d.serial,
        ports: (d.interfaces ?? []).map((i) => `${i.name}:${i.vlan ?? ''}`),
      })),
      links: s.linksAll().length,
      vlans: s.vlansAll().map((v) => `${v.vlanId} ${v.name}`),
    };
  });

async function seed(page: Page) {
  await page.evaluate(() => {
    const s = (window as unknown as Win).__nexmap.getState();
    const id = s.addDeviceAt('switch', 300, 200);
    s.updateDevice(id, {}, {
      name: 'CORE-SW1',
      model: 'C9300',
      interfaces: [{ id: 'p1', name: 'GigabitEthernet1/0/1', vlan: 99 }],
    });
    s.endEdit();
  });
}

async function paste(page: Page, text: string) {
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByRole('button', { name: 'Paste command output' }).click();
  await page.getByLabel(/Command output from/).fill(text);
  await expect(page.getByText(/Found: .*interface status, VLANs, inventory/)).toBeVisible();
  await page.getByRole('button', { name: 'Preview' }).click();
}

test('merges into the matching device, asks about the conflict, undoes in one step', async ({ page }) => {
  await seed(page);
  await paste(page, OUTPUT);
  const dialog = page.getByRole('dialog', { name: 'Import' });

  await expect(dialog.getByLabel('Where core-sw1 goes')).toHaveValue(/.+/);
  await expect(dialog.getByText('Same name')).toBeVisible();
  const conflicts = dialog.getByRole('region', { name: 'Conflicts' });
  await expect(conflicts.getByText('GigabitEthernet1/0/1 VLAN')).toBeVisible();
  await expect(conflicts.getByRole('checkbox', { name: 'GigabitEthernet1/0/1 VLAN' })).not.toBeChecked();
  await expect(dialog.getByRole('region', { name: 'Changed' }).getByText('C9300-24T')).toBeVisible();

  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dialog.getByText(/Imported/)).toBeVisible();
  const after = await state(page);
  expect(after.devices).toEqual([
    { name: 'CORE-SW1', model: 'C9300-24T', serial: 'FCW1111AAAA', ports: ['GigabitEthernet1/0/1:99', 'Gi1/0/2:20', 'Gi1/0/24:'] },
    { name: 'dist-sw2.corp.local', model: 'WS-C3850-48P', serial: undefined, ports: ['Gi1/0/1:'] },
  ]);
  expect(after.links).toBe(1);
  expect(after.vlans).toEqual(['10 Front desk', '20 Cameras']);

  await dialog.getByRole('button', { name: 'Done' }).click();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await state(page)).devices.length).toBe(1);
  expect(await state(page)).toMatchObject({ devices: [{ model: 'C9300', ports: ['GigabitEthernet1/0/1:99'] }], links: 0, vlans: [] });
});

test('a second paste of the same output has nothing left to do', async ({ page }) => {
  await paste(page, OUTPUT);
  const dialog = page.getByRole('dialog', { name: 'Import' });
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await paste(page, OUTPUT);
  await expect(dialog.getByText('Nothing to change.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Import', exact: true })).toBeDisabled();
});

test('pasting on the canvas opens the review when the device is already there', async ({ page }) => {
  await seed(page);
  await page.evaluate((text) => {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, OUTPUT);
  await expect(page.getByRole('dialog', { name: 'Import' }).getByRole('region', { name: 'Conflicts' })).toBeVisible();
  expect((await state(page)).devices).toHaveLength(1);
});
