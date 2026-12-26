import { createDevice } from './schema';
import {
  addGroup, addPart, applyLayout, duplicatePart, editPart, feedOfSupplies, feedPatch, layoutOf, lostPorts, movePort, partPreset, PART_PRESETS, portNameAt, portsOf,
  removePart, renumber, reshape, shiftPart, suppliesNeeded, suppliesOf, supplyFeeds, withParts,
} from './parts';
import type { Device } from './types';

const device = (more: Partial<Device> = {}): Device => createDevice('server', 0, 0, 'l', { name: 'web-01', interfaces: [], ...more });
const names = (d: Pick<Device, 'interfaces'>) => d.interfaces!.map((i) => i.name);
const put = (d: Device, key: string, side: 'front' | 'rear' = 'rear'): Device => ({ ...d, ...addPart(d, partPreset(key)!, side)! });

describe('names', () => {
  it('count from a pattern, or take the number at the end', () => {
    expect([portNameAt('Gi1/0/{n}', 7, 48), portNameAt('eth', 0, 2), portNameAt('Gi1', 3, 4), portNameAt('Console', 1, 1)]).toEqual(['Gi1/0/7', 'eth0', 'Gi1/3', 'Console']);
  });
});

describe('a device becomes parts on its first edit', () => {
  const old = device({ interfaces: [{ id: 'a', name: 'nic0' }, { id: 'p', name: 'PSU-A' }, { id: 'b', name: 'nic1' }] });
  it('with the same ports, ids and order, and its inlets as supplies', () => {
    const b = withParts(old);
    expect(b.interfaces.map((i) => [i.id, i.name])).toEqual([['a', 'nic0'], ['p', 'PSU-A'], ['b', 'nic1']]);
    expect(b.parts.map((p) => [p.kind, p.side ?? 'front', portsOf(b, p.id).map((i) => i.id)])).toEqual([['supply', 'rear', ['p']], ['ports', 'front', ['a', 'b']]]);
  });
  it('and a device that is parts already stays as it is', () => {
    const d = { ...old, ...withParts(old) };
    expect(withParts(d).parts).toEqual(d.parts);
    expect(withParts(d).interfaces).toEqual(d.interfaces);
  });
});

describe('parts go in and out as one thing', () => {
  it('a card brings its ports and leaves a bay that the next one takes', () => {
    const one = put(device(), 'nic-2-sfp28');
    expect(names(one)).toEqual(['slot1-p1', 'slot1-p2']);
    expect(one.interfaces!.every((i) => i.side === 'rear' && i.kind === 'SFP28')).toBe(true);
    const out = { ...one, ...removePart(one, one.parts![0]!.id) };
    expect([out.interfaces, out.parts!.map((p) => [p.kind, p.name])]).toEqual([[], [['bay', 'Slot 1']]]);
    const again = put(out, 'nic-4-rj45');
    expect(again.parts!.map((p) => [p.kind, p.name])).toEqual([['network-card', 'Slot 1']]);
  });
  it('a supply goes into a bay for supplies, not into a card slot', () => {
    let d = put(device(), 'bay-card');
    d = put(d, 'psu-800');
    expect(d.parts!.map((p) => p.kind)).toEqual(['bay', 'supply']);
  });
  it('no more than eight supplies, and none is lost', () => {
    let d = device();
    for (let i = 0; i < 8; i++) d = put(d, 'psu-800');
    expect(addPart(d, partPreset('psu-800')!, 'rear')).toBeNull();
    expect(new Set(names(d)).size).toBe(8);
  });
  it('every part of the shelf can be added, with names of its own', () => {
    let d = device();
    for (const p of PART_PRESETS) if (p.kind !== 'supply') d = put(d, p.key);
    expect(new Set(names(d).map((n) => n.toLowerCase())).size).toBe(d.interfaces!.length);
  });
});

describe('groups', () => {
  const d = { ...device(), ...addGroup(device(), { count: 4, kind: 'RJ45', speed: '1G', pattern: 'Gi1/0/{n}' }, 'front') };
  const id = d.parts[0]!.id;
  it('grow and shrink at the end, and say what would come loose', () => {
    const more = reshape(d, id, { count: 6 });
    expect(names(more)).toEqual(['Gi1/0/1', 'Gi1/0/2', 'Gi1/0/3', 'Gi1/0/4', 'Gi1/0/5', 'Gi1/0/6']);
    expect(more.interfaces.at(-1)).toMatchObject({ kind: 'RJ45', speed: '1G' });
    expect(lostPorts(d, reshape(d, id, { count: 3 })).map((i) => i.name)).toEqual(['Gi1/0/4']);
  });
  it('are numbered again without losing a port', () => {
    const next = renumber(d, id, 'Te1/{n}', 0);
    expect(names(next)).toEqual(['Te1/0', 'Te1/1', 'Te1/2', 'Te1/3']);
    expect(next.interfaces.map((i) => i.id)).toEqual(d.interfaces.map((i) => i.id));
  });
  it('are copied with names that go on', () => {
    const next = duplicatePart(d, id)!;
    expect(names(next).slice(4)).toEqual(['Gi1/0/5', 'Gi1/0/6', 'Gi1/0/7', 'Gi1/0/8']);
  });
  it('change side with their ports, and ports move between them', () => {
    const back = { ...d, ...editPart(d, id, { side: 'rear' }) };
    expect(back.interfaces.every((i) => i.side === 'rear')).toBe(true);
    const two = { ...back, ...addGroup(back, { count: 1, pattern: 'x' }, 'front') };
    const moved = movePort(two, d.interfaces[1]!.id, { partId: two.partId, before: two.interfaces.at(-1)!.id });
    expect(portsOf(moved, two.partId).map((i) => [i.name, i.side])).toEqual([['Gi1/0/2', undefined], ['x', undefined]]);
  });
  it('swap places on their side only', () => {
    let e = put(put(device(), 'psu-800'), 'usb', 'front');
    e = put(e, 'mgmt');
    const after = shiftPart(e, e.parts![2]!.id, -1);
    expect(after.parts.map((p) => p.kind)).toEqual(['management', 'usb', 'supply']);
  });
});

describe('supplies', () => {
  const with_ = (n: number, more: Partial<Device> = {}) => {
    let d = device(more);
    for (let i = 0; i < n; i++) d = put(d, 'psu-800');
    return d;
  };
  it('take feeds by turns, or as said', () => {
    expect(supplyFeeds(with_(3)).map((f) => f.feed)).toEqual(['A', 'B', 'A']);
    expect(feedOfSupplies(with_(2))).toBe('AB');
    const one = { ...with_(2), ...feedPatch(with_(2), 'B') };
    expect(supplyFeeds(one).map((f) => f.feed)).toEqual(['B', 'B']);
    expect(feedOfSupplies(one)).toBe('B');
    expect(feedPatch(device(), 'AB')).toEqual({ powerFeed: 'AB' });
  });
  it('say how many the device needs', () => {
    expect([with_(0), with_(1), with_(2), with_(4)].map(suppliesNeeded)).toEqual([0, 1, 1, 2]);
    expect(suppliesNeeded({ ...with_(4), redundancy: 'n+1' })).toBe(3);
    expect(suppliesNeeded({ ...with_(4), redundancy: 'none' })).toBe(4);
  });
});

describe('layouts', () => {
  it('keep what is in use: by name, then by connector, else in a block of its own', () => {
    let made = put(device(), 'nic-2-sfp28');
    made = put(made, 'psu-800');
    const layout = layoutOf(made, 'mine');
    const d = device({
      interfaces: [
        { id: 'k', name: 'SLOT1-P2', vlan: 7, ip: '192.0.2.1' }, // the same name
        { id: 'f', name: 'port x', kind: 'SFP28' }, // the same connector
        { id: 'c', name: 'coax', kind: 'BNC' }, // no place for it
        { id: 'free', name: 'free' },
      ],
    });
    const next = applyLayout(d, layout, new Set(['k', 'f', 'c']));
    expect(next.interfaces.find((i) => i.id === 'k')).toMatchObject({ name: 'slot1-p2', kind: 'SFP28', vlan: 7, ip: '192.0.2.1' });
    expect(next.interfaces.find((i) => i.id === 'f')).toMatchObject({ name: 'slot1-p1' });
    expect(next.interfaces.find((i) => i.id === 'c')).toMatchObject({ name: 'coax', partId: next.parts.at(-1)!.id });
    expect(next.interfaces.some((i) => i.id === 'free')).toBe(false);
    expect(new Set(next.interfaces.map((i) => i.id)).size).toBe(next.interfaces.length);
    expect(suppliesOf(next)).toHaveLength(1);
  });
  it('leave out what belongs to one device', () => {
    const d = device({ interfaces: [{ id: 'a', name: 'eth0', ip: '192.0.2.1', vlan: 3, notes: 'x', module: '10gbase-sr' }] });
    expect(layoutOf(d, 'l').interfaces[0]).toEqual({ id: 'a', name: 'eth0', partId: expect.any(String) });
  });
});

describe('the feed of a new supply', () => {
  it('is the one that fewer of the others are on, also after one was taken out', () => {
    const psu = partPreset('psu-800')!;
    let d: Device = createDevice('server', 0, 0, 'L', {});
    const feeds = () => supplyFeeds(d).map((f) => f.feed);
    for (let i = 0; i < 2; i++) d = { ...d, ...addPart(d, psu, 'rear')! };
    expect(feeds()).toEqual(['A', 'B']);
    d = { ...d, ...removePart(d, d.parts![0]!.id, false) };
    d = { ...d, ...addPart(d, psu, 'rear')! };
    expect(feeds().sort()).toEqual(['A', 'B']);
  });
});
