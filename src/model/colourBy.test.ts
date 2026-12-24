import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  GROUP_COLOURS,
  NO_GROUP,
  assignStyles,
  computeColourView,
  membersOf,
  parseVlanList,
  scopeColourView,
  type ColourBy,
  type ColourInput,
} from './colourBy';
import { createDevice, createInterface, createLink } from './schema';
import type { Device, Link } from './types';

const dev = (id: string, over: Partial<Device> = {}): Device => ({
  ...createDevice('switch', 0, 0, 'l'),
  id,
  name: id,
  interfaces: [],
  ...over,
});
const link = (id: string, a: string, b: string, over: Partial<Link> = {}): Link => ({
  ...createLink(a, b, 'l'),
  id,
  ...over,
});
const input = (over: Partial<ColourInput>): ColourInput => ({
  devices: [],
  links: [],
  vlans: [],
  subnets: [],
  locations: [],
  racks: [],
  ...over,
});
const run = (by: ColourBy, over: Partial<ColourInput>) => computeColourView(input(over), by);
const names = (v: ReturnType<typeof run>, id: string) => v.devices.get(id)?.names ?? null;

describe('parseVlanList', () => {
  it('reads lists and ranges and ignores the rest', () => {
    expect(parseVlanList('10, 20,30-32')).toEqual([10, 20, 30, 31, 32]);
    expect(parseVlanList('VLAN20 5 – 6')).toEqual([5, 6, 20]);
    expect(parseVlanList('all, 0, 4095, 30-20, x9')).toEqual([]);
    expect(parseVlanList(undefined)).toEqual([]);
  });
  it('takes only known VLANs from a wide range, so "1-4094" is not 4094 groups', () => {
    expect(parseVlanList('1-4094')).toEqual([]);
    expect(parseVlanList('1-4094', new Set([10, 200]))).toEqual([10, 200]);
  });
});

describe('VLAN', () => {
  const base = {
    vlans: [{ id: 'v', vlanId: 20, name: 'Voice' }],
    subnets: [
      { id: 's1', cidr: '10.0.0.0/8' },
      { id: 's2', cidr: '10.0.20.0/24', vlanId: 20 },
    ],
  };
  it('uses the port it is patched into, its subnet, and says so when neither is known', () => {
    const sw = dev('sw', { interfaces: [{ ...createInterface('Gi1', { vlan: 10 }), id: 'p1' }] });
    const v = run('vlan', {
      ...base,
      devices: [sw, dev('pc'), dev('phone', { managementIp: '10.0.20.5/24' }), dev('lost')],
      links: [link('a', 'pc', 'sw', { targetIfaceId: 'p1' })],
    });
    expect(names(v, 'pc')).toBe('VLAN 10');
    expect(names(v, 'phone')).toBe('VLAN 20 Voice');
    expect(names(v, 'lost')).toBeNull();
    expect(v.ungroupedDevices).toBe(1);
    expect(v.links.get('a')!.names).toBe('VLAN 10');
  });
  it('puts both ends of a trunk in every VLAN it lists', () => {
    const v = run('vlan', { ...base, devices: [dev('a'), dev('b')], links: [link('t', 'a', 'b', { mode: 'trunk', vlan: '10,20' })] });
    expect(names(v, 'a')).toBe('VLAN 10, VLAN 20 Voice');
    expect(v.links.get('t')!.marks.map((m) => m.text)).toEqual(['10', '20']);
    expect(v.multiDevices).toBe(2);
  });
  it('does not guess what an unlisted trunk or a switch-to-switch link carries', () => {
    const ports = (n: string) => [10, 20].map((vlan) => ({ ...createInterface(`${n}${vlan}`, { vlan }), id: `${n}${vlan}` }));
    const devices = [dev('a', { interfaces: ports('a') }), dev('b', { interfaces: ports('b') }), dev('pc', { managementIp: '10.0.20.9' })];
    const v = run('vlan', {
      ...base,
      devices,
      links: [link('t', 'a', 'b', { mode: 'trunk' }), link('u', 'a', 'b'), link('h', 'pc', 'a')],
    });
    expect(v.links.has('t')).toBe(false);
    expect(v.links.has('u')).toBe(false);
    expect(v.links.get('h')!.names).toBe('VLAN 20 Voice'); // the PC is only in 20
  });
});

describe('the other views', () => {
  it('subnet: most specific wins, and a router is in each of its subnets', () => {
    const v = run('subnet', {
      subnets: [{ id: 'big', cidr: '10.0.0.0/8' }, { id: 'a', cidr: '10.0.1.0/24', name: 'LAN' }, { id: 'b', cidr: '10.0.2.0/24' }],
      devices: [
        dev('r', { interfaces: ['10.0.1.1/24', '10.0.2.1'].map((ip, i) => ({ ...createInterface(`e${i}`, { ip }), id: `e${i}` })) }),
        dev('pc', { managementIp: '10.0.1.9' }),
        dev('bad', { managementIp: 'not an address' }),
      ],
      links: [link('l', 'r', 'pc')],
    });
    expect(names(v, 'r')).toBe('10.0.1.0/24 LAN, 10.0.2.0/24');
    expect(v.links.get('l')!.names).toBe('10.0.1.0/24 LAN');
    expect(names(v, 'bad')).toBeNull();
  });
  it('site is the top of the tree, location the exact place; racks and old labels count', () => {
    const over = {
      locations: [
        { id: 'hq', name: 'HQ', kind: 'site' as const },
        { id: 'f1', name: 'Floor 1', kind: 'floor' as const, parentId: 'hq' },
      ],
      racks: [{ id: 'rk', name: 'R', ruHeight: 42, locationId: 'f1' }],
      devices: [dev('a', { locationId: 'f1' }), dev('b', { rackId: 'rk' }), dev('c', { location: 'hq' }), dev('d', { location: 'Annex' }), dev('e')],
    };
    const site = run('site', over);
    expect(['a', 'b', 'c', 'd', 'e'].map((id) => names(site, id))).toEqual(['HQ', 'HQ', 'HQ', 'Annex', null]);
    const place = run('location', over);
    expect(['a', 'b', 'c'].map((id) => names(place, id))).toEqual(['Floor 1', 'Floor 1', 'HQ']);
  });
  it('survives a location cycle', () => {
    const v = run('site', {
      locations: [
        { id: 'x', name: 'X', kind: 'site', parentId: 'y' },
        { id: 'y', name: 'Y', kind: 'site', parentId: 'x' },
      ],
      devices: [dev('a', { locationId: 'x' })],
    });
    expect(v.groups).toHaveLength(1);
  });
  it('status defaults to active, with a fixed colour each', () => {
    const v = run('status', { devices: [dev('a'), dev('b', { status: 'planned' })] });
    expect(v.groups.map((g) => [g.label, g.hue, g.devices])).toEqual([['Planned', 0, 1], ['Active', 2, 1]]);
  });
  it('vendor ignores case; a link needs both ends', () => {
    const v = run('vendor', {
      devices: [dev('a', { vendor: 'Cisco' }), dev('b', { vendor: ' cisco ' }), dev('c', { vendor: 'Dell' })],
      links: [link('ab', 'a', 'b'), link('bc', 'b', 'c')],
    });
    expect(v.groups.map((g) => [g.label, g.devices, g.links])).toEqual([['Cisco', 2, 1], ['Dell', 1, 0]]);
    expect(v.links.has('bc')).toBe(false);
  });
});

describe('colours', () => {
  const keys = Array.from({ length: 18 }, (_, i) => `vlan:${i * 10}`);
  it('gives eighteen groups eighteen different looks, using every hue before a new line style', () => {
    const styles = [...assignStyles(keys).values()];
    expect(new Set(styles.map((s) => `${s.hue}/${s.line}`)).size).toBe(18);
    expect(styles.slice(0, 6).every((s) => s.line === 0)).toBe(true);
  });
  it('still assigns when there are more groups than looks', () => {
    expect(assignStyles(Array.from({ length: 50 }, (_, i) => `k${i}`)).size).toBe(50);
  });
  it('keeps every colour when a group is added in front or one is removed', () => {
    const devices = ['B', 'C', 'D', 'E'].map((vendor) => dev(vendor, { vendor }));
    const one = run('vendor', { devices });
    const two = computeColourView(input({ devices: [dev('A', { vendor: 'A' }), ...devices.slice(1)] }), 'vendor', one);
    for (const g of two.groups.filter((x) => x.label !== 'A')) {
      expect(one.groups.find((x) => x.key === g.key)).toMatchObject({ hue: g.hue, line: g.line });
    }
  });
  it('matches the --cb tokens in global.css', () => {
    const css = readFileSync('src/styles/global.css', 'utf8');
    const found = [...css.matchAll(/--cb-\d: (#[0-9a-f]{6});/g)].map((m) => m[1]);
    expect(found).toEqual([...GROUP_COLOURS.light, ...GROUP_COLOURS.dark]);
  });
});

describe('identity and filtering', () => {
  const devices = [dev('a', { vendor: 'X' }), dev('b', { vendor: 'X' }), dev('c')];
  const links = [link('l', 'a', 'b')];
  it('returns the same view when a move changed nothing it shows', () => {
    const one = run('vendor', { devices, links });
    expect(one.devices.get('a')).toBe(one.devices.get('b'));
    const moved = devices.map((d) => ({ ...d, x: d.x + 50 }));
    expect(computeColourView(input({ devices: moved, links }), 'vendor', one)).toBe(one);
    const edited = computeColourView(input({ devices: [devices[0]!, devices[1]!, dev('c', { vendor: 'Y' })], links }), 'vendor', one);
    expect(edited).not.toBe(one);
    expect(edited.devices.get('a')).toBe(one.devices.get('a'));
  });
  it('picks out members, the ungrouped included', () => {
    const v = run('vendor', { devices, links });
    expect(membersOf(v, new Set(['vendor:x']), ['a', 'b', 'c'], ['l'])).toEqual({ devices: new Set(['a', 'b']), links: new Set(['l']) });
    expect([...membersOf(v, new Set([NO_GROUP]), ['a', 'b', 'c'], ['l']).devices]).toEqual(['c']);
  });
  it('recounts for an export of part of the design', () => {
    const v = scopeColourView(run('vendor', { devices, links }), [devices[0]!, devices[2]!], []);
    expect(v.groups).toMatchObject([{ label: 'X', devices: 1, links: 0 }]);
    expect(v.ungroupedDevices).toBe(1);
  });
});
