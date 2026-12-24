import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useProjectStore } from '@/store/projectStore';
import { createDevice, createEmptyDocument, createInterface } from '@/model/schema';
import type { Device } from '@/model/types';
import { downloadBlob } from '@/io/export/raster';
import { DeviceConfigsDialog } from './DeviceConfigsDialog';

vi.mock('@/io/export/raster', () => ({ downloadBlob: vi.fn() }));

const NOW = '2026-01-01T00:00:00.000Z';
const dev = (id: string, type: Device['type'], name: string, p: Partial<Device> = {}) =>
  createDevice(type, 0, 0, 'L', { id, name, ...p });

function load(devices: Device[]) {
  act(() => useProjectStore.getState().loadDoc({ ...createEmptyDocument(NOW), devices }));
}
const preview = () => screen.getByLabelText('Config preview').textContent ?? '';
const options = () => screen.getAllByRole('option').filter((o) => o.closest('[role=listbox]'));

beforeEach(() => {
  vi.mocked(downloadBlob).mockClear();
  load([
    dev('a', 'switch', 'sw-a', { vendor: 'Juniper', interfaces: [createInterface('ge-0/0/0', { vlan: 10 })] }),
    dev('b', 'router', 'rt-b', { vendor: 'Cisco' }),
    dev('c', 'firewall', 'fw-c', { vendor: 'Fortinet' }),
    dev('p', 'printer', 'printer'),
  ]);
});

describe('DeviceConfigsDialog', () => {
  it('opens on the requested device, in its vendor syntax, listing only configurable gear', () => {
    render(<DeviceConfigsDialog deviceId="a" onClose={vi.fn()} />);
    expect(options().map((o) => o.textContent)).toEqual([
      'fw-cFirewall · No matching syntax',
      'rt-bRouter · Cisco IOS / IOS-XE',
      'sw-aSwitch · Juniper Junos (set)',
    ]);
    expect(preview()).toContain('set system host-name sw-a');
  });

  it('switches syntax, searches and moves with the arrow keys', () => {
    render(<DeviceConfigsDialog deviceId="a" onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Syntax'), { target: { value: 'arista-eos' } });
    expect(preview()).toContain('hostname sw-a');
    const search = screen.getByLabelText('Find a device');
    fireEvent.keyDown(search, { key: 'ArrowUp' });
    expect(preview()).toContain('hostname rt-b');
    fireEvent.change(search, { target: { value: 'forti' } });
    expect(options()).toHaveLength(1);
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    expect(preview()).toContain('NexMap has no syntax for Fortinet');
  });

  it('lists what is missing, once, with the ports it applies to', () => {
    render(<DeviceConfigsDialog deviceId="a" onClose={vi.fn()} />);
    const toggle = screen.getByRole('button', { name: /to check or fill in/ });
    expect(within(toggle.parentElement!).getByText('No management IP is set')).toBeTruthy();
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('downloads one, and all but the unsupported ones', async () => {
    render(<DeviceConfigsDialog deviceId="b" onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    expect(vi.mocked(downloadBlob).mock.calls[0]![1]).toBe('rt-b.cfg');
    expect(screen.getByText(/The ZIP skips 1 device/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Download all (2)' }));
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(2));
    expect(vi.mocked(downloadBlob).mock.calls[1]![1]).toMatch(/-configs\.zip$/);
  });

  it('draws a long list a page at a time', () => {
    load(Array.from({ length: 450 }, (_, i) => dev(`d${i}`, 'switch', `sw-${i}`)));
    render(<DeviceConfigsDialog onClose={vi.fn()} />);
    expect(options()).toHaveLength(200);
    fireEvent.click(screen.getByRole('button', { name: 'Show more (250 left)' }));
    expect(options()).toHaveLength(400);
  });

  it('says so when there is nothing to configure', () => {
    load([dev('p', 'printer', 'printer')]);
    render(<DeviceConfigsDialog onClose={vi.fn()} />);
    expect(screen.getByText('Nothing to configure yet')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Copy' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
