import { describe, it, expect } from 'vitest';
import { createDevice, createInterface, createLink, createVlan } from '@/model/schema';
import type { Device, Link, Vlan } from '@/model/types';
import {
  applicable,
  compileMerge,
  matchDevices,
  planMerge,
  readCommandOutput,
  type MergeChange,
  type Target,
} from './mergePlan';

const L = 'layer';
const dev = (name: string, partial: Partial<Device> = {}) => createDevice('switch', 0, 0, L, { name, ...partial });

function plan(
  text: string,
  design: { devices?: Device[]; links?: Link[]; vlans?: Vlan[] } = {},
  override: Record<string, Target> = {},
): MergeChange[] {
  const pasted = readCommandOutput(text, L);
  const devices = design.devices ?? [];
  const targets = new Map(
    [...matchDevices(pasted, devices)].map(([k, m]) => {
      const name = pasted.devices.find((d) => d.key === k)!.name;
      return [k, override[name] ?? m.target];
    }),
  );
  return planMerge({ pasted, devices, links: design.links ?? [], vlans: design.vlans ?? [], layerId: L, targets });
}
const brief = (c: MergeChange) => [c.group, c.section, c.label, c.from, c.to];

const STATUS = `sw1#show interfaces status
Port      Name               Status       Vlan       Duplex  Speed Type
Gi1/0/1   Reception          connected    10         a-full a-1000 10/100/1000BaseTX
Gi1/0/2                      connected    20         a-full a-100 10/100/1000BaseTX
`;
const CDP = `sw1#show cdp neighbors detail
Device ID: sw2.corp.local
  IP address: 10.0.0.2
Platform: cisco WS-C3850-48P,  Capabilities: Switch IGMP
Interface: GigabitEthernet1/0/24,  Port ID (outgoing port): GigabitEthernet1/0/1
`;

describe('matching', () => {
  it('two pasted devices are never folded into one: the user says which it is', () => {
    const one = (site: string, sn: string, ip: string) => `sw1.${site}.corp#show inventory
NAME: "1", DESCR: "WS-C3850-48T"
PID: WS-C3850-48T  , VID: V01, SN: ${sn}
sw1.${site}.corp#show ip interface brief
Interface              IP-Address      OK? Method Status                Protocol
GigabitEthernet1/0/1   ${ip}        YES NVRAM  up                    up
`;
    const text = one('nyc', 'AAA111', '10.1.1.1') + one('lon', 'BBB222', '10.2.1.1');
    const d = dev('sw1');
    const two = readCommandOutput(text, L);
    for (const m of matchDevices(two, [d]).values()) expect(m).toEqual({ target: 'skip', by: 'ambiguous', candidates: [d.id] });
    expect(plan(text, { devices: [d] })).toEqual([]);
    // Even if both are pointed at it by hand, only one lands.
    const forced = planMerge({ pasted: two, devices: [d], links: [], vlans: [], layerId: L, targets: new Map(two.devices.map((p) => [p.key, d.id])) });
    expect(JSON.stringify(forced)).toContain('AAA111');
    expect(JSON.stringify(forced)).not.toContain('BBB222');
  });

  it('a switch and its own mention as a neighbour are still one device', () => {
    const text = `sw1#show inventory
NAME: "1", DESCR: "WS-C3850-48T"
PID: WS-C3850-48T  , VID: V01, SN: AAA111
sw2#show cdp neighbors detail
Device ID: sw1.corp.local
  IP address: 10.0.0.1
Platform: cisco WS-C3850-48P,  Capabilities: Switch IGMP
Interface: GigabitEthernet1/0/24,  Port ID (outgoing port): GigabitEthernet1/0/1
`;
    const d = dev('sw1');
    const targets = [...matchDevices(readCommandOutput(text, L), [d]).values()].map((m) => m.target);
    expect(targets).toContain(d.id);
  });

  const pasted = readCommandOutput(STATUS, L);
  const key = pasted.devices[0]!.key;
  const match = (devices: Device[]) => matchDevices(pasted, devices).get(key)!;

  it('ignores case and domain', () => {
    const d = dev('SW1.corp.local');
    expect(match([dev('sw10'), d])).toMatchObject({ target: d.id, by: 'name' });
    expect(match([dev('sw10')]).target).toBe('new');
  });

  it('an exact name beats a short one, and a tie is left to the user', () => {
    const exact = dev('sw1');
    expect(match([dev('sw1.a.corp'), exact]).target).toBe(exact.id);
    const tie = match([dev('sw1.a.corp'), dev('sw1.b.corp')]);
    expect(tie).toMatchObject({ target: 'skip', by: 'ambiguous' });
    expect(tie.candidates).toHaveLength(2);
  });

  it('falls back to the serial number, then a neighbour’s address', () => {
    const inv = readCommandOutput('sw1#show inventory\nNAME: "1", DESCR: "x"\nPID: WS-1 , VID: V1 , SN: FOC1\nPID: , SN:\nNAME: "2", DESCR: "x"\nPID: WS-1 , VID: V1 , SN: FOC1234', L);
    const renamed = dev('Lobby switch', { serial: 'foc1234' });
    expect(matchDevices(inv, [renamed]).values().next().value).toMatchObject({ by: 'serial', target: renamed.id });
    const cdp = readCommandOutput(CDP, L);
    const byIp = dev('Dist', { managementIp: '10.0.0.2/24' });
    const m = matchDevices(cdp, [byIp]);
    expect(m.get(cdp.devices.find((d) => d.name.startsWith('sw2'))!.key)).toMatchObject({ by: 'address', target: byIp.id });
  });
});

describe('planning onto an existing device', () => {
  it('new, changed and conflicting values land in their own group', () => {
    const sw1 = dev('sw1', {
      model: 'C9300',
      managementIp: '10.0.0.9',
      interfaces: [
        createInterface('GigabitEthernet1/0/1', { vlan: 10, speed: '1 Gbps' }),
        createInterface('Gi1/0/2', { vlan: 30 }),
      ],
    });
    const text = `${STATUS}sw1#show inventory
NAME: "1", DESCR: "C9300-48P"
PID: C9300-48P , VID: V02 , SN: FCW1111AAAA
sw1#show run
interface mgmt0
 ip address 10.0.0.9 255.255.255.0
end
`;
    const c = plan(text, { devices: [sw1], vlans: [createVlan(10, 'Users')] });
    expect(c.map(brief)).toEqual([
      ['new', 'sw1', 'Vendor', undefined, 'Cisco'],
      ['changed', 'sw1', 'Model', 'C9300', 'C9300-48P'],
      ['new', 'sw1', 'Serial', undefined, 'FCW1111AAAA'],
      ['changed', 'sw1', 'Management IP', '10.0.0.9', '10.0.0.9/24'],
      ['new', 'sw1', 'GigabitEthernet1/0/1', undefined, 'RJ45 · “Reception”'],
      ['conflict', 'sw1', 'Gi1/0/2 VLAN', '30', '20'],
      ['new', 'sw1', 'Gi1/0/2', undefined, '100M · RJ45'],
      ['new', 'sw1', 'mgmt0', undefined, 'New port'],
    ]);
  });

  it('pasting the same thing again changes nothing', () => {
    const all = `${STATUS}${CDP}sw1#show vlan brief
VLAN Name                             Status    Ports
10   Front desk                       active    Gi1/0/1
`;
    const edits = compileMerge(plan(all), []);
    expect(edits.devices).toHaveLength(2);
    expect(edits.links).toHaveLength(1);
    expect(plan(all, edits)).toEqual([]);
    // …nor when the design's names carry a domain or different case.
    const renamed = edits.devices.map((d) => ({ ...d, name: `${d.name.toUpperCase()}.example.net` }));
    expect(plan(all, { ...edits, devices: renamed.map((d) => ({ ...d, name: d.name.replace('.CORP.LOCAL.example.net', '.corp.local') })) })).toEqual([]);
  });

  it('compiles ticked changes into one patch per device and never touches the original', () => {
    const p1 = createInterface('Gi1/0/1', { notes: 'Mine' });
    const sw1 = dev('sw1', { interfaces: [p1] });
    const before = JSON.stringify(sw1);
    const c = plan(STATUS, { devices: [sw1] });
    const safe = applicable(c, (x) => x.group !== 'conflict');
    const e = compileMerge(safe, [sw1]);
    expect(e.devicePatches).toHaveLength(1);
    expect(e.devicePatches[0]!.patch.interfaces).toMatchObject([
      { id: p1.id, name: 'Gi1/0/1', vlan: 10, speed: '1G', notes: 'Mine' },
      { name: 'Gi1/0/2', vlan: 20, speed: '100M' },
    ]);
    const withConflict = compileMerge(c, [sw1]);
    expect(withConflict.devicePatches[0]!.patch.interfaces![0]!.notes).toBe('Reception');
    expect(JSON.stringify(sw1)).toBe(before);
  });

  it('a name only differs when the user picked another device, and then it is a conflict', () => {
    const other = dev('Closet 4');
    const c = plan(STATUS, { devices: [other] }, { sw1: other.id });
    expect(brief(c[0]!)).toEqual(['conflict', 'Closet 4', 'Name', 'Closet 4', 'sw1']);
    const untitled = dev('Switch');
    expect(plan(STATUS, { devices: [untitled] }, { sw1: untitled.id })[0]!.group).toBe('changed');
  });

  it('a device’s own address is not stored twice', () => {
    const text = `sw1#show ip interface brief
Interface              IP-Address      OK? Method Status                Protocol
Vlan10                 10.0.10.1       YES NVRAM  up                    up
Vlan20                 unassigned      YES NVRAM  up                    up
`;
    const [d] = compileMerge(plan(text), []).devices;
    expect(d).toMatchObject({ managementIp: '10.0.10.1', interfaces: [] });
    const two = compileMerge(plan(text.replace('unassigned', '10.0.20.1 ')), []).devices[0]!;
    expect(two.managementIp).toBeUndefined();
    expect(two.interfaces).toMatchObject([{ name: 'Vl10', ip: '10.0.10.1' }, { name: 'Vl20', ip: '10.0.20.1' }]);
  });
});

describe('links', () => {
  const pair = () => {
    const a = dev('sw1', { interfaces: [createInterface('Gi1/0/24')] });
    const b = dev('sw2', { interfaces: [createInterface('Gi1/0/1')] });
    return { a, b };
  };
  const linkChanges = (c: MergeChange[]) => c.filter((x) => x.section === 'Links');

  it('fills in the ports of a link already drawn, whichever way round it was drawn', () => {
    const { a, b } = pair();
    const l = createLink(b.id, a.id, L);
    const c = linkChanges(plan(CDP, { devices: [a, b], links: [l] }));
    expect(c).toHaveLength(1);
    expect(compileMerge(c, [a, b]).linkPatches).toEqual([
      {
        id: l.id,
        patch: {
          sourceIfaceId: b.interfaces![0]!.id,
          sourceInterface: 'Gi1/0/1',
          targetIfaceId: a.interfaces![0]!.id,
          targetInterface: 'Gi1/0/24',
        },
      },
    ]);
  });

  it('recognises a link by its typed port labels', () => {
    const { a, b } = pair();
    const l = createLink(a.id, b.id, L, { sourceInterface: 'GigabitEthernet1/0/24', targetInterface: 'gi1/0/1' });
    expect(linkChanges(plan(CDP, { devices: [a, b], links: [l] }))).toEqual([]);
  });

  it('a port already cabled elsewhere in the design is a conflict', () => {
    const { a, b } = pair();
    const c = dev('sw3');
    const l = createLink(a.id, c.id, L, { sourceIfaceId: a.interfaces![0]!.id });
    const [change] = linkChanges(plan(CDP, { devices: [a, b, c], links: [l] }));
    expect(change).toMatchObject({ group: 'conflict', from: 'sw1 ↔ sw3' });
  });

  it('a link to a device being left out is left out too', () => {
    const c = plan(CDP);
    const some = applicable(c, (x) => !(x.label === 'New device' && x.section === 'sw2.corp.local'));
    expect(some.map((x) => x.label)).toEqual(['New device']);
    expect(plan(CDP, {}, { 'sw2.corp.local': 'skip' }).map((x) => x.section)).toEqual(['sw1']);
  });

  it('a trunk port makes a trunk link, and never an access VLAN', () => {
    const text = `${CDP}sw1#show run
interface GigabitEthernet1/0/24
 switchport access vlan 5
 switchport mode trunk
end`;
    const e = compileMerge(plan(text), []);
    expect(e.links[0]!.mode).toBe('trunk');
    expect(e.devices.find((d) => d.name === 'sw1')!.interfaces![0]!.vlan).toBeUndefined();
  });

  it('ARP plus a MAC table finds the port a host hangs off', () => {
    const text = `core#show ip arp
Internet  10.0.10.20              5   aabb.ccdd.0020  ARPA   Vlan10
Internet  10.0.10.21              5   aabb.ccdd.0021  ARPA   Vlan10
acc1#show mac address-table
Vlan    Mac Address       Type        Ports
  10    aabb.ccdd.0020    DYNAMIC     Gi1/0/7
  10    aabb.ccdd.0021    DYNAMIC     Gi1/0/48
  10    aabb.ccdd.0099    DYNAMIC     Gi1/0/48
`;
    const e = compileMerge(plan(text), []);
    const name = (id: string) => e.devices.find((d) => d.id === id)!.name;
    expect(e.links.map((l) => [name(l.sourceId), l.sourceInterface, name(l.targetId), l.inferred])).toEqual([
      ['acc1', 'Gi1/0/7', '10.0.10.20', true],
      ['core', 'Vl10', '10.0.10.21', true],
    ]);
  });

  it('hosts already in the design are found by address', () => {
    const host = createDevice('printer', 0, 0, L, { name: 'Lobby printer', managementIp: '10.0.10.20' });
    const c = plan('core#show ip arp\nInternet  10.0.10.20    5   aabb.ccdd.0020  ARPA   Vlan10\n', { devices: [host] });
    expect(c.map((x) => [x.group, x.label])).toEqual([
      ['new', 'New device'],
      ['new', 'core Vl10 ↔ Lobby printer'],
    ]);
  });
});

describe('VLANs', () => {
  const VLANS = `sw1#show vlan brief
VLAN Name                             Status    Ports
10   Cameras                          active
20   VLAN0020                         active
30   Guest                            active
40   VLAN0040                         active
`;
  it('names a placeholder, flags a different name, and ignores what says nothing', () => {
    const vlans = [createVlan(10, 'VLAN 10'), createVlan(20, 'Voice'), createVlan(30, 'Visitors')];
    const c = plan(VLANS, { devices: [dev('sw1')], vlans }).filter((x) => x.section === 'VLANs');
    expect(c.map(brief)).toEqual([
      ['changed', 'VLANs', 'VLAN 10 name', 'VLAN 10', 'Cameras'],
      ['conflict', 'VLANs', 'VLAN 30 name', 'Visitors', 'Guest'],
      ['new', 'VLANs', 'VLAN 40', undefined, 'VLAN 40'],
    ]);
  });
});

describe('new devices', () => {
  it('land below the design, not on top of it, with everything the paste knows', () => {
    const far = dev('other', { x: 500, y: 900 });
    const e = compileMerge(plan(STATUS + CDP, { devices: [far] }), [far]);
    expect(e.devices).toHaveLength(2);
    for (const d of e.devices) expect(d.y).toBeGreaterThan(far.y + far.height);
    const pos = new Set(e.devices.map((d) => `${d.x},${d.y}`));
    expect(pos.size).toBe(2);
    const sw1 = e.devices.find((d) => d.name === 'sw1')!;
    expect(sw1.type).toBe('switch');
    expect(sw1.interfaces!.map((i) => i.name).sort()).toEqual(['Gi1/0/1', 'Gi1/0/2', 'Gi1/0/24']);
  });

  it('a nameless snippet asks which device it is', () => {
    const p = readCommandOutput('interface Gi1/0/1\n switchport access vlan 7', L);
    expect(p.devices.map((d) => d.name)).toEqual(['This device']);
    expect(p.warnings.join()).toMatch(/doesn't say which device/);
  });

  it('nameless ports and neighbours belong to the same device', () => {
    const p = readCommandOutput(
      STATUS.replace('sw1#show interfaces status\n', '') + '\n' + CDP.replace('sw1#show cdp neighbors detail\n', ''),
      L,
    );
    expect(p.devices.map((d) => d.name).sort()).toEqual(['This device', 'sw2.corp.local']);
  });
});
