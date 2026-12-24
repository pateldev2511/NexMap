/** Image import: an unreadable file shows the read-error message instead of hanging (#73). */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ImportDialog } from './ImportDialog';
import { useProjectStore } from '@/store/projectStore';

afterEach(() => vi.unstubAllGlobals());

describe('ImportDialog', () => {
  it('reports an image the browser cannot read', async () => {
    class FailingReader {
      error = new Error('NotReadableError');
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onabort: (() => void) | null = null;
      readAsDataURL() {
        queueMicrotask(() => this.onerror?.());
      }
    }
    vi.stubGlobal('FileReader', FailingReader);
    const { container } = render(<ImportDialog onClose={() => {}} />);
    const input = container.querySelector('input[type=file]') as HTMLInputElement;
    const file = new File([new Uint8Array([1, 2, 3])], 'pic.png', { type: 'image/png' });
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(screen.getByText(/Could not read this file/)).toBeTruthy());
    expect(screen.getByText(/Nothing was imported/)).toBeTruthy();
  });
});

const CDP = `core-sw1#show cdp neighbors detail
-------------------------
Device ID: dist-sw2
Entry address(es):
  IP address: 10.0.0.2
Platform: cisco WS-C3850-48P,  Capabilities: Router Switch IGMP
Interface: GigabitEthernet1/0/1,  Port ID (outgoing port): GigabitEthernet1/0/24
Holdtime : 148 sec
-------------------------
Device ID: acc-sw3
Entry address(es):
  IP address: 10.0.0.3
Platform: cisco WS-C2960X-24TS-L,  Capabilities: Switch IGMP
Interface: GigabitEthernet1/0/2,  Port ID (outgoing port): GigabitEthernet0/1
Holdtime : 150 sec
`;
const ARP = `core-sw1#show ip arp
Protocol  Address          Age (min)  Hardware Addr   Type   Interface
Internet  10.0.10.20              5   aabb.ccdd.0020  ARPA   Vlan10
Internet  10.0.10.21             12   aabb.ccdd.0021  ARPA   Vlan10
`;
const s = () => useProjectStore.getState();

/** jsdom's File has no .text(); give it one. */
function textFile(content: string, name: string): File {
  const f = new File([content], name);
  Object.defineProperty(f, 'text', { value: () => Promise.resolve(content) });
  return f;
}

function pickFile(container: HTMLElement, file: File) {
  const input = container.querySelector('input[type=file]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [file] } });
}

describe('ImportDialog: switch command output', () => {
  beforeEach(() => s().newProject('2026-01-01T00:00:00.000Z'));

  it('imports a .txt of CDP detail as one undo step', async () => {
    const { container } = render(<ImportDialog onClose={() => {}} />);
    pickFile(container, textFile(CDP, 'cdp.txt'));
    await waitFor(() => expect(screen.getByText(/will import/)).toBeTruthy());
    const summary = screen.getByText(/will import/).textContent ?? '';
    expect(summary).toMatch(/3\s*devices and\s*2\s*links/);
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(s().devicesAll()).toHaveLength(3);
    expect(s().linksAll()).toHaveLength(2);
    s().undo();
    expect(s().devicesAll()).toHaveLength(0);
    expect(s().linksAll()).toHaveLength(0);
  });

  it('explains a .txt that is not command output, and lets you choose another file', async () => {
    const { container } = render(<ImportDialog onClose={() => {}} />);
    pickFile(container, textFile('just some prose about my network', 'notes.txt'));
    await waitFor(() => expect(screen.getByText(/NexMap looked for CDP or LLDP/)).toBeTruthy());
    expect(screen.getByText(/ARP tables/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Import' }).hasAttribute('disabled')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Choose another file' }));
    pickFile(container, textFile(CDP, 'cdp.log'));
    await waitFor(() => expect(screen.getByText(/will import/)).toBeTruthy());
  });

  it('never routes a CSV through the command-output parser', async () => {
    const { container } = render(<ImportDialog onClose={() => {}} />);
    pickFile(container, textFile('name,type\nsw1,switch', 'd.csv'));
    await waitFor(() => expect(screen.getByText(/importing as/)).toBeTruthy());
  });

  it('paste: status follows the text, Preview waits until recognised, then confirms', async () => {
    render(<ImportDialog onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Paste command output' }));
    const area = screen.getByLabelText(/Command output/) as HTMLTextAreaElement;
    const preview = screen.getByRole('button', { name: 'Preview' });
    expect(screen.getByText(/Nothing recognised yet/)).toBeTruthy();
    expect(preview.hasAttribute('disabled')).toBe(true);
    fireEvent.change(area, { target: { value: CDP } });
    expect(screen.getByText(/Found: CDP neighbours \(detail\)/)).toBeTruthy();
    expect(preview.hasAttribute('disabled')).toBe(false);
    fireEvent.click(preview);
    expect(screen.getByText(/will import/).textContent).toMatch(/3\s*devices and\s*2\s*links/);
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(s().devicesAll()).toHaveLength(3);
  });

  it('paste: ARP input notes the inferred links', () => {
    render(<ImportDialog onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Paste command output' }));
    fireEvent.change(screen.getByLabelText(/Command output/), { target: { value: ARP } });
    expect(screen.getByText(/Found: ARP table/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(screen.getByText(/2 of the links are inferred/)).toBeTruthy();
  });

  it('merges into a device you already have instead of adding a second one', () => {
    const id = s().addDeviceAt('switch', 0, 0);
    s().updateDevice(id, {}, { name: 'DIST-SW2', model: 'Old model' });
    render(<ImportDialog onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Paste command output' }));
    fireEvent.change(screen.getByLabelText(/Command output/), { target: { value: CDP } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(screen.getByText('Same name')).toBeTruthy();
    // The user's model is a conflict: shown, unticked, untouched unless chosen.
    const model = screen.getByRole('checkbox', { name: 'Model' }) as HTMLInputElement;
    expect(model.checked).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(s().devicesAll()).toHaveLength(3);
    const merged = s().getDevice(id)!;
    expect(merged).toMatchObject({ name: 'DIST-SW2', model: 'Old model', managementIp: '10.0.0.2' });
    s().undo();
    expect(s().devicesAll()).toHaveLength(1);
    expect(s().getDevice(id)!.managementIp).toBeUndefined();
  });

  it('a ticked conflict replaces the value; an unticked group is left out', () => {
    const id = s().addDeviceAt('switch', 0, 0);
    s().updateDevice(id, {}, { name: 'dist-sw2', model: 'Old model' });
    render(<ImportDialog initialText={CDP} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Model' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'All new' }));
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(s().devicesAll()).toHaveLength(1);
    expect(s().getDevice(id)!.model).toBe('WS-C3850-48P');
    expect(s().getDevice(id)!.managementIp).toBeUndefined();
  });

  it('a nameless snippet goes to the selected device, or the one you pick', () => {
    const a = s().addDeviceAt('switch', 0, 0);
    const b = s().addDeviceAt('switch', 200, 0);
    s().updateDevice(a, {}, { name: 'alpha' });
    s().updateDevice(b, {}, { name: 'beta' });
    s().select([a]);
    render(
      <ImportDialog
        initialText={'interface Gi1/0/1\n description Printer\n switchport access vlan 7'}
        onClose={() => {}}
      />,
    );
    const target = screen.getByLabelText('Where This device goes') as HTMLSelectElement;
    expect(target.value).toBe(a);
    fireEvent.focus(target);
    fireEvent.change(target, { target: { value: b } });
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(s().getDevice(a)!.interfaces).toEqual([]);
    expect(s().getDevice(b)!.interfaces).toMatchObject([{ name: 'Gi1/0/1', vlan: 7, notes: 'Printer' }]);
  });

  it('a thousand ARP hosts do not become a thousand rows at once', () => {
    const rows = Array.from({ length: 900 }, (_, i) =>
      `Internet  10.0.${i >> 8}.${(i % 250) + 1}   5   aabb.cc${(i >> 8).toString(16).padStart(2, '0')}.${i.toString(16).padStart(4, '0')}  ARPA   Vlan10`,
    );
    render(<ImportDialog initialText={['core#show ip arp', ...rows].join('\n')} onClose={() => {}} />);
    expect(screen.getAllByRole('checkbox').length).toBeLessThan(120);
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(s().devicesAll().length).toBeGreaterThan(500);
  });
});
