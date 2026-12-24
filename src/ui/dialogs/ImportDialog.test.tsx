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

  it('warns when imported names already exist in the design', () => {
    const id = s().addDeviceAt('switch', 0, 0);
    s().updateDevice(id, {}, { name: 'DIST-SW2' });
    render(<ImportDialog onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Paste command output' }));
    fireEvent.change(screen.getByLabelText(/Command output/), { target: { value: CDP } });
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(screen.getByText(/1 of these names already exist in your design/)).toBeTruthy();
  });
});
