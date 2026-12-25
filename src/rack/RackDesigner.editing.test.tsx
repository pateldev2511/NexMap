/** Editing in the rack designer: what the keys, the inspector and the library act on. */
import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { RackDesigner } from './RackDesigner';
import { rackPaletteCommands } from './rackCommands';
import { keyboardRouter } from '@/input/router';
import { useProjectStore } from '@/store/projectStore';

const s = () => useProjectStore.getState();
const iface = (id: string) => ({ id, name: id });
const slot = (ru: number) => ({ ru, ruSpan: 1, mount: 'rack', side: 'front', bay: 'full', depth: 'full' }) as const;
const mount = (rackId: string, name: string, ru: number) =>
  s().mountNewDevice('switch', { name, interfaces: [iface(`${name}-1`), iface(`${name}-2`)] }, rackId, slot(ru))!;
const at = (id: string) => [s().getDevice(id)?.rackId, s().getDevice(id)?.ru];
const press = (key: string) => act(() => keyboardRouter.handleKeyDown(new KeyboardEvent('keydown', { key })));
const inspector = () => within(screen.getByRole('region', { name: 'Inspector' }));
const library = () => within(screen.getByRole('region', { name: 'Device library' }));

let a: string;
let b: string;
let sw: string;
let sw2: string;
beforeEach(() => {
  s().newProject('2026-01-01T00:00:00.000Z');
  a = s().addRack('Rack A');
  b = s().addRack('Rack B');
  sw = mount(a, 'sw-1', 10);
  sw2 = mount(b, 'sw-2', 10);
  render(<RackDesigner />);
});

describe('keys act on the whole selection, where it is', () => {
  it('a nudge stays in the unit’s own rack when another rack is focused', () => {
    act(() => s().select([sw2])); // selected without focusing its rack, as Shift+click does
    press('ArrowDown');
    expect(at(sw2)).toEqual([b, 9]);
  });

  it('nudges every selected unit in one undo', () => {
    const other = mount(a, 'sw-3', 11);
    act(() => s().select([sw, other, sw2]));
    press('ArrowUp');
    expect([at(sw), at(other), at(sw2)]).toEqual([[a, 11], [a, 12], [b, 11]]);
    act(() => s().undo());
    expect([at(sw), at(other), at(sw2)]).toEqual([[a, 10], [a, 11], [b, 10]]);
  });

  it('Delete removes every selected unit in one undo', () => {
    act(() => s().select([sw, sw2]));
    press('Delete');
    expect(s().devicesAll()).toHaveLength(0);
    act(() => s().undo());
    expect(s().devicesAll()).toHaveLength(2);
  });
});

describe('cables', () => {
  let cable: string;
  beforeEach(() => {
    act(() => {
      cable = s().connectRackCable({ deviceId: sw, ifaceId: 'sw-1-1' }, { deviceId: sw2, ifaceId: 'sw-2-1' }, '#2563eb')!;
    });
  });
  const rows = () => screen.getAllByText('sw-1:sw-1-1 → sw-2:sw-2-1').map((e) => e.parentElement!);

  it('Delete takes the cable picked in the Cabling tab, not its device', () => {
    act(() => s().select([sw]));
    fireEvent.click(inspector().getByRole('button', { name: 'cabling' }));
    fireEvent.click(rows()[0]!);
    press('Delete');
    expect(s().rackCablesAll()).toHaveLength(0);
    expect(s().getDevice(sw)).toBeTruthy();
    press('Delete'); // and with no cable picked, the device again
    expect(s().getDevice(sw)).toBeUndefined();
  });

  it('a click on a schedule row selects its cable; only hovering doesn’t', () => {
    fireEvent.mouseEnter(rows()[0]!);
    press('Delete');
    expect(s().rackCablesAll()).toHaveLength(1);
    fireEvent.click(rows()[0]!);
    press('Delete');
    expect(s().getRackCable?.(cable) ?? s().rackCablesAll()[0]).toBeUndefined();
  });

  it('picking a device lets go of the cable', () => {
    fireEvent.click(rows()[0]!);
    fireEvent.change(screen.getByLabelText(/^Search devices/), { target: { value: 'sw-1' } });
    fireEvent.keyDown(screen.getByLabelText(/^Search devices/), { key: 'Enter' });
    press('Delete');
    expect(s().rackCablesAll()).toHaveLength(0); // gone with its device
    expect(s().getDevice(sw)).toBeUndefined();
  });
});

describe('gear without a rack', () => {
  it('unmounted gear is listed, reads sanely, and goes back at the same height', () => {
    act(() => s().updateDevice(sw, { ruSpan: 1 }, { ruSpan: 2 }));
    act(() => s().select([sw]));
    fireEvent.click(inspector().getByRole('button', { name: 'Unmount' }));
    expect(library().getByText('Unplaced gear · 1')).toBeTruthy();
    expect(inspector().getByText('Not in a rack')).toBeTruthy();
    fireEvent.click(library().getByRole('button', { name: /^sw-1/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Place at U/ }));
    expect(s().getDevice(sw)).toMatchObject({ rackId: a, ruSpan: 2 });
    expect(s().devicesAll()).toHaveLength(2); // the same unit, not a copy
    expect(library().queryByText(/^Unplaced gear/)).toBeNull();
  });

  it('“Place in rack” offers every rack, the one it came from included', () => {
    act(() => { s().unmountFromRack(sw); s().select([sw]); });
    fireEvent.change(inspector().getByLabelText('Move device to another rack'), { target: { value: a } });
    expect(at(sw)[0]).toBe(a);
  });

  it('can be deleted from the list', () => {
    act(() => s().unmountFromRack(sw));
    fireEvent.click(library().getByRole('button', { name: 'Delete sw-1' }));
    expect(s().getDevice(sw)).toBeUndefined();
  });
});

describe('the rack itself', () => {
  it('is renamed and capped in the inspector', () => {
    fireEvent.change(inspector().getByLabelText('Rack name'), { target: { value: 'MDF' } });
    fireEvent.change(inspector().getByLabelText('Power cap (W)'), { target: { value: '5000' } });
    fireEvent.change(inspector().getByLabelText('Weight cap (kg)'), { target: { value: '-3' } });
    expect(s().racksAll()[0]).toMatchObject({ name: 'MDF', maxWatts: 5000 });
    expect(s().racksAll()[0]!.maxWeightKg).toBeUndefined();
  });

  it('is deleted with its gear kept, in one undo', () => {
    fireEvent.click(inspector().getByRole('button', { name: 'Delete rack' }));
    expect(s().racksAll().map((r) => r.id)).toEqual([b]);
    expect(library().getByText('Unplaced gear · 1')).toBeTruthy();
    act(() => s().undo());
    expect(at(sw)).toEqual([a, 10]);
  });
});

it('watts can’t go negative', () => {
  act(() => s().select([sw]));
  fireEvent.click(inspector().getByRole('button', { name: 'power' }));
  fireEvent.change(inspector().getAllByRole('spinbutton')[0]!, { target: { value: '-9000' } });
  expect(s().getDevice(sw)!.watts).toBe(0);
});

describe('Escape', () => {
  it('closes the Export drawer, from the page and from a field in it', () => {
    const open = () => fireEvent.click(screen.getByRole('button', { name: 'Export handoff' }));
    open();
    press('Escape');
    expect(screen.queryByRole('dialog', { name: 'Export handoff' })).toBeNull();
    open();
    fireEvent.keyDown(within(screen.getByRole('dialog')).getByRole('combobox'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('closes the parts list from its text box', () => {
    fireEvent.click(screen.getByRole('button', { name: 'Parts list' }));
    fireEvent.keyDown(screen.getByLabelText('Parts list'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('Find', () => {
  const box = () => screen.getByLabelText(/^Search devices/);
  const enter = (shiftKey = false) => fireEvent.keyDown(box(), { key: 'Enter', shiftKey });
  it.each(['Row view', 'Single rack'])('counts, and Enter steps through the hits (%s)', (view) => {
    fireEvent.click(screen.getByRole('button', { name: view }));
    fireEvent.change(box(), { target: { value: 'sw-' } });
    expect(screen.getByText('1 of 2')).toBeTruthy();
    enter();
    expect([...s().selection]).toEqual([sw]);
    enter();
    expect([...s().selection]).toEqual([sw2]);
    expect(screen.getByText('2 of 2')).toBeTruthy();
    enter(true);
    expect([...s().selection]).toEqual([sw]);
    fireEvent.change(box(), { target: { value: 'zzz' } });
    expect(screen.getByText('No matches')).toBeTruthy();
  });
});

describe('palette commands', () => {
  const run = (label: RegExp) => act(() => rackPaletteCommands(true).find((c) => label.test(c.label))!.run());
  it('drive the open designer', () => {
    run(/^Export handoff/);
    expect(screen.getByRole('dialog', { name: 'Export handoff' })).toBeTruthy();
    run(/^Clone/);
    expect(s().racksAll()).toHaveLength(3);
  });
  it('offer only what makes sense without a rack', () => {
    expect(rackPaletteCommands(false).map((c) => c.id)).toEqual(['add-rack', 'new-area', 'rooms', 'rename-room', 'duplicate-room', 'merge-room', 'delete-room'].map((id) => `rack-${id}`));
  });
});
