import { describe, expect, it } from 'vitest';
import {
  createDevice,
  createEmptyDocument,
  createInterface,
  createLink,
  createRack,
  createRackCable,
  createShapeObject,
  createSubnet,
  createTextObject,
  createVlan,
} from './schema';
import { paragraphBlocks } from './callout';
import { diffDocuments, diffToCsv, diffToMarkdown, type DiffEntry } from './designDiff';
import type { CustomRuleSpec, Device, NexMapDocument } from './types';

const NOW = '2026-01-01T00:00:00.000Z';
const LAYER = 'L';

function doc(parts: Partial<NexMapDocument> = {}): NexMapDocument {
  return { ...createEmptyDocument(NOW), ...parts };
}

function dev(id: string, name: string, partial: Partial<Device> = {}): Device {
  return createDevice('router', 0, 0, LAYER, { id, name, ...partial });
}

const rule = (id: string, partial: Partial<CustomRuleSpec> = {}): CustomRuleSpec => ({
  id,
  kind: 'connectivity',
  fromRole: 'access',
  toRole: 'core',
  min: 1,
  ...partial,
});

function only(d: ReturnType<typeof diffDocuments>): DiffEntry {
  expect(d.entries).toHaveLength(1);
  return d.entries[0] as DiffEntry;
}

describe('diffDocuments — basics', () => {
  it('reports identical documents', () => {
    const a = doc({ devices: [dev('1', 'core')] });
    const d = diffDocuments(a, structuredClone(a));
    expect(d.identical).toBe(true);
    expect(d.entries).toEqual([]);
    expect(d.moved).toBe(0);
    expect(d.summary).toBe('No differences — the two designs match.');
  });

  it('two empty documents are identical', () => {
    expect(diffDocuments(doc(), doc()).identical).toBe(true);
  });

  it('device added and removed', () => {
    const d = diffDocuments(
      doc({ devices: [dev('1', 'old')] }),
      doc({ devices: [dev('2', 'new')] }),
    );
    // No shared id and different names -> no fallback pairing.
    expect(d.entries.map((e) => [e.change, e.name])).toEqual([
      ['removed', 'old'],
      ['added', 'new'],
    ]);
    expect(d.counts.device).toEqual({ added: 1, removed: 1, changed: 0 });
  });

  it('objectIds point at the current doc: set for added/changed, empty for removed', () => {
    const d = diffDocuments(
      doc({ devices: [dev('1', 'a'), dev('3', 'gone')] }),
      doc({ devices: [dev('1', 'a', { model: 'X' }), dev('2', 'b')] }),
    );
    const byName = Object.fromEntries(d.entries.map((e) => [e.name, e]));
    expect(byName['a']?.objectIds).toEqual(['1']);
    expect(byName['b']?.objectIds).toEqual(['2']);
    expect(byName['gone']?.objectIds).toEqual([]);
  });

  it('device field changes carry human labels', () => {
    const d = diffDocuments(
      doc({ devices: [dev('1', 'sw', { managementIp: '10.0.0.1', model: 'A1' })] }),
      doc({ devices: [dev('1', 'sw', { managementIp: '10.0.0.2', model: 'B2' })] }),
    );
    const e = only(d);
    expect(e.change).toBe('changed');
    expect(e.fields).toEqual([
      { field: 'model', label: 'Model', before: 'A1', after: 'B2' },
      {
        field: 'managementIp',
        label: 'Management IP',
        before: '10.0.0.1',
        after: '10.0.0.2',
      },
    ]);
  });

  it('ignores presentation-only changes but counts moved devices', () => {
    const b = doc({ devices: [dev('1', 'a'), dev('2', 'b'), dev('3', 'c')] });
    const a = structuredClone(b);
    const d1 = a.devices[0] as Device;
    d1.x = 500;
    d1.y = 90;
    const d2 = a.devices[1] as Device;
    d2.width = 99;
    d2.fill = '#fff';
    d2.z = 4;
    d2.iconScale = 2;
    d2.labelHeight = 60;
    d2.layerId = 'other';
    d2.extra = { foo: 1 };
    const d = diffDocuments(b, a);
    expect(d.entries).toEqual([]);
    expect(d.moved).toBe(1);
    expect(d.identical).toBe(false);
    expect(d.summary).toBe('1 device moved');
  });

  it('a device that moved AND changed is an entry, not counted as moved', () => {
    const b = doc({ devices: [dev('1', 'a')] });
    const a = doc({ devices: [dev('1', 'a', { x: 300, model: 'M' })] });
    const d = diffDocuments(b, a);
    expect(d.entries).toHaveLength(1);
    expect(d.moved).toBe(0);
  });

  it('treats undefined, empty and whitespace as equal; trims strings', () => {
    const b = doc({ devices: [dev('1', 'a', { vendor: undefined, model: '  X ' })] });
    const a = doc({ devices: [dev('1', 'a', { vendor: '', model: 'X' })] });
    expect(diffDocuments(b, a).entries).toEqual([]);
  });

  it('compares numbers numerically and applies schema defaults for status / power feed', () => {
    const b = doc({ devices: [dev('1', 'a', { watts: 100 })] });
    const a = doc({
      devices: [dev('1', 'a', { watts: 100.0, status: 'active', powerFeed: 'A' })],
    });
    expect(diffDocuments(b, a).entries).toEqual([]);
    const c = doc({ devices: [dev('1', 'a', { watts: 120, powerFeed: 'AB' })] });
    const e = only(diffDocuments(b, c));
    expect(e.fields.map((f) => f.field)).toEqual(['watts', 'powerFeed']);
  });

  it('truncates notes and clamps every value to 200 chars', () => {
    const long = 'x'.repeat(500);
    const e = only(
      diffDocuments(
        doc({ devices: [dev('1', 'a', { notes: 'short', location: 'y' })] }),
        doc({ devices: [dev('1', 'a', { notes: long, location: long })] }),
      ),
    );
    const notes = e.fields.find((f) => f.field === 'notes');
    const loc = e.fields.find((f) => f.field === 'location');
    expect(notes?.after.length).toBeLessThanOrEqual(120);
    expect(notes?.after.endsWith('…')).toBe(true);
    expect(loc?.after.length).toBe(200);
    expect(loc?.after.endsWith('…')).toBe(true);
  });
});

describe('diffDocuments — interfaces', () => {
  const port = (id: string, name: string, p: object = {}) =>
    createInterface(name, { id, ...p });

  it('port added / removed', () => {
    const b = doc({ devices: [dev('1', 'sw', { interfaces: [port('p1', 'Gi0/1')] })] });
    const a = doc({ devices: [dev('1', 'sw', { interfaces: [port('p2', 'Gi0/2')] })] });
    const e = only(diffDocuments(b, a));
    expect(e.fields).toEqual([
      { field: 'port:Gi0/1', label: 'Port Gi0/1', before: 'present', after: 'removed' },
      { field: 'port:Gi0/2', label: 'Port Gi0/2', before: '', after: 'added' },
    ]);
  });

  it('per-port ip / vlan / speed changes', () => {
    const b = doc({
      devices: [
        dev('1', 'sw', {
          interfaces: [port('p1', 'Gi0/1', { ip: '10.0.0.1', vlan: 10, speed: '1G' })],
        }),
      ],
    });
    const a = doc({
      devices: [
        dev('1', 'sw', {
          interfaces: [port('p1', 'Gi0/1', { ip: '10.0.0.9', vlan: 20, speed: '10G' })],
        }),
      ],
    });
    const e = only(diffDocuments(b, a));
    expect(e.fields.map((f) => f.label)).toEqual([
      'Port Gi0/1 · IP',
      'Port Gi0/1 · Speed',
      'Port Gi0/1 · VLAN',
    ]);
    expect(e.fields[0]).toMatchObject({ before: '10.0.0.1', after: '10.0.0.9' });
  });

  it('ports with regenerated ids still pair by name', () => {
    const b = doc({
      devices: [dev('1', 'sw', { interfaces: [port('x', 'eth0', { ip: '1.1.1.1' })] })],
    });
    const a = doc({
      devices: [dev('1', 'sw', { interfaces: [port('y', 'ETH0', { ip: '1.1.1.1' })] })],
    });
    expect(diffDocuments(b, a).entries).toEqual([]);
  });
});

describe('diffDocuments — rack placement', () => {
  const rackA = createRack('Rack A', 42, { id: 'ra' });

  it('renders "Rack A · U12–13 · rear" and "not racked"', () => {
    const b = doc({ racks: [rackA], devices: [dev('1', 'sw')] });
    const a = doc({
      racks: [rackA],
      devices: [dev('1', 'sw', { rackId: 'ra', ru: 12, ruSpan: 2, side: 'rear' })],
    });
    const e = only(diffDocuments(b, a));
    expect(e.fields).toEqual([
      {
        field: 'placement',
        label: 'Rack position',
        before: 'not racked',
        after: 'Rack A · U12–13 · rear',
      },
    ]);
  });

  it('single U and bay are rendered', () => {
    const b = doc({ racks: [rackA], devices: [dev('1', 'sw', { rackId: 'ra', ru: 5 })] });
    const a = doc({
      racks: [rackA],
      devices: [dev('1', 'sw', { rackId: 'ra', ru: 5, bay: 'left' })],
    });
    const e = only(diffDocuments(b, a));
    expect(e.fields[0]).toMatchObject({
      before: 'Rack A · U5 · front',
      after: 'Rack A · U5 · front · left bay',
    });
  });

  it('renaming a rack is a rack change, not a change to every device in it', () => {
    const d = dev('1', 'sw', { rackId: 'ra', ru: 3 });
    const d2 = diffDocuments(
      doc({ racks: [rackA], devices: [d] }),
      doc({ racks: [{ ...rackA, name: 'Rack Z' }], devices: [d] }),
    );
    expect(d2.entries.map((e) => e.kind)).toEqual(['rack']);
    expect(only(d2).fields[0]).toMatchObject({
      label: 'Name',
      before: 'Rack A',
      after: 'Rack Z',
    });
  });

  it('rack fields: height, power cap, preset', () => {
    const e = only(
      diffDocuments(
        doc({ racks: [rackA] }),
        doc({ racks: [{ ...rackA, ruHeight: 24, maxWatts: 5000, presetId: 'p' }] }),
      ),
    );
    expect(e.fields.map((f) => f.label)).toEqual([
      'Height (U)',
      'Max power (W)',
      'Preset',
    ]);
  });
});

describe('diffDocuments — links', () => {
  const base = () => [dev('1', 'A'), dev('2', 'B'), dev('3', 'C')];

  it('names a link "A ↔ B" and detects added/removed', () => {
    const d = diffDocuments(
      doc({ devices: base(), links: [createLink('1', '2', LAYER, { id: 'l1' })] }),
      doc({ devices: base(), links: [createLink('2', '3', LAYER, { id: 'l2' })] }),
    );
    expect(d.entries.map((e) => [e.change, e.name])).toEqual([
      ['removed', 'A ↔ B'],
      ['added', 'B ↔ C'],
    ]);
  });

  it('a swapped source/target is the same link, not a change', () => {
    const b = doc({
      devices: base(),
      links: [
        createLink('1', '2', LAYER, {
          id: 'l',
          sourceInterface: 'Gi1',
          targetInterface: 'Gi2',
        }),
      ],
    });
    const a = doc({
      devices: base(),
      links: [
        createLink('2', '1', LAYER, {
          id: 'l',
          sourceInterface: 'Gi2',
          targetInterface: 'Gi1',
        }),
      ],
    });
    expect(diffDocuments(b, a).entries).toEqual([]);
  });

  it('link field changes and re-pointing', () => {
    const b = doc({
      devices: base(),
      links: [
        createLink('1', '2', LAYER, {
          id: 'l',
          bandwidth: '1G',
          vlan: '10',
          lacp: 'active',
        }),
      ],
    });
    const a = doc({
      devices: base(),
      links: [
        createLink('1', '3', LAYER, {
          id: 'l',
          bandwidth: '10G',
          vlan: '10',
          circuitId: 'C-9',
        }),
      ],
    });
    const e = only(diffDocuments(b, a));
    expect(e.name).toBe('A ↔ C');
    expect(e.fields.map((f) => f.label)).toEqual([
      'Endpoints',
      'Bandwidth',
      'LACP',
      'Circuit ID',
    ]);
    expect(e.fields[0]).toMatchObject({ before: 'A ↔ B', after: 'A ↔ C' });
  });

  it('port labels fall back to the interface name', () => {
    const iface = createInterface('Te1', { id: 'i1' });
    const b = doc({
      devices: [dev('1', 'A', { interfaces: [iface] }), dev('2', 'B')],
      links: [createLink('1', '2', LAYER, { id: 'l', sourceIfaceId: 'i1' })],
    });
    const a = doc({
      devices: [dev('1', 'A', { interfaces: [iface] }), dev('2', 'B')],
      links: [createLink('1', '2', LAYER, { id: 'l', sourceInterface: 'Te1' })],
    });
    expect(diffDocuments(b, a).entries).toEqual([]);
  });

  it('link waypoints, colour and routing are presentation', () => {
    const b = doc({ devices: base(), links: [createLink('1', '2', LAYER, { id: 'l' })] });
    const a = doc({
      devices: base(),
      links: [
        createLink('1', '2', LAYER, {
          id: 'l',
          color: '#f00',
          waypoints: [{ x: 1, y: 2 }],
          routing: 'orthogonal',
        }),
      ],
    });
    expect(diffDocuments(b, a).entries).toEqual([]);
  });
});

describe('diffDocuments — subnets, VLANs, cables, notes', () => {
  it('subnet added / changed', () => {
    const s = createSubnet('10.0.0.0/24', {
      id: 's1',
      name: 'Users',
      gateway: '10.0.0.1',
    });
    const d = diffDocuments(
      doc({ subnets: [s] }),
      doc({
        subnets: [
          { ...s, gateway: '10.0.0.254', vlanId: 10 },
          createSubnet('10.1.0.0/24', { id: 's2' }),
        ],
      }),
    );
    expect(d.entries.map((e) => [e.change, e.name])).toEqual([
      ['added', '10.1.0.0/24'],
      ['changed', 'Users (10.0.0.0/24)'],
    ]);
    expect(d.entries[1]?.fields.map((f) => f.label)).toEqual(['Gateway', 'VLAN']);
    expect(d.entries[1]?.objectIds).toEqual([]);
  });

  it('vlan removed / changed', () => {
    const v = createVlan(10, 'Users', { id: 'v1' });
    const d = diffDocuments(
      doc({ vlans: [v, createVlan(20, 'Voice', { id: 'v2' })] }),
      doc({ vlans: [{ ...v, name: 'Staff' }] }),
    );
    expect(d.entries.map((e) => [e.change, e.name])).toEqual([
      ['removed', 'VLAN 20 Voice'],
      ['changed', 'VLAN 10 Staff'],
    ]);
  });

  it('rack cable changes: label, length, endpoints order-insensitive', () => {
    const devices = [
      dev('1', 'A', { interfaces: [createInterface('p1', { id: 'i1' })] }),
      dev('2', 'B', { interfaces: [createInterface('p2', { id: 'i2' })] }),
    ];
    const c = createRackCable(
      { deviceId: '1', ifaceId: 'i1' },
      { deviceId: '2', ifaceId: 'i2' },
      '#00f',
      { id: 'c1' },
    );
    const swapped = { ...c, aEnd: c.bEnd, bEnd: c.aEnd };
    expect(
      diffDocuments(
        doc({ devices, rackCables: [c] }),
        doc({ devices, rackCables: [swapped] }),
      ).entries,
    ).toEqual([]);
    const e = only(
      diffDocuments(
        doc({ devices, rackCables: [c] }),
        doc({ devices, rackCables: [{ ...c, label: 'uplink', lengthFt: 6 }] }),
      ),
    );
    expect(e.kind).toBe('cable');
    expect(e.name).toBe('A:p1 ↔ B:p2');
    expect(e.fields.map((f) => f.label)).toEqual(['Label', 'Length (ft)']);
  });

  it('notes compare plain text only; shapes are ignored', () => {
    const t = createTextObject(0, 0, LAYER, {
      id: 't1',
      blocks: paragraphBlocks('Hello'),
    });
    const moved = { ...t, x: 400, fontSize: 30, color: '#f00' };
    expect(
      diffDocuments(doc({ objects: [t] }), doc({ objects: [moved] })).entries,
    ).toEqual([]);
    const edited = { ...t, blocks: paragraphBlocks('Hello world') };
    const e = only(diffDocuments(doc({ objects: [t] }), doc({ objects: [edited] })));
    expect(e).toMatchObject({ kind: 'note', change: 'changed', objectIds: ['t1'] });
    expect(e.fields[0]).toMatchObject({ before: 'Hello', after: 'Hello world' });
    const shape = createShapeObject(0, 0, 10, 10, LAYER, { id: 's' });
    expect(diffDocuments(doc(), doc({ objects: [shape] })).entries).toEqual([]);
    const added = only(diffDocuments(doc(), doc({ objects: [t] })));
    expect(added).toMatchObject({ kind: 'note', change: 'added', name: 'Hello' });
  });
});

describe('diffDocuments — fallback matching without shared ids', () => {
  it('pairs devices by case-insensitive trimmed name', () => {
    const b = doc({ devices: [dev('b1', 'Core-1', { model: 'old' })] });
    const a = doc({ devices: [dev('a1', ' core-1 ', { model: 'new' })] });
    const e = only(diffDocuments(b, a));
    expect(e).toMatchObject({ change: 'changed', id: 'a1', name: 'core-1' });
  });

  it('does NOT pair ambiguous duplicate names', () => {
    const b = doc({ devices: [dev('b1', 'sw'), dev('b2', 'sw')] });
    const a = doc({ devices: [dev('a1', 'sw')] });
    const d = diffDocuments(b, a);
    expect(d.counts.device).toEqual({ added: 1, removed: 2, changed: 0 });
  });

  it('does not use the fallback when some ids already match', () => {
    const b = doc({ devices: [dev('1', 'x'), dev('b2', 'same')] });
    const a = doc({ devices: [dev('1', 'x'), dev('a2', 'same')] });
    expect(diffDocuments(b, a).counts.device).toEqual({
      added: 1,
      removed: 1,
      changed: 0,
    });
  });

  it('pairs links by matched endpoints + ports, in either direction', () => {
    const b = doc({
      devices: [dev('b1', 'A'), dev('b2', 'B')],
      links: [
        createLink('b1', 'b2', LAYER, {
          id: 'bl',
          sourceInterface: 'g1',
          targetInterface: 'g2',
          bandwidth: '1G',
        }),
      ],
    });
    const a = doc({
      devices: [dev('a1', 'A'), dev('a2', 'B')],
      links: [
        createLink('a2', 'a1', LAYER, {
          id: 'al',
          sourceInterface: 'g2',
          targetInterface: 'g1',
          bandwidth: '10G',
        }),
      ],
    });
    const e = only(diffDocuments(b, a));
    expect(e).toMatchObject({ kind: 'link', change: 'changed' });
    expect(e.fields.map((f) => f.field)).toEqual(['bandwidth']);
  });

  it('links on different ports are not paired', () => {
    const b = doc({
      devices: [dev('b1', 'A'), dev('b2', 'B')],
      links: [createLink('b1', 'b2', LAYER, { id: 'bl', sourceInterface: 'g1' })],
    });
    const a = doc({
      devices: [dev('a1', 'A'), dev('a2', 'B')],
      links: [createLink('a1', 'a2', LAYER, { id: 'al', sourceInterface: 'g9' })],
    });
    expect(diffDocuments(b, a).counts.link).toEqual({ added: 1, removed: 1, changed: 0 });
  });

  it('pairs subnets by cidr and vlans by vlanId', () => {
    const b = doc({
      subnets: [createSubnet('10.0.0.0/24', { id: 'x', name: 'old' })],
      vlans: [createVlan(10, 'Old', { id: 'vx' })],
    });
    const a = doc({
      subnets: [createSubnet('10.0.0.0/24', { id: 'y', name: 'new' })],
      vlans: [createVlan(10, 'New', { id: 'vy' })],
    });
    const d = diffDocuments(b, a);
    expect(d.counts.subnet).toEqual({ added: 0, removed: 0, changed: 1 });
    expect(d.counts.vlan).toEqual({ added: 0, removed: 0, changed: 1 });
  });

  it('racks pair by name and devices keep their placement across the rebuild', () => {
    const b = doc({
      racks: [createRack('R1', 42, { id: 'rb' })],
      devices: [dev('b1', 'sw', { rackId: 'rb', ru: 4 })],
    });
    const a = doc({
      racks: [createRack('R1', 42, { id: 'ra' })],
      devices: [dev('a1', 'sw', { rackId: 'ra', ru: 4 })],
    });
    expect(diffDocuments(b, a).entries).toEqual([]);
  });
});

describe('diffDocuments — rules', () => {
  it('built-in invariants declared / dropped, with labels', () => {
    const d = diffDocuments(
      doc({ invariants: ['no-single-point-of-failure'] }),
      doc({ invariants: ['every-device-named'] }),
    );
    expect(d.entries.map((e) => [e.kind, e.change])).toEqual([
      ['rule', 'removed'],
      ['rule', 'added'],
    ]);
    expect(d.entries[0]?.name).toBe('No single point of failure');
    expect(d.entries[0]?.objectIds).toEqual([]);
  });

  it('enforcement toggled on a declared rule is a change', () => {
    const e = only(
      diffDocuments(
        doc({ invariants: ['no-single-point-of-failure'] }),
        doc({
          invariants: ['no-single-point-of-failure'],
          enforcedRules: ['no-single-point-of-failure'],
        }),
      ),
    );
    expect(e).toMatchObject({ change: 'changed' });
    expect(e.fields[0]).toMatchObject({ label: 'Enforced', before: 'no', after: 'yes' });
  });

  it('custom rules match by id and report field changes with the rule label', () => {
    const e = only(
      diffDocuments(
        doc({ customRules: [rule('r1')] }),
        doc({ customRules: [rule('r1', { min: 2 })] }),
      ),
    );
    expect(e.name).toBe('Every “access” connects to ≥2 “core”');
    expect(e.fields).toEqual([
      { field: 'min', label: 'Minimum', before: '1', after: '2' },
    ]);
  });

  it('custom rules fall back to kind + roles + subnet + pattern when ids differ', () => {
    expect(
      diffDocuments(doc({ customRules: [rule('a')] }), doc({ customRules: [rule('b')] }))
        .entries,
    ).toEqual([]);
    const d = diffDocuments(
      doc({ customRules: [rule('a')] }),
      doc({ customRules: [rule('b', { toRole: 'edge' })] }),
    );
    expect(d.counts.rule).toEqual({ added: 1, removed: 1, changed: 0 });
  });
});

describe('diffDocuments — ordering and summary', () => {
  it('orders by kind, then removed → added → changed, then natural name', () => {
    const b = doc({
      devices: [dev('1', 'sw10'), dev('2', 'sw2'), dev('3', 'gone'), dev('4', 'mod')],
      subnets: [createSubnet('10.0.0.0/24', { id: 's' })],
    });
    const a = doc({
      devices: [
        dev('1', 'sw10'),
        dev('2', 'sw2'),
        dev('5', 'new10'),
        dev('6', 'new2'),
        dev('4', 'mod', { model: 'x' }),
      ],
      subnets: [createSubnet('10.0.0.0/24', { id: 's', name: 'n' })],
    });
    const d = diffDocuments(b, a);
    expect(d.entries.map((e) => `${e.kind}:${e.change}:${e.name}`)).toEqual([
      'device:removed:gone',
      'device:added:new2',
      'device:added:new10',
      'device:changed:mod',
      'subnet:changed:n (10.0.0.0/24)',
    ]);
  });

  it('is deterministic regardless of input array order', () => {
    const devs = [dev('1', 'a'), dev('2', 'b'), dev('3', 'c')];
    const d1 = diffDocuments(doc(), doc({ devices: devs }));
    const d2 = diffDocuments(doc(), doc({ devices: [...devs].reverse() }));
    expect(d2.entries).toEqual(d1.entries);
  });

  it('writes the one-line summary with correct pluralisation', () => {
    const b = doc({
      devices: [
        dev('1', 'a'),
        dev('2', 'b'),
        dev('9', 'm', { x: 0 }),
        dev('c1', 'c1'),
        dev('c2', 'c2'),
      ],
      subnets: [createSubnet('10.0.0.0/24', { id: 's' })],
    });
    const a = doc({
      devices: [
        dev('1', 'a', { model: 'x' }),
        dev('9', 'm', { x: 90 }),
        dev('c1', 'c1', { model: 'x' }),
        dev('c2', 'c2', { model: 'x' }),
        dev('n1', 'n1'),
        dev('n2', 'n2'),
        dev('n3', 'n3'),
      ],
      subnets: [createSubnet('10.0.0.0/24', { id: 's', name: 'z' })],
      links: [createLink('n1', 'n2', LAYER), createLink('n2', 'n3', LAYER)],
    });
    expect(diffDocuments(b, a).summary).toBe(
      '3 devices added, 1 removed, 3 changed · 2 links added · 1 subnet changed · 1 device moved',
    );
  });

  it('uses singular nouns and the VLAN noun', () => {
    const d = diffDocuments(
      doc(),
      doc({ vlans: [createVlan(5, 'x')], devices: [dev('1', 'a')] }),
    );
    expect(d.summary).toBe('1 device added · 1 VLAN added');
    expect(
      diffDocuments(doc(), doc({ vlans: [createVlan(5, 'x'), createVlan(6, 'y')] }))
        .summary,
    ).toBe('2 VLANs added');
  });
});

describe('renderers', () => {
  const b = doc({ devices: [dev('1', 'core', { model: 'A' }), dev('2', 'gone')] });
  const a = doc({ devices: [dev('1', 'core', { model: 'B' }), dev('3', '=cmd')] });

  it('markdown has a heading, summary, per-kind sections and field lines', () => {
    const md = diffToMarkdown(diffDocuments(b, a), {
      before: 'v1.nexmap',
      after: 'v2.nexmap',
    });
    expect(md).toContain('# Design changes');
    expect(md).toContain('Comparing **v1.nexmap** → **v2.nexmap**');
    expect(md).toContain('## Devices');
    expect(md).toContain('### Added');
    expect(md).toContain('### Removed');
    expect(md).toContain('### Changed');
    expect(md).toContain('- **core**');
    expect(md).toContain('  - Model: `A` → `B`');
    expect(md.endsWith('\n')).toBe(true);
  });

  it('markdown escapes syntax in names and reports identical designs', () => {
    const md = diffToMarkdown(
      diffDocuments(doc(), doc({ devices: [dev('1', '*bold* <b>')] })),
    );
    expect(md).toContain('- **\\*bold\\* \\<b\\>**');
    expect(diffToMarkdown(diffDocuments(doc(), doc()))).toContain('No differences');
  });

  it('CSV has the header, one row per field, and guards formula injection', () => {
    const csv = diffToCsv(diffDocuments(b, a));
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe('kind,change,name,field,before,after');
    expect(lines).toContain('device,changed,core,Model,A,B');
    expect(lines).toContain('device,removed,gone,,,');
    expect(lines).toContain("device,added,'=cmd,,,");
    expect(lines.some((l) => l.includes(',=cmd'))).toBe(false);
  });

  it('CSV quotes commas and quotes in values', () => {
    const csv = diffToCsv(
      diffDocuments(
        doc({ devices: [dev('1', 'a', { notes: 'x' })] }),
        doc({ devices: [dev('1', 'a', { notes: 'say "hi", ok' })] }),
      ),
    );
    expect(csv).toContain('device,changed,a,Notes,x,"say ""hi"", ok"');
  });
});

describe('performance', () => {
  it('diffs 5,000 devices / 10,000 links per side well under a second', () => {
    const N = 5000;
    const devices: Device[] = [];
    for (let i = 0; i < N; i++) {
      devices.push(
        dev(`d${i}`, `dev-${i}`, {
          interfaces: [createInterface('eth0', { id: `i${i}` })],
        }),
      );
    }
    const links = Array.from({ length: 2 * N }, (_, i) =>
      createLink(`d${i % N}`, `d${(i * 7 + 1) % N}`, LAYER, {
        id: `l${i}`,
        bandwidth: '1G',
      }),
    );
    const before = doc({ devices, links });
    const after = doc({
      devices: devices.map((d, i) =>
        i % 10 === 0 ? { ...d, model: 'm' } : { ...d, x: 5 },
      ),
      links: links.map((l, i) => (i % 10 === 0 ? { ...l, bandwidth: '10G' } : l)),
    });
    const t = performance.now();
    const d = diffDocuments(before, after);
    const ms = performance.now() - t;
    expect(d.counts.device.changed).toBe(500);
    expect(d.counts.link.changed).toBe(1000);
    expect(d.moved).toBe(4500);
    expect(ms).toBeLessThan(1000); // target is <100 ms; the bound is generous for slow CI
  });
});
