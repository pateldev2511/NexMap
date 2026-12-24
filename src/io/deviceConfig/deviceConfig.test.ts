import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { createDevice, createInterface, createLink, createRackCable, createSubnet, createVlan } from '@/model/schema';
import type { Device, Interface, Link } from '@/model/types';
import {
  buildConfigContext,
  buildDeviceConfig,
  CONFIG_SYNTAXES,
  configFileName,
  defaultSyntax,
  isConfigurable,
  uniqueFileName,
  type ConfigSource,
  type ConfigSyntax,
} from './index';
import { buildDeviceModel } from './model';
import { buildConfigsZip, zippableDevices } from './zip';

const port = (id: string, name: string, over: Partial<Interface> = {}) => createInterface(name, { id, ...over });
const dev = (id: string, type: Device['type'], name: string, over: Partial<Device> = {}) =>
  createDevice(type, 0, 0, 'l', { id, name, ...over });
const link = (id: string, a: string, ai: string, b: string, bi: string, over: Partial<Link> = {}) =>
  createLink(a, b, 'l', { id, sourceIfaceId: ai || undefined, targetIfaceId: bi || undefined, ...over });

/** One small site, with the switch's and router's ports named the way each platform names them. */
function site(names: { sw: string[]; rt: string[] }): ConfigSource {
  const [p1, p2, p3, p4, p5] = names.sw as [string, string, string, string, string];
  return {
    projectName: 'HQ network',
    devices: [
      dev('sw', 'switch', 'access-sw-1', {
        managementIp: '10.0.99.2',
        interfaces: [port('s1', p1), port('s2', p2, { vlan: 10 }), port('s3', p3), port('s4', p4), port('s5', p5)],
      }),
      dev('core', 'switch', 'core-sw', { interfaces: [port('c1', 'Gi1/0/1')] }),
      dev('rt', 'router', 'edge router', {
        interfaces: [
          port('r1', names.rt[0]!, { ip: '192.0.2.2/30' }),
          port('r2', names.rt[1]!),
          port('r3', names.rt[2]!, { ip: '10.0.10.1', vlan: 10 }),
          port('r4', names.rt[3]!, { ip: '2001:db8::1/64' }),
        ],
      }),
      dev('srv', 'server', 'app01', { managementIp: '10.0.10.20', interfaces: [port('e0', 'eth0'), port('e1', 'idrac')] }),
      dev('db', 'server', 'db01', { managementIp: '10.0.10.21', interfaces: [port('d0', 'eno1'), port('d1', 'eno1.99', { vlan: 99, ip: '10.0.99.21' })] }),
      dev('pc', 'end-user', 'Front desk'),
      dev('isp', 'isp', 'ISP'),
    ],
    links: [
      link('l1', 'sw', 's1', 'core', 'c1', { mode: 'trunk', vlan: '10,20-21', nativeVlan: '99' }),
      link('l2', 'srv', 'e0', 'sw', 's2'),
      link('l3', 'sw', 's3', 'pc', '', { mode: 'access', vlan: 'Voice' }),
      link('l4', 'sw', 's4', 'pc', ''),
      link('l5', 'rt', 'r1', 'isp', ''),
      link('l6', 'rt', 'r2', 'core', '', { mode: 'trunk', vlan: '10' }),
    ],
    vlans: [createVlan(10, 'Staff'), createVlan(20, 'Voice'), createVlan(99, 'Mgmt net')],
    subnets: [
      createSubnet('10.0.10.0/24', { gateway: '10.0.10.1', vlanId: 10 }),
      createSubnet('10.0.99.0/24', { gateway: '10.0.99.1', vlanId: 99 }),
    ],
    rackCables: [],
  };
}

const NAMES: Record<Exclude<ConfigSyntax, 'netplan'>, { sw: string[]; rt: string[] }> = {
  'cisco-ios': { sw: ['Gi1/0/1', 'Gi1/0/2', 'Gi1/0/3', 'Gi1/0/4', 'Gi1/0/5'], rt: ['Gi0/0/0', 'Gi0/0/1', 'Gi0/0/1.10', 'Loopback0'] },
  'arista-eos': { sw: ['Ethernet1', 'Ethernet2', 'Et3', 'Et4', 'Et5'], rt: ['Ethernet1', 'Ethernet2', 'Ethernet2.10', 'Loopback0'] },
  junos: { sw: ['ge-0/0/0', 'ge-0/0/1', 'ge-0/0/2', 'ge-0/0/3', 'ge-0/0/4'], rt: ['ge-0/0/0', 'ge-0/0/1', 'ge-0/0/1.10', 'lo0'] },
  'aruba-cx': { sw: ['1/1/1', '1/1/2', '1/1/3', '1/1/4', '1/1/5'], rt: ['1/1/1', '1/1/2', '1/1/2.10', 'loopback 0'] },
  routeros: { sw: ['ether1', 'ether2', 'ether3', 'ether4', 'ether5'], rt: ['ether1', 'sfp-sfpplus1', 'sfp-sfpplus1.10', 'lo'] },
};

const build = (src: ConfigSource, id: string, syntax?: ConfigSyntax) =>
  buildDeviceConfig(buildConfigContext(src), src.devices.find((d) => d.id === id)!, syntax);

describe('golden configs', () => {
  for (const [syntax, names] of Object.entries(NAMES) as [Exclude<ConfigSyntax, 'netplan'>, (typeof NAMES)['junos']][]) {
    it(syntax, async () => {
      const src = site(names);
      await expect(build(src, 'sw', syntax).text).toMatchFileSnapshot(`__fixtures__/${syntax}-switch.txt`);
      await expect(build(src, 'rt', syntax).text).toMatchFileSnapshot(`__fixtures__/${syntax}-router.txt`);
    });
  }
  it('netplan', async () => {
    await expect(build(site(NAMES['cisco-ios']), 'srv').text).toMatchFileSnapshot('__fixtures__/netplan-with-bmc.txt');
    await expect(build(site(NAMES['cisco-ios']), 'db').text).toMatchFileSnapshot('__fixtures__/netplan-server.txt');
  });
});

/** Lines a device would act on. */
const live = (text: string) => text.split('\n').filter((l) => l.trim() && !/^\s*[!#]/.test(l));

describe('injection', () => {
  const payloads = [
    'x\nusername evil privilege 15 secret pwned',
    'x\r\nip http server',
    'x snmp-server community public y\u0085z\u000b\u000c\u001b[2J\u0000',
    'x"; /user add name=evil password=pwned; :put "',
    '$(reboot) `id` \\" [/system reboot] {evil} #! ?',
    '"\n  evil: true\n"',
    'x"\nset system root-authentication plain-text-password evil',
    '! TODO\nno aaa new-model',
    'é‮evil​\nshutdown',
  ];
  // Every command any generator can emit. A new one has to be added here on purpose.
  const T = '[A-Za-z0-9 ._:/()+,-]*';
  const OK: Record<ConfigSyntax, RegExp> = (() => {
    const cli = new RegExp(
      `^(?:hostname [A-Za-z0-9-]+|vlan \\d+| {3}name [A-Za-z0-9_-]+| {3}exit|interface [A-Za-z0-9/.: -]+| {3}description ${T}|` +
        ` {3}(?:no )?(?:switchport|routing|shutdown)| {3}switchport (?:mode (?:access|trunk)|access vlan \\d+|trunk (?:native vlan \\d+|allowed vlan (?:add )?[\\d,-]+))|` +
        ` {3}vlan (?:access \\d+|trunk (?:native \\d+|allowed [\\d,-]+))| {3}encapsulation dot1[Qq] (?:vlan )?\\d+|` +
        ` {3}(?:ip|ipv6) (?:address|static) [\\da-f.:/ ]+| {3}default-gateway [\\d.]+|ip default-gateway [\\d.]+|ip route [\\d./]+ [\\d.]+)$`,
    );
    return {
      'cisco-ios': cli,
      'arista-eos': cli,
      'aruba-cx': cli,
      junos: new RegExp(
        `^set (?:system host-name [A-Za-z0-9-]+|vlans [A-Za-z0-9_-]+ (?:vlan-id \\d+|l3-interface irb\\.\\d+)|routing-options static route 0\\.0\\.0\\.0/0 next-hop [\\d.]+|` +
          `interfaces [a-z0-9/:-]+(?: unit \\d+)? (?:description "${T}"|vlan-tagging|vlan-id \\d+|native-vlan-id \\d+|family (?:inet6? address [\\da-f.:/]+|ethernet-switching (?:interface-mode (?:access|trunk)|vlan members [\\d-]+))))$`,
      ),
      routeros: new RegExp(
        `^/(?:system identity set name="[A-Za-z0-9-]+"|interface ethernet set \\[ find default-name=[a-z0-9-]+ \\] comment="${T}"|` +
          `interface bridge add name=bridge1 vlan-filtering=no|interface bridge port add bridge=bridge1 interface=[a-z0-9-]+(?: pvid=\\d+)?(?: frame-types=[a-z-]+)?|` +
          `interface vlan add name=[a-z0-9.-]+ interface=[a-z0-9-]+ vlan-id=\\d+(?: comment="${T}")?|` +
          `interface bridge vlan add bridge=bridge1 vlan-ids=[\\d-]+(?: (?:un)?tagged=[a-z0-9,-]+)*(?: comment="[A-Za-z0-9_-]+")?|` +
          `ip(?:v6)? address add address=[\\da-f.:/]+ interface=[a-z0-9.-]+|ip route add dst-address=0\\.0\\.0\\.0/0 gateway=[\\d.]+)$`,
      ),
      netplan: /^(?:network:| {2}version: 2| {2}(?:ethernets|vlans):(?: \{\})?| {4}"[a-z0-9._-]+":(?: \{\})?| {6}(?:addresses|routes):| {6}id: \d+| {6}link: "[a-z0-9._-]+"| {8}- "[\da-f.:/]+"| {8}- to: "0\.0\.0\.0\/0"| {10}via: "[\d.]+")$/,
    };
  })();

  /** Put `bad` in every text field a project file has. */
  function poison(src: ConfigSource, bad: string): ConfigSource {
    return {
      projectName: bad,
      devices: src.devices.map((d) => ({
        ...d,
        name: `${d.name}${bad}`,
        vendor: bad,
        model: bad,
        role: bad,
        notes: bad,
        managementIp: d.managementIp && `${d.managementIp}${bad}`,
        interfaces: [
          ...(d.interfaces ?? []),
          ...(d.interfaces ?? []).map((i) => ({ ...i, id: `${i.id}x`, name: `${i.name}${bad}` })),
          ...(d.interfaces ?? []).map((i, n) => ({ ...i, id: `${i.id}y`, name: `Vlan${n + 2}`, ip: `10.9.${n}.1/24${bad}`, vlan: bad as unknown as number })),
          port(`${d.id}z`, bad, { vlan: 7 }),
        ],
      })),
      links: src.links.flatMap((l) => [
        { ...l, name: bad, vlan: `${l.vlan ?? ''},${bad}`, nativeVlan: `${l.nativeVlan ?? ''}${bad}`, lacp: bad },
        { ...l, id: `${l.id}t`, sourceIfaceId: undefined, targetIfaceId: undefined, sourceInterface: `a${bad}`, targetInterface: bad },
      ]),
      vlans: [...src.vlans.map((v) => ({ ...v, name: `${v.name}${bad}` })), createVlan(7, bad), createVlan(21, bad)],
      subnets: src.subnets.map((s) => ({ ...s, name: bad })).concat({ ...createSubnet(`10.0.0.0/8${bad}`, { gateway: bad }), name: bad }),
      rackCables: [],
    };
  }

  for (const { id: syntax } of CONFIG_SYNTAXES) {
    it(`${syntax}: no field can add a command`, () => {
      let checked = 0;
      for (const names of Object.values(NAMES)) {
        for (const bad of payloads) {
          const src = poison(site(names), bad);
          for (const d of src.devices) {
            const { text } = build(src, d.id, syntax);
            expect(text).toMatch(/^[\x20-\x7e\n]*$/);
            for (const line of live(text)) {
              expect(line).toMatch(OK[syntax]);
              checked++;
            }
          }
        }
      }
      expect(checked).toBeGreaterThan(100);
    });
  }

  it('the allow-list covers the clean configs too, so it is not passing by accident', () => {
    for (const [syntax, names] of Object.entries(NAMES) as [ConfigSyntax, (typeof NAMES)['junos']][]) {
      for (const id of ['sw', 'rt']) for (const l of live(build(site(names), id, syntax).text)) expect(l).toMatch(OK[syntax]);
    }
  });

  it('survives fields of the wrong type', () => {
    const src = site(NAMES['cisco-ios']);
    const odd = { ...src.devices[0]!, name: 5, vendor: {}, managementIp: [], interfaces: [null, { id: 'q', name: 9, ip: {} }] } as unknown as Device;
    for (const { id } of CONFIG_SYNTAXES) expect(() => buildDeviceConfig(buildConfigContext({ ...src, devices: [odd] }), odd, id)).not.toThrow();
  });
});

describe('what the design does not say', () => {
  const src = site(NAMES['cisco-ios']);

  it('never invents a VLAN, mask, gateway or secret', () => {
    const lone = dev('a', 'switch', 'a', { managementIp: '10.1.1.5', interfaces: [port('p', 'Gi1/0/1')] });
    const s: ConfigSource = { ...src, devices: [lone, src.devices.find((d) => d.id === 'pc')!], links: [link('x', 'a', 'p', 'pc', '')], vlans: [], subnets: [] };
    for (const { id } of CONFIG_SYNTAXES) {
      const cfg = build(s, 'a', id);
      expect(live(cfg.text).join('\n')).not.toMatch(/10\.1\.1|vlan \d|password|secret|community|permit/i);
      expect(cfg.todos.some((t) => t.text.includes('10.1.1.5'))).toBe(true);
    }
  });

  it('every TODO in the text is in the list, and the other way round', () => {
    for (const { id } of CONFIG_SYNTAXES) {
      for (const d of src.devices) {
        const cfg = build(src, d.id, id);
        const written = new Set([...cfg.text.matchAll(/TODO: (.*)$/gm)].map((m) => m[1]));
        expect(new Set(cfg.todos.map((t) => t.text.replace(/\?/g, '')))).toEqual(written);
      }
    }
  });

  it('comments out a port the platform would refuse, so its lines cannot land on another port', () => {
    const cfg = build(site(NAMES.junos), 'sw', 'cisco-ios');
    expect(cfg.text).toContain('!   interface ge-0/0/1');
    expect(live(cfg.text).join('\n')).not.toMatch(/switchport|ge-/);
  });

  it('does not take "Port 1" for a port-channel, or "eth0" for Ethernet0', () => {
    const d = dev('g', 'switch', 'g', { interfaces: ['Port 1', 'port2', 'eth0', 'Po3'].map((n, i) => port(`g${i}`, n, { vlan: 10 })) });
    const text = build({ ...src, devices: [d], links: [] }, 'g', 'cisco-ios').text;
    expect(live(text).filter((l) => l.startsWith('interface'))).toEqual(['interface Po3']);
  });

  it('warns about a trunk with no VLAN list and a VLAN clash', () => {
    const s = { ...src, links: [link('l', 'sw', 's1', 'core', 'c1', { mode: 'trunk' }), link('m', 'sw', 's2', 'pc', '', { vlan: '20' })] };
    const texts = build(s, 'sw').todos.map((t) => t.text).join('\n');
    expect(texts).toContain('the trunk lists no VLANs');
    expect(texts).toContain('the port says VLAN 10 but its link says VLAN 20');
  });
});

describe('model', () => {
  it('follows rack patching through a panel to the real far end', () => {
    const devices = [
      dev('a', 'switch', 'sw-a', { interfaces: [port('a1', 'Gi1/0/1')] }),
      dev('pp', 'patch-panel', 'pp', { interfaces: [port('f', '1', { throughTo: 'r' }), port('r', '1r', { side: 'rear', throughTo: 'f' })] }),
      dev('b', 'switch', 'sw-b', { interfaces: [port('b1', 'Gi1/0/9')] }),
    ];
    const rackCables = [
      createRackCable({ deviceId: 'a', ifaceId: 'a1' }, { deviceId: 'pp', ifaceId: 'f' }, '#000'),
      createRackCable({ deviceId: 'pp', ifaceId: 'r' }, { deviceId: 'b', ifaceId: 'b1' }, '#000'),
    ];
    const m = buildDeviceModel(buildConfigContext({ devices, links: [], vlans: [], subnets: [], rackCables }), devices[0]!);
    expect(m.ports[0]!.description).toBe('to sw-b Gi1/0/9');
  });

  it('sets a default route only from another device\'s gateway', () => {
    const src = site(NAMES['cisco-ios']);
    const ctx = buildConfigContext(src);
    expect(buildDeviceModel(ctx, src.devices[0]!).gateway).toBe('10.0.99.1');
    expect(buildDeviceModel(ctx, src.devices[2]!).gateway).toBeUndefined();
    expect(buildDeviceModel(ctx, src.devices[4]!).gateway).toBe('10.0.10.1');
  });
});

describe('defaultSyntax', () => {
  const pick = (type: Device['type'], vendor?: string, model?: string) => {
    const c = defaultSyntax({ type, vendor, model });
    return c.fit === 'match' ? c.syntax : c.fit;
  };
  it.each([
    ['switch', 'Cisco', 'Catalyst 9300-48P', 'cisco-ios'],
    ['router', 'Cisco', 'ISR 4331', 'cisco-ios'],
    ['router', 'Cisco', 'ASR 1001-X', 'cisco-ios'],
    ['switch', 'Cisco', 'Nexus 9336C-FX2', 'unsupported'],
    ['firewall', 'Cisco', 'Firepower 1140', 'unsupported'],
    ['switch', 'Arista', '7050SX3-48YC8', 'arista-eos'],
    ['router', 'Juniper', 'MX204', 'junos'],
    ['switch', undefined, 'EX4400', 'junos'],
    ['switch', 'HPE Aruba', '6300M 48G', 'aruba-cx'],
    ['switch', 'HPE / Aruba', undefined, 'guess'],
    ['switch', 'HPE Aruba', '2930F', 'unsupported'],
    ['access-point', 'MikroTik', 'hAP', 'routeros'],
    ['firewall', 'Fortinet', 'FortiGate 100F', 'unsupported'],
    ['server', 'HPE', 'ProLiant DL360 Gen11', 'netplan'],
    ['server', 'Dell', 'ESXi host', 'unsupported'],
    ['vm', undefined, undefined, 'netplan'],
    ['switch', undefined, undefined, 'guess'],
  ] as const)('%s %s %s → %s', (type, vendor, model, want) => {
    expect(pick(type, vendor, model)).toBe(want);
  });

  it('lists only gear that takes a configuration', () => {
    expect(isConfigurable({ type: 'switch' })).toBe(true);
    expect(isConfigurable({ type: 'patch-panel' })).toBe(false);
    expect(isConfigurable({ type: 'access-point', vendor: 'Ubiquiti' })).toBe(false);
    expect(isConfigurable({ type: 'access-point', vendor: 'MikroTik' })).toBe(true);
  });
});

describe('files', () => {
  it('names files safely and once each', () => {
    expect(configFileName({ name: '../../etc/passwd\n' }, 'junos')).toBe('etc-passwd.conf');
    expect(configFileName({ name: 'CON' }, 'cisco-ios')).toBe('CON-device.cfg');
    expect(configFileName({ name: '' }, 'netplan')).toBe('device.yaml');
    const used = new Set<string>();
    expect([uniqueFileName('SW.cfg', used), uniqueFileName('sw.cfg', used), uniqueFileName('sw.cfg', used)]).toEqual(['SW.cfg', 'sw-2.cfg', 'sw-3.cfg']);
  });

  it('zips one file per device, skipping vendors it has no syntax for unless picked', async () => {
    const src = site(NAMES['cisco-ios']);
    const forti = dev('fw', 'firewall', 'fw', { vendor: 'Fortinet' });
    const devices = [...src.devices, forti];
    expect(zippableDevices(devices, new Map()).map((d) => d.id)).toEqual(['sw', 'core', 'rt', 'srv', 'db']);
    const bytes = await buildConfigsZip({ ...src, devices }, new Map([['fw', 'junos']]));
    const files = unzipSync(bytes!);
    expect(Object.keys(files)).toEqual(['access-sw-1.cfg', 'core-sw.cfg', 'edge-router.cfg', 'app01.yaml', 'db01.yaml', 'fw.conf']);
    expect(strFromU8(files['access-sw-1.cfg']!)).toBe(build(src, 'sw').text);
  });

  it('stays quick on a large design and stops when cancelled', async () => {
    const devices = Array.from({ length: 2000 }, (_, i) =>
      dev(`d${i}`, 'switch', `sw-${i}`, { interfaces: Array.from({ length: 24 }, (_, p) => port(`d${i}p${p}`, `Gi1/0/${p + 1}`)) }),
    );
    const links = devices.slice(1).map((d, i) => link(`l${i}`, d.id, `${d.id}p0`, `d${i >> 1}`, `d${i >> 1}p${1 + (i & 1)}`, { mode: 'trunk', vlan: '1-4094' }));
    const src: ConfigSource = { devices, links, vlans: [createVlan(10, 'Staff')], subnets: [], rackCables: [] };
    const t = performance.now();
    expect(Object.keys(unzipSync((await buildConfigsZip(src, new Map()))!))).toHaveLength(2000);
    expect(performance.now() - t).toBeLessThan(15_000);
    expect(await buildConfigsZip(src, new Map(), { cancelled: () => true })).toBeNull();
  });
});
