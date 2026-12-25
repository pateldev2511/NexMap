import { describe, expect, it } from 'vitest';
import type { Device, Location, Rack, RackCable } from '@/model/types';
import { cableColorName } from '@/rack/cableColors';
import { buildLabels, DEFAULT_FIELDS, labelIndex, type LabelItem, type LabelScope } from './labelContent';

const dev = (id: string, p: Partial<Device>): Device =>
  ({ id, kind: 'device', type: 'switch', name: id, x: 0, y: 0, width: 1, height: 1, layerId: 'L', ...p }) as Device;
const racks: Rack[] = [
  { id: 'rb', name: 'Rack B', ruHeight: 42, order: 1 },
  { id: 'ra', name: 'Rack A', ruHeight: 42, order: 0, locationId: 'room' },
];
const locations: Location[] = [
  { id: 'site', kind: 'site', name: 'HQ' },
  { id: 'room', kind: 'room', name: '28', parentId: 'site' },
];
const devices = [
  dev('b1', { name: 'B-SW', rackId: 'rb', ru: 5, interfaces: [{ id: 'p1', name: 'Gi0/1' }] }),
  dev('a1', { name: 'SW01', rackId: 'ra', ru: 10, ruSpan: 2, vendor: 'Cisco', model: 'C9300', assetTag: 'NX-7', interfaces: [{ id: 'p1', name: 'Gi1/0/1' }, { id: 'p2', name: 'Gi1/0/2' }] }),
  dev('pp', {
    name: 'PP01', type: 'patch-panel', rackId: 'ra', ru: 20,
    interfaces: [
      { id: 'f1', name: '01', throughTo: 'r1' }, { id: 'r1', name: '01', side: 'rear', throughTo: 'f1' },
      { id: 'f2', name: '02' },
    ],
  }),
  dev('ap', { name: 'AP-1', type: 'access-point', interfaces: [{ id: 'e', name: 'eth0' }] }),
];
const cables: RackCable[] = [
  { id: 'c1', aEnd: { deviceId: 'b1', ifaceId: 'p1' }, bEnd: { deviceId: 'a1', ifaceId: 'p2' }, color: '#2563eb', label: 'X-1', lengthFt: 10 },
  { id: 'c2', aEnd: { deviceId: 'pp', ifaceId: 'f1' }, bEnd: { deviceId: 'a1', ifaceId: 'p1' }, color: '#ffffff' },
  { id: 'c3', aEnd: { deviceId: 'ap', ifaceId: 'e' }, bEnd: { deviceId: 'pp', ifaceId: 'r1' }, color: '#16a34a' },
];
const ix = labelIndex({ racks, devices, cables, locations });
const text = (i: LabelItem) => i.lines.map((l) => `${l.lead ?? ''}${l.text}${l.tail ?? ''}`);
const all: LabelScope = { kind: 'all' };
const rackA: LabelScope = { kind: 'rack', rackId: 'ra' };

describe('cable labels', () => {
  it('one per end: this end, far end, colour, length and where both are racked', () => {
    const items = buildLabels(ix, 'cables', all, DEFAULT_FIELDS);
    expect(items).toHaveLength(6);
    const x = items.filter((i) => i.id.startsWith('c1'));
    expect(text(x[0]!)).toEqual(['X-1', 'B-SW  Gi0/1', 'To SW01  Gi1/0/2', 'Blue  10 ft', 'Rack B  U5', 'To Rack A, 28  U10-U11']);
    expect(text(x[1]!)).toEqual(['X-1', 'SW01  Gi1/0/2', 'To B-SW  Gi0/1', 'Blue  10 ft', 'Rack A  U10-U11', 'To Rack B  U5']);
  });

  it('a rack scope starts from that rack, and can leave the far rack out', () => {
    const items = buildLabels(ix, 'cables', rackA, DEFAULT_FIELDS, 'scope');
    const x = items.filter((i) => i.id.startsWith('c1'));
    expect(x).toHaveLength(1);
    expect(text(x[0]!)[1]).toBe('SW01  Gi1/0/2');
    expect(buildLabels(ix, 'cables', { kind: 'rack', rackId: 'rb' }, DEFAULT_FIELDS)).toHaveLength(2);
  });

  it('a cable with no label leads with its own end instead of an invented name', () => {
    const c2 = buildLabels(ix, 'cables', all, DEFAULT_FIELDS).find((i) => i.id === 'c2:a')!;
    expect(c2.lines[0]).toMatchObject({ text: 'PP01', tail: '  01', head: true });
  });

  it('selected devices bring the cables that touch them', () => {
    const items = buildLabels(ix, 'cables', { kind: 'devices', ids: new Set(['ap']) }, DEFAULT_FIELDS);
    expect(items.map((i) => i.id)).toEqual(['c3:a', 'c3:b']);
  });

  it('skips a cable whose device is gone', () => {
    const broken = labelIndex({ racks, devices, locations, cables: [{ ...cables[0]!, bEnd: { deviceId: 'nope', ifaceId: 'x' } }] });
    expect(buildLabels(broken, 'cables', all, DEFAULT_FIELDS)).toEqual([]);
  });
});

describe('device and port labels', () => {
  it('devices list racks in row order, top unit first, and only racked gear', () => {
    const items = buildLabels(ix, 'devices', all, DEFAULT_FIELDS);
    expect(items.map((i) => i.id)).toEqual(['pp', 'a1', 'b1']);
    expect(text(items[1]!)).toEqual(['SW01', 'Rack A  U10-U11', 'Cisco C9300', 'Asset NX-7']);
  });

  it('panel ports name where the fixed run behind them goes, and skip the rear side', () => {
    const items = buildLabels(ix, 'ports', all, DEFAULT_FIELDS);
    expect(items.map(text)).toEqual([
      ['01', 'To AP-1  eth0', 'PP01', 'Rack A  U20'],
      ['02', 'PP01', 'Rack A  U20'],
    ]);
    expect(buildLabels(ix, 'ports', all, { ...DEFAULT_FIELDS, unused: false })).toHaveLength(1);
  });

  it('the QR text is the qualified path', () => {
    const items = buildLabels(ix, 'cables', all, { ...DEFAULT_FIELDS, qr: true });
    expect(items.find((i) => i.id === 'c2:b')!.qr).toBe('HQ/28/Rack A/SW01/Gi1/0/1');
  });
});

describe('untrusted text', () => {
  it('drops control, bidi and broken characters and clamps length', () => {
    const nasty = labelIndex({
      racks, locations, cables: [],
      devices: [dev('n', { name: `a\n\tb${String.fromCodePoint(0x202e, 0, 0xd800)}c${'x'.repeat(9999)}`, rackId: 'ra', ru: 1 })],
    });
    const name = buildLabels(nasty, 'devices', all, DEFAULT_FIELDS)[0]!.lines[0]!.text;
    expect(name.startsWith('a b')).toBe(true);
    expect(name.length).toBeLessThanOrEqual(200);
    expect(name).not.toMatch(/\p{C}/u);
    expect(() => encodeURIComponent(name)).not.toThrow();
  });

  it('names any cable colour in words', () => {
    expect(cableColorName('#2563EB')).toBe('blue');
    expect(['#ffffff', '#ffff00', '#ff8800', '#00ff00', '#ff00aa', '#8b4513'].map(cableColorName)).toEqual(['white', 'yellow', 'orange', 'green', 'pink', 'brown']);
    expect(cableColorName('var(--x)')).toBe('var(--x)');
  });
});
