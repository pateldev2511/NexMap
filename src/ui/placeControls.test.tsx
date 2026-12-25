/** The controls for things the store could do and nothing on screen offered. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useProjectStore } from '@/store/projectStore';
import { RackDesigner } from '@/rack/RackDesigner';
import { Inspector } from './Inspector/Inspector';
import { LocationsPanel } from './LeftSidebar/LocationsPanel';
import { ViewSwitcher } from './ViewSwitcher';

const s = () => useProjectStore.getState();
const pick = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const slot = { ru: 20, ruSpan: 1, mount: 'rack', side: 'front', bay: 'full', depth: 'full' } as const;

let hq: string;
let room: string;
beforeEach(() => {
  s().newProject('2026-01-01T00:00:00.000Z');
  hq = s().addLocation('HQ', 'site');
  room = s().addLocation('Server room', 'room', hq);
});

describe('places', () => {
  it('a device is put in one, and out again, one undo each', () => {
    const d = s().addDeviceAt('router', 0, 0);
    s().select([d]);
    render(<Inspector />);
    pick('Place in Locations', room);
    expect(s().getDevice(d)?.locationId).toBe(room);
    pick('Place in Locations', '');
    expect(s().getDevice(d)?.locationId).toBeUndefined();
    act(() => s().undo());
    expect(s().getDevice(d)?.locationId).toBe(room);
  });

  it('racked gear says where its rack puts it', () => {
    const r = s().addRack('R1');
    s().setRackLocation(r, room);
    const d = s().mountNewDevice('switch', { name: 'sw' }, r, slot)!;
    s().select([d]);
    render(<Inspector />);
    expect(within(screen.getByLabelText('Place in Locations')).getByText('Where its rack is: HQ/Server room')).toBeTruthy();
  });

  it('a place is moved inside another, never into itself', () => {
    const annexe = s().addLocation('Annexe', 'building');
    render(<LocationsPanel />);
    fireEvent.click(screen.getByLabelText('Name of HQ').closest('div')!);
    const inside = screen.getByLabelText('Place that HQ is inside');
    const offered = [...inside.querySelectorAll('option')].map((o) => o.value);
    expect(offered).toEqual(['', annexe]);
    fireEvent.change(inside, { target: { value: annexe } });
    expect(s().locationsAll().find((l) => l.id === hq)?.parentId).toBe(annexe);
    expect(screen.getByText('Annexe/HQ')).toBeTruthy();
  });

  it('among the racks, picking a place keeps the panel and offers the gear standing there', () => {
    const r = s().addRack('R1');
    s().setRackLocation(r, hq);
    const d = s().mountNewDevice('switch', { name: 'sw' }, r, slot)!;
    render(<LocationsPanel picks="gear" />);
    fireEvent.click(screen.getByLabelText('Name of HQ').closest('div')!);
    expect([...s().selection]).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Select the unit here' }));
    expect([...s().selection]).toEqual([d]);
  });
});

describe('a rack’s details', () => {
  it('its place, height and depth are set where the rack is', () => {
    const r = s().addRack('R1');
    s().mountNewDevice('switch', { name: 'sw' }, r, slot);
    render(<RackDesigner />);
    const rack = () => s().racksAll()[0]!;
    pick('Room', room);
    expect(rack().locationId).toBe(room);
    pick('Depth (mm)', '600');
    expect(rack().depthMm).toBe(600);
    const height = screen.getByLabelText('Height (U)');
    fireEvent.change(height, { target: { value: '2' } });
    expect(rack().ruHeight).toBe(42); // "24" on its way
    fireEvent.change(height, { target: { value: '24' } });
    fireEvent.blur(height);
    expect(rack().ruHeight).toBe(24);
    fireEvent.change(height, { target: { value: '6' } });
    fireEvent.blur(height);
    expect(rack().ruHeight).toBe(20);
    expect(screen.getByText(/Gear reaches U20/)).toBeTruthy();
  });

  it('a first room can be made from it, starting with the name typed as its site', () => {
    s().newProject('2026-01-01T00:00:00.000Z');
    const r = s().addRack('R1');
    s().updateRack(r, {}, { site: 'Head office' });
    render(<RackDesigner />);
    pick('Room', 'new:');
    expect(screen.getByLabelText<HTMLInputElement>('Room').value).toBe('Head office');
    pick('Room', 'Server room');
    fireEvent.click(screen.getByRole('button', { name: 'Make room' }));
    expect(s().locationsAll().map((l) => [l.name, l.kind])).toEqual([['Server room', 'room']]);
    expect(s().racksAll()[0]!.locationId).toBe(s().locationsAll()[0]!.id);
  });
});

describe('patch panels', () => {
  it.each([
    ['the Inspector', () => render(<Inspector />)],
    ['the Rack Designer', () => { render(<RackDesigner />); fireEvent.click(screen.getByRole('button', { name: 'cabling' })); }],
  ])('front and rear are joined from %s, once', (_, show) => {
    const r = s().addRack('R1');
    const pp = s().mountNewDevice('patch-panel', { name: 'pp', interfaces: [{ id: 'a', name: '1' }, { id: 'b', name: '2' }] }, r, slot)!;
    s().select([pp]);
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Join front and rear ports (2)' }));
    expect(s().getDevice(pp)!.interfaces!.map((i) => i.name)).toEqual(['1', '2', '1r', '2r']);
    expect(s().flash).toMatch(/joined 2 front ports to the rear/);
    expect(screen.queryByRole('button', { name: /Join front and rear/ })).toBeNull();
  });

  it('is not offered for a switch', () => {
    const d = s().addDeviceAt('switch', 0, 0);
    s().addInterface(d);
    s().select([d]);
    render(<Inspector />);
    expect(screen.queryByRole('button', { name: /Join front and rear/ })).toBeNull();
  });
});

describe('views', () => {
  it('the current one is renamed; an empty name changes nothing', () => {
    const id = s().addView('Vew 1');
    render(<ViewSwitcher />);
    const ask = vi.spyOn(window, 'prompt').mockReturnValueOnce('View 1').mockReturnValueOnce('  ').mockReturnValueOnce(null);
    const rename = screen.getByRole('button', { name: 'Rename current view' });
    fireEvent.click(rename);
    expect(ask).toHaveBeenCalledWith('View name', 'Vew 1');
    fireEvent.click(rename);
    fireEvent.click(rename);
    expect(s().viewsAll().find((v) => v.id === id)?.name).toBe('View 1');
    ask.mockRestore();
  });
});

describe('prices', () => {
  it('one is typed on the device, or on several at once, and the export says how far it got', () => {
    const r = s().addRack('R1');
    const [a, b] = ['a', 'b'].map((name, i) => s().mountNewDevice('switch', { name }, r, { ...slot, ru: 10 + i })!) as [string, string];
    s().select([a]);
    render(<RackDesigner />);
    fireEvent.click(screen.getByRole('button', { name: 'asset' }));
    pick('Price (USD)', '1250.5');
    expect(s().getDevice(a)?.priceUsd).toBe(1250.5);
    fireEvent.click(screen.getByRole('button', { name: 'Export handoff' }));
    expect(screen.getByText(/\$1,250\.50 for the 1 with a price/)).toBeTruthy();
    act(() => s().select([a, b]));
    pick('Price of each (USD)', '900');
    fireEvent.click(screen.getByRole('button', { name: 'Apply to 2' }));
    expect([a, b].map((id) => s().getDevice(id)?.priceUsd)).toEqual([900, 900]);
    expect(screen.getByText(/\$1,800\.00 in all/)).toBeTruthy();
  });
});
