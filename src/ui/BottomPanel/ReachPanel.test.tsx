/**
 * Path check panel: renders over the real store; the answers come from the (separately
 * tested) reachability engine, so these tests cover wiring: pickers, trail, selection.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { ReachPanel } from './ReachPanel';
import { pickPathEnd, usePathStore } from '@/canvas/path/pathStore';
import { useProjectStore } from '@/store/projectStore';
import { defaultDeviceName } from '@/model/schema';
import type { DeviceType } from '@/model/types';

const s = () => useProjectStore.getState();
beforeEach(() => s().newProject('2026-01-01T00:00:00.000Z'));

let seq = 0;
function dev(type: DeviceType, name: string, ip?: string): string {
  const id = s().addDeviceAt(type, 100 * seq++, 0);
  s().updateDevice(id, {}, { name, ...(ip ? { managementIp: ip } : {}) });
  return id;
}
const label = (type: DeviceType, name: string, ip?: string) =>
  [name, ip, defaultDeviceName(type)].filter(Boolean).join(' · ');

function pick(which: 'From' | 'To', text: string) {
  const input = screen.getByRole('combobox', { name: `${which} device` });
  fireEvent.change(input, { target: { value: text } });
}
const value = (which: 'From' | 'To') =>
  (screen.getByRole('combobox', { name: `${which} device` }) as HTMLInputElement).value;
const trail = () =>
  within(screen.getByRole('list', { name: 'Path' }))
    .getAllByRole('button')
    .map((b) => b.textContent?.replace('routes', '').trim());

/** PC (10.0.0.2) - SW - SRV (10.0.0.3), one subnet. */
function lan() {
  s().addSubnet('10.0.0.0/24');
  const pc = dev('end-user', 'PC 1', '10.0.0.2');
  const sw = dev('switch', 'Access SW');
  const srv = dev('server', 'SRV', '10.0.0.3');
  s().connect(pc, sw);
  s().connect(sw, srv);
  return { pc, sw, srv };
}

describe('ReachPanel', () => {
  beforeEach(() => {
    seq = 0;
  });

  it('shows a plain-English empty state before both ends are chosen', () => {
    render(<ReachPanel />);
    expect(screen.getByText(/Pick two devices to see whether traffic/)).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Path' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try an example' })).toBeNull();
  });

  it('offers a deterministic example once the design has linked devices', () => {
    lan();
    render(<ReachPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Try an example' }));
    expect(value('From')).toBe(label('end-user', 'PC 1', '10.0.0.2'));
    expect(value('To')).toBe(label('server', 'SRV', '10.0.0.3'));
    expect(trail()).toEqual(['PC 1', 'Access SW', 'SRV']);
  });

  it('shows verdict, headline and the hop chips in order', () => {
    lan();
    render(<ReachPanel />);
    pick('From', label('end-user', 'PC 1', '10.0.0.2'));
    pick('To', label('server', 'SRV', '10.0.0.3'));
    const status = screen.getByRole('status');
    expect(within(status).getByText(/Likely|Reachable/)).toBeTruthy();
    expect(status.textContent).toContain('PC 1 can');
    expect(trail()).toEqual(['PC 1', 'Access SW', 'SRV']);
    expect(screen.getByText(/Only one path/)).toBeTruthy();
    expect(screen.getByText(/Design check only/)).toBeTruthy();
  });

  it('shows Blocked and the fail check for different subnets with no router', () => {
    s().addSubnet('10.0.0.0/24');
    s().addSubnet('10.0.1.0/24');
    const a = dev('end-user', 'PC A', '10.0.0.2');
    const sw = dev('switch', 'SW');
    const b = dev('end-user', 'PC B', '10.0.1.2');
    s().connect(a, sw);
    s().connect(sw, b);
    render(<ReachPanel />);
    pick('From', label('end-user', 'PC A', '10.0.0.2'));
    pick('To', label('end-user', 'PC B', '10.0.1.2'));
    expect(within(screen.getByRole('status')).getByText(/Blocked/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /no router/ })).toBeTruthy();
    expect(screen.getAllByRole('img', { name: 'Problem' }).length).toBeGreaterThan(0);
  });

  it('shows No path for devices that are not connected', () => {
    const a = dev('end-user', 'PC A');
    const b = dev('server', 'SRV');
    render(<ReachPanel />);
    pick('From', label('end-user', 'PC A'));
    pick('To', label('server', 'SRV'));
    expect(within(screen.getByRole('status')).getByText(/No path/)).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Path' })).toBeNull();
    expect(a).not.toBe(b);
  });

  it('swap reverses the trail', () => {
    lan();
    render(<ReachPanel />);
    pick('From', label('end-user', 'PC 1', '10.0.0.2'));
    pick('To', label('server', 'SRV', '10.0.0.3'));
    fireEvent.click(screen.getByRole('button', { name: 'Swap From and To' }));
    expect(trail()).toEqual(['SRV', 'Access SW', 'PC 1']);
    expect(value('From')).toBe(label('server', 'SRV', '10.0.0.3'));
  });

  it('"Use selection" fills both ends from two selected devices', () => {
    const { pc, srv } = lan();
    render(<ReachPanel />);
    act(() => s().select([srv, pc]));
    fireEvent.click(screen.getByRole('button', { name: 'Use selection' }));
    expect(trail()).toEqual(['SRV', 'Access SW', 'PC 1']);
  });

  it('prefills when mounted with exactly two devices selected', () => {
    const { pc, srv } = lan();
    s().select([pc, srv]);
    render(<ReachPanel />);
    expect(value('From')).toContain('PC 1');
    expect(value('To')).toContain('SRV');
  });

  it('one selected device gets a "use selected" button per picker', () => {
    const { sw } = lan();
    render(<ReachPanel />);
    act(() => s().select([sw]));
    fireEvent.click(screen.getByRole('button', { name: 'Use the selected device as To' }));
    expect(value('To')).toContain('Access SW');
    expect(value('From')).toBe('');
  });

  it('clicking a hop chip focuses that device', () => {
    const { sw } = lan();
    const spy = vi.fn();
    useProjectStore.setState({ focusObject: spy });
    render(<ReachPanel />);
    pick('From', label('end-user', 'PC 1', '10.0.0.2'));
    pick('To', label('server', 'SRV', '10.0.0.3'));
    fireEvent.click(within(screen.getByRole('list', { name: 'Path' })).getByRole('button', { name: 'Access SW' }));
    expect(spy).toHaveBeenCalledWith(sw);
  });

  it('marks routing hops and shows port labels', () => {
    s().addSubnet('10.0.0.0/24');
    s().addSubnet('10.0.1.0/24');
    const a = dev('end-user', 'PC A', '10.0.0.2');
    const r = dev('router', 'Core Router');
    const b = dev('end-user', 'PC B', '10.0.1.2');
    const l1 = s().connect(a, r)!;
    s().connect(r, b);
    s().updateLink(l1, {}, { targetInterface: 'Gi0/1' });
    render(<ReachPanel />);
    pick('From', label('end-user', 'PC A', '10.0.0.2'));
    pick('To', label('end-user', 'PC B', '10.0.1.2'));
    expect(screen.getByRole('img', { name: 'routes between networks' })).toBeTruthy();
    expect(screen.getByText('[Gi0/1]')).toBeTruthy();
  });

  it('"Select route" selects every hop device and link', () => {
    const { pc, sw, srv } = lan();
    render(<ReachPanel />);
    pick('From', label('end-user', 'PC 1', '10.0.0.2'));
    pick('To', label('server', 'SRV', '10.0.0.3'));
    fireEvent.click(screen.getByRole('button', { name: 'Select route' }));
    const links = s().linksAll().map((l) => l.id);
    expect(links).toHaveLength(2);
    expect(s().selection).toEqual(new Set([pc, sw, srv, ...links]));
  });

  it('a check with objectIds selects them', () => {
    const { pc, srv } = lan();
    s().updateDevice(srv, {}, { managementIp: '10.0.0.2' }); // duplicate address -> warn check
    render(<ReachPanel />);
    pick('From', label('end-user', 'PC 1', '10.0.0.2'));
    pick('To', label('server', 'SRV', '10.0.0.2'));
    fireEvent.click(screen.getByRole('button', { name: /same address/ }));
    expect(s().selection).toEqual(new Set([pc, srv]));
  });

  it('clears a picker when its device is deleted', () => {
    const { srv } = lan();
    render(<ReachPanel />);
    pick('From', label('end-user', 'PC 1', '10.0.0.2'));
    pick('To', label('server', 'SRV', '10.0.0.3'));
    act(() => {
      s().select([srv]);
      s().deleteSelection();
    });
    expect(value('To')).toBe('');
    expect(value('From')).toContain('PC 1');
    expect(screen.queryByRole('list', { name: 'Path' })).toBeNull();
  });

  it('updates live when a link is added between unconnected devices', () => {
    const a = dev('end-user', 'PC A');
    const b = dev('server', 'SRV');
    render(<ReachPanel />);
    pick('From', label('end-user', 'PC A'));
    pick('To', label('server', 'SRV'));
    expect(within(screen.getByRole('status')).getByText(/No path/)).toBeTruthy();
    act(() => {
      s().connect(a, b);
    });
    expect(trail()).toEqual(['PC A', 'SRV']);
    expect(within(screen.getByRole('status')).queryByText(/No path/)).toBeNull();
  });

  it('keeps devices with identical names individually selectable', () => {
    const a = dev('server', 'Twin');
    const b = dev('server', 'Twin');
    const sw = dev('switch', 'SW');
    s().connect(a, sw);
    render(<ReachPanel />);
    pick('To', label('switch', 'SW'));
    const first = label('server', 'Twin');
    const second = `${first} (#2)`;
    const results: string[] = [];
    for (const l of [first, second]) {
      pick('From', l);
      expect(value('From')).toBe(l);
      results.push(screen.getByRole('status').textContent ?? '');
    }
    // Exactly one of the two same-named devices is the one wired to SW.
    expect(results.filter((t) => t.includes('No path'))).toHaveLength(1);
    expect(results.filter((t) => !t.includes('No path'))).toHaveLength(1);
    expect(b).not.toBe(a);
  });
});

describe('the path on the canvas', () => {
  beforeEach(() => {
    seq = 0;
  });
  it('picks both ends by clicking devices, hands over the route, and takes it back on close', () => {
    const { pc, sw, srv } = lan();
    const { unmount } = render(<ReachPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Pick on the canvas' }));
    expect(usePathStore.getState().picking).toBe('from');
    act(() => pickPathEnd(pc));
    expect(usePathStore.getState().picking).toBe('to');
    act(() => pickPathEnd(srv));
    expect(usePathStore.getState().picking).toBeNull();
    expect(value('From')).toContain('PC 1');
    expect(usePathStore.getState().route?.deviceIds).toEqual([pc, sw, srv]);

    fireEvent.click(screen.getByRole('button', { name: 'Pick To on the canvas' }));
    act(() => pickPathEnd(sw));
    expect(usePathStore.getState()).toMatchObject({ picking: null, route: { deviceIds: [pc, sw] } });

    fireEvent.click(screen.getByRole('button', { name: 'Pick To on the canvas' }));
    unmount();
    expect(usePathStore.getState()).toMatchObject({ picking: null, route: null });
  });
});
