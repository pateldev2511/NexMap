/**
 * Ready-made ports and parts: by kind of device, and for models whose ports stand in a public
 * data sheet, named beside each. A model is left out, or its card slots left empty, where the
 * data sheet doesn't settle what is in them. Pure data; `layoutFor` makes a fresh copy.
 */
import type { DevicePart, DeviceType, Interface, PartKind, PortLayout, Redundancy } from '@/model/types';
import { makePorts, type GroupSpec } from '@/model/parts';

interface PartSpec {
  kind: PartKind;
  name?: string;
  side?: 'rear';
  rows?: number;
  watts?: number;
  hotSwap?: boolean;
  feed?: 'A' | 'B';
  ports?: GroupSpec[];
}
export interface DeviceLayout {
  key: string;
  label: string;
  type: DeviceType;
  span: number;
  /** The library's name for a new one. */
  name: string;
  parts: PartSpec[];
  redundancy?: Redundancy;
  /** Nominal draw and weight, as for the other gear of the library. */
  watts: number;
  weightKg: number;
  /** The model of rackCatalog.ts it is for. */
  catalog?: string;
  /** What it says of itself in the list. */
  about: string;
}

const g = (count: number, kind: string, pattern: string, speed?: string, from?: number): GroupSpec => ({ count, kind, pattern, ...(speed ? { speed } : {}), ...(from !== undefined ? { from } : {}) });
const ports = (name: string, group: GroupSpec, rows?: number, side?: 'rear'): PartSpec => ({ kind: 'ports', name, ports: [group], ...(rows ? { rows } : {}), ...(side ? { side } : {}) });
const supplies = (count: number, watts?: number, opts: { kind?: string; fixed?: boolean } = {}): PartSpec[] =>
  Array.from({ length: count }, (_, i) => ({
    kind: 'supply', name: `PSU ${i + 1}`, side: 'rear', ...(watts ? { watts } : {}), ...(opts.fixed ? {} : { hotSwap: true }), feed: i % 2 ? 'B' : 'A',
    ports: [g(1, opts.kind ?? 'C14', `PSU ${i + 1}`)],
  }));
const mgmt = (name: string, side?: 'rear'): PartSpec => ({ kind: 'management', name, ...(side ? { side } : {}), ports: [g(1, 'RJ45', name, '1G')] });
const console_ = (side?: 'rear', name = 'CONSOLE', kind = 'Console RJ45'): PartSpec => ({ kind: 'console', name, ...(side ? { side } : {}), ports: [g(1, kind, 'Console')] });
const usb = (count: number, side?: 'rear'): PartSpec => ({ kind: 'usb', name: 'USB', rows: Math.min(2, count), ...(side ? { side } : {}), ports: [g(count, 'USB', count === 1 ? 'USB' : `USB ${side ? 'rear ' : ''}{n}`)] });
const bay = (name: string): PartSpec => ({ kind: 'bay', name, side: 'rear' });
const fans = (count: number): PartSpec[] => Array.from({ length: count }, (_, i) => ({ kind: 'fans', name: `FAN ${i + 1}`, side: 'rear', hotSwap: true }));
const card = (slot: number, group: GroupSpec): PartSpec => ({ kind: 'network-card', name: `Slot ${slot}`, side: 'rear', ports: [group] });
const stack = (kind: string, side?: 'rear'): PartSpec => ({ kind: 'stacking', name: 'STACK', ...(side ? { side } : {}), ports: [g(2, kind, 'Stack {n}')] });

const server = (key: string, label: string, span: number, psus: number, extra: PartSpec[], watts: number, weightKg: number, redundancy?: Redundancy): DeviceLayout => ({
  key, label, type: 'server', span, name: 'Server', watts, weightKg, ...(redundancy ? { redundancy } : {}),
  about: 'Ports, management and supplies on the back',
  parts: [usb(1), mgmt('MGMT', 'rear'), usb(2, 'rear'), ports('LAN', g(2, 'RJ45', 'nic{n}', '1G', 0), 1, 'rear'), ...extra, ...supplies(psus, 800)],
});

export const DEVICE_LAYOUTS: readonly DeviceLayout[] = [
  // Servers
  server('server-1u-1', 'Server, 1U, 1 supply', 1, 1, [bay('Slot 1')], 250, 12),
  server('server-1u-2', 'Server, 1U, 2 supplies', 1, 2, [bay('Slot 1')], 350, 15),
  server('server-2u-2', 'Server, 2U, 2 supplies', 2, 2, [card(1, g(2, 'SFP28', 'slot1-p{n}', '25G')), bay('Slot 2'), bay('Slot 3')], 500, 22),
  server('server-2u-4', 'Server, 2U, 4 supplies', 2, 4, [card(1, g(2, 'QSFP28', 'slot1-p{n}', '100G')), bay('Slot 2')], 1800, 32, 'n+n'),
  {
    key: 'server-tower', label: 'Tower server', type: 'server', span: 5, name: 'Tower server', watts: 300, weightKg: 25, about: 'One supply, ports on the back',
    parts: [usb(2), mgmt('MGMT', 'rear'), usb(2, 'rear'), ports('LAN', g(2, 'RJ45', 'nic{n}', '1G', 0), 1, 'rear'), bay('Slot 1'), bay('Slot 2'), ...supplies(1, 500, { fixed: true })],
  },
  {
    key: 'blade-chassis', label: 'Blade chassis with network modules', type: 'server', span: 6, name: 'Blade chassis', watts: 2500, weightKg: 90, redundancy: 'n+n', about: 'Two network modules, two management ports, four supplies',
    parts: [
      { kind: 'line-card', name: 'Network 1', side: 'rear', ports: [g(4, 'SFP28', 'net1-p{n}', '25G')] },
      { kind: 'line-card', name: 'Network 2', side: 'rear', ports: [g(4, 'SFP28', 'net2-p{n}', '25G')] },
      mgmt('MGMT 1', 'rear'), mgmt('MGMT 2', 'rear'), ...fans(2), ...supplies(4, 2400, { kind: 'C20' }),
    ],
  },
  // Switches
  {
    key: 'switch-24', label: 'Access switch, 24 × RJ45 + 4 × SFP+', type: 'switch', span: 1, name: 'Switch', watts: 60, weightKg: 4, about: 'Console and management in front, one supply',
    parts: [ports('', g(24, 'RJ45', 'Gi1/0/{n}', '1G'), 2), { kind: 'uplinks', name: '', rows: 2, ports: [g(4, 'SFP+', 'Te1/1/{n}', '10G')] }, console_(), mgmt('MGMT', 'rear'), ...supplies(1, undefined, { fixed: true })],
  },
  {
    key: 'switch-48', label: 'Access switch, 48 × RJ45 + 4 × SFP+', type: 'switch', span: 1, name: 'Switch', watts: 120, weightKg: 5, about: 'Console in front, two supplies',
    parts: [ports('', g(48, 'RJ45', 'Gi1/0/{n}', '1G'), 2), { kind: 'uplinks', name: '', rows: 2, ports: [g(4, 'SFP+', 'Te1/1/{n}', '10G')] }, console_(), mgmt('MGMT', 'rear'), ...supplies(2)],
  },
  {
    key: 'switch-48-stack', label: 'Access switch, 48 × RJ45 + 4 × SFP+, with stacking ports', type: 'switch', span: 1, name: 'Switch', watts: 150, weightKg: 6, about: 'Two stacking ports and two supplies on the back',
    parts: [ports('', g(48, 'RJ45', 'Gi1/0/{n}', '1G'), 2), { kind: 'uplinks', name: '', rows: 2, ports: [g(4, 'SFP+', 'Te1/1/{n}', '10G')] }, stack('Stacking', 'rear'), console_('rear'), mgmt('MGMT', 'rear'), ...supplies(2)],
  },
  {
    key: 'leaf-48-sfp28', label: 'Leaf switch, 48 × SFP28 + 6 × QSFP28', type: 'switch', span: 1, name: 'Leaf', watts: 300, weightKg: 8, about: 'All ports for modules, two supplies',
    parts: [ports('', g(48, 'SFP28', 'Ethernet{n}', '25G'), 2), ports('', g(6, 'QSFP28', 'Ethernet{n}', '100G', 49), 2), console_('rear'), mgmt('MGMT', 'rear'), ...fans(4), ...supplies(2)],
  },
  {
    key: 'spine-32', label: 'Spine switch, 32 × QSFP28', type: 'switch', span: 1, name: 'Spine', watts: 350, weightKg: 9, about: 'All ports for modules, two supplies',
    parts: [ports('', g(32, 'QSFP28', 'Ethernet{n}', '100G'), 2), console_('rear'), mgmt('MGMT', 'rear'), ...fans(4), ...supplies(2)],
  },
  // Network
  {
    key: 'router-2wan', label: 'Router, 2 × SFP + 4 × RJ45', type: 'router', span: 1, name: 'Router', watts: 80, weightKg: 5, about: 'Console and management in front, one supply',
    parts: [ports('WAN', g(2, 'SFP', 'Gi0/0/{n}', '1G', 0)), ports('LAN', g(4, 'RJ45', 'Gi0/1/{n}', '1G', 0), 1), console_(), mgmt('MGMT'), usb(1), ...supplies(1, undefined, { fixed: true })],
  },
  {
    key: 'firewall-2psu', label: 'Firewall, 8 × RJ45 + 2 × SFP+', type: 'firewall', span: 1, name: 'Firewall', watts: 100, weightKg: 6, about: 'Console and management in front, two supplies',
    parts: [ports('', g(8, 'RJ45', 'port{n}', '1G'), 1), ports('', g(2, 'SFP+', 'x{n}', '10G'), 1), console_(), mgmt('MGMT'), usb(1), ...supplies(2, undefined, { fixed: true })],
  },
  {
    key: 'isp-box', label: 'ISP box: fibre in, RJ45 out', type: 'isp', span: 1, name: 'ISP box', watts: 15, weightKg: 1, about: 'A fixed single-mode port and a jack',
    parts: [ports('LINE', g(1, 'SC single-mode', 'Fibre')), ports('LAN', g(1, 'RJ45', 'LAN', '1G')), ...supplies(1, undefined, { kind: 'DC input', fixed: true })],
  },
  {
    key: 'cable-modem', label: 'Cable modem: coax in, RJ45 out', type: 'modem', span: 1, name: 'Cable modem', watts: 15, weightKg: 1, about: 'A coax F port and a jack',
    parts: [ports('CABLE', g(1, 'DOCSIS', 'Coax')), ports('LAN', g(1, 'RJ45', 'LAN', '1G')), ...supplies(1, undefined, { kind: 'DC input', fixed: true })],
  },
  {
    key: 'media-converter', label: 'Media converter, RJ45 to LC', type: 'generic', span: 1, name: 'Media converter', watts: 5, weightKg: 0.5, about: 'Two ports and a supply of its own',
    parts: [ports('', g(1, 'RJ45', 'RJ45', '1G')), ports('', g(1, 'LC multimode', 'LC multimode', '1G')), ...supplies(1, undefined, { fixed: true })],
  },
  // Storage and power
  {
    key: 'nas-2psu', label: 'NAS, 2U, 2 supplies', type: 'nas', span: 2, name: 'NAS', watts: 150, weightKg: 14, about: 'Four network ports and a slot for a card',
    parts: [ports('LAN', g(4, 'RJ45', 'LAN {n}', '1G'), 1, 'rear'), usb(2, 'rear'), bay('Slot 1'), ...supplies(2, 350)],
  },
  {
    key: 'san-shelf', label: 'Storage with 2 controllers, Fibre Channel', type: 'storage', span: 2, name: 'Storage', watts: 450, weightKg: 28, about: 'Two controllers with four FC ports each',
    parts: [
      { kind: 'storage-adapter', name: 'Controller A', side: 'rear', ports: [g(4, '16G Fibre Channel', 'A{n}', '16G'), g(1, 'RJ45', 'A mgmt', '1G')] },
      { kind: 'storage-adapter', name: 'Controller B', side: 'rear', ports: [g(4, '16G Fibre Channel', 'B{n}', '16G'), g(1, 'RJ45', 'B mgmt', '1G')] },
      ...supplies(2, 800),
    ],
  },
  {
    key: 'ups-2u', label: 'UPS, 2U, 8 × C13 + 2 × C19', type: 'ups', span: 2, name: 'UPS', watts: 0, weightKg: 25, about: 'Outlets, C20 inlet and network port on the back',
    parts: [ports('OUTLETS', g(8, 'C13', 'C13-{n}'), 2, 'rear'), ports('16 A', g(2, 'C19', 'C19-{n}'), 2, 'rear'), ports('INPUT', g(1, 'C20', 'Input'), 1, 'rear'), mgmt('Network', 'rear'), usb(1, 'rear')],
  },
  {
    key: 'pdu-1u', label: 'PDU, 1U, 8 × C13', type: 'ups', span: 1, name: 'PDU', watts: 0, weightKg: 3, about: 'Outlets in front, C14 inlet on the back',
    parts: [ports('', g(8, 'C13', 'C13-{n}'), 1), ports('INPUT', g(1, 'C14', 'Input'), 1, 'rear')],
  },
  {
    key: 'panel-24-rear', label: 'Patch panel, 24 × RJ45', type: 'patch-panel', span: 1, name: 'Patch Panel', watts: 0, weightKg: 1.5, about: 'One row of jacks',
    parts: [ports('', g(24, 'RJ45', '{n}'), 1)],
  },
  // Models. Each number is in the document that is named.
  {
    // Dell PowerEdge R650 Installation and Service Manual, rev. A04: two 1 GbE ports on the board (table 11),
    // one USB 2.0 and one USB 3.0 behind (table 10), iDRAC9, two hot-swap supplies. Cards are options.
    key: 'dell-r650', label: 'Dell PowerEdge R650', type: 'server', span: 1, name: 'Server', watts: 700, weightKg: 18, catalog: 'dell-r650', about: 'Dell installation manual',
    parts: [usb(1), mgmt('iDRAC', 'rear'), usb(2, 'rear'), ports('LAN', g(2, 'RJ45', 'Gig-E {n}', '1G'), 1, 'rear'), bay('OCP'), bay('Slot 1'), bay('Slot 2'), ...supplies(2)],
  },
  {
    // HPE ProLiant DL360 Gen11 QuickSpecs a50004306enw, rear view: iLO management port, two USB 3.2, serial as an
    // option, two OCP slots, up to three PCIe slots, two Flexible Slot supplies.
    key: 'hpe-dl360-g11', label: 'HPE ProLiant DL360 Gen11', type: 'server', span: 1, name: 'Server', watts: 800, weightKg: 18, catalog: 'hpe-dl360-g11', about: 'HPE QuickSpecs',
    parts: [usb(1), mgmt('iLO', 'rear'), usb(2, 'rear'), bay('OCP 1'), bay('OCP 2'), bay('Slot 1'), ...supplies(2)],
  },
  {
    // Cisco Catalyst 9300 Series data sheet nb-06-cat9300-ser-data-sheet: 48 PoE+ ports of 1G, a network module, two
    // StackWise-480 ports, RJ45 and USB console, management port, two supplies, three fans.
    key: 'cisco-c9300-48p', label: 'Cisco Catalyst 9300-48P', type: 'switch', span: 1, name: 'Switch', watts: 715, weightKg: 6.6, catalog: 'cisco-c9300-48p', about: 'Cisco data sheet; the network module is an option',
    parts: [ports('', g(48, 'RJ45', 'Gi1/0/{n}', '1G'), 2), { kind: 'bay', name: 'Network module' }, stack('StackWise-480', 'rear'), console_('rear'), mgmt('MGMT', 'rear'), ...fans(3), ...supplies(2)],
  },
  {
    // The same data sheet, 24 ports without PoE.
    key: 'cisco-c9300-24t', label: 'Cisco Catalyst 9300-24T', type: 'switch', span: 1, name: 'Switch', watts: 350, weightKg: 5, catalog: 'cisco-c9300-24t', about: 'Cisco data sheet; the network module is an option',
    parts: [ports('', g(24, 'RJ45', 'Gi1/0/{n}', '1G'), 2), { kind: 'bay', name: 'Network module' }, stack('StackWise-480', 'rear'), console_('rear'), mgmt('MGMT', 'rear'), ...fans(3), ...supplies(2)],
  },
  {
    // Cisco Nexus 9300-FX2 Series data sheet c78-742282: 36 × 40/100G QSFP28, two management ports (RJ45 and SFP),
    // console, USB, two supplies.
    key: 'cisco-n9336c', label: 'Cisco Nexus 9336C-FX2', type: 'switch', span: 1, name: 'Spine', watts: 650, weightKg: 9, catalog: 'cisco-n9336c', about: 'Cisco data sheet',
    parts: [ports('', g(36, 'QSFP28', 'Ethernet1/{n}', '100G'), 2), { kind: 'management', name: 'MGMT', side: 'rear', ports: [g(1, 'RJ45', 'mgmt0', '1G'), g(1, 'SFP', 'mgmt0 SFP', '1G')] }, console_('rear'), usb(1, 'rear'), ...supplies(2)],
  },
  {
    // Arista 7050X3 Series data sheet: 48 × SFP25 and 8 × QSFP100, 10/100/1000 management port, RS-232 console,
    // one USB port, 1+1 supplies and four fans.
    key: 'arista-7050sx3-48', label: 'Arista 7050SX3-48YC8', type: 'switch', span: 1, name: 'Leaf', watts: 250, weightKg: 7, catalog: 'arista-7050sx3-48', about: 'Arista data sheet',
    parts: [ports('', g(48, 'SFP28', 'Ethernet{n}', '25G'), 2), ports('', g(8, 'QSFP28', 'Ethernet{n}', '100G', 49), 2), mgmt('Management1', 'rear'), console_('rear'), usb(1, 'rear'), ...fans(4), ...supplies(2)],
  },
  {
    // Juniper EX4300 Line data sheet: 48 × 1G RJ45, four 40GbE QSFP+ ports on the back that can join a Virtual
    // Chassis, a slot for an uplink module in front, two supplies.
    key: 'juniper-ex4300-48t', label: 'Juniper EX4300-48T', type: 'switch', span: 1, name: 'Switch', watts: 350, weightKg: 5.5, catalog: 'juniper-ex4300-48t', about: 'Juniper data sheet; the uplink module is an option',
    parts: [ports('', g(48, 'RJ45', 'ge-0/0/{n}', '1G', 0), 2), { kind: 'bay', name: 'Uplinks' }, ports('QSFP+', g(4, 'QSFP+', 'et-0/1/{n}', '40G', 0), 1, 'rear'), mgmt('me0', 'rear'), console_('rear'), ...supplies(2, 350)],
  },
  {
    // Ubiquiti USW-Pro-48 data sheet: 48 × 1G RJ45, 4 × SFP+, one internal supply.
    key: 'ubnt-usw-pro-48', label: 'Ubiquiti USW-Pro-48', type: 'switch', span: 1, name: 'Switch', watts: 60, weightKg: 5, catalog: 'ubnt-usw-pro-48', about: 'Ubiquiti data sheet',
    parts: [ports('', g(48, 'RJ45', 'Port {n}', '1G'), 2), ports('', g(4, 'SFP+', 'SFP+ {n}', '10G'), 2), ...supplies(1, undefined, { fixed: true })],
  },
  {
    // Fortinet FortiGate 100F Series data sheet: USB, console, 2 × MGMT/DMZ, 2 × WAN, 2 × HA, 12 × RJ45, 2 × SFP+
    // FortiLink, 4 × SFP, 4 × RJ45/SFP pairs, two supplies.
    key: 'forti-100f', label: 'Fortinet FortiGate 100F', type: 'firewall', span: 1, name: 'Firewall', watts: 40, weightKg: 4, catalog: 'forti-100f', about: 'Fortinet data sheet',
    parts: [
      console_(), usb(1),
      { kind: 'management', name: 'MGMT', rows: 2, ports: [g(1, 'RJ45', 'dmz', '1G'), g(1, 'RJ45', 'mgmt', '1G')] },
      ports('WAN', g(2, 'RJ45', 'wan{n}', '1G'), 2), ports('HA', g(2, 'RJ45', 'ha{n}', '1G'), 2),
      ports('', g(12, 'RJ45', 'port{n}', '1G'), 2), ports('', g(2, 'SFP+', 'x{n}', '10G'), 2), ports('', g(4, 'SFP', 'port{n}', '1G', 13), 2), ports('', g(4, 'RJ45/SFP combo', 'port{n}', '1G', 17), 2),
      ...supplies(2, undefined, { fixed: true }),
    ],
  },
  {
    // APC Smart-UPS SRT 2200VA RM 230V (SRT2200RMXLI) data sheet: 8 × C13 and 2 × C19, C20 input, 1980 W.
    key: 'apc-srt2200', label: 'APC Smart-UPS SRT 2200 (230 V)', type: 'ups', span: 2, name: 'UPS', watts: 0, weightKg: 23, catalog: 'apc-srt2200', about: 'APC data sheet of the SRT2200RMXLI',
    parts: [ports('GROUP 1', g(4, 'C13', 'C13-{n}'), 2, 'rear'), ports('GROUP 2', g(4, 'C13', 'C13-{n}', undefined, 5), 2, 'rear'), ports('16 A', g(2, 'C19', 'C19-{n}'), 2, 'rear'), ports('INPUT', g(1, 'C20', 'Input'), 1, 'rear')],
  },
];

export const deviceLayout = (key: string): DeviceLayout | undefined => DEVICE_LAYOUTS.find((l) => l.key === key);
export const layoutForCatalog = (id: string | undefined): DeviceLayout | undefined => (id ? DEVICE_LAYOUTS.find((l) => l.catalog === id) : undefined);

/** The layouts for a device: those for its model, then for its type, those of its height first. */
export function layoutsFor(type: DeviceType, span: number, catalog?: string): DeviceLayout[] {
  const like: DeviceType[] = type === 'nas' || type === 'storage' ? ['nas', 'storage'] : [type];
  const rank = (l: DeviceLayout) => (l.catalog && l.catalog === catalog ? 0 : (l.catalog ? 2 : 1) + (l.span === span ? 0 : 0.5));
  return DEVICE_LAYOUTS.filter((l) => like.includes(l.type)).sort((a, b) => rank(a) - rank(b));
}

/** A copy with ids of its own, ready for a device or to be kept as a template. */
export function freshLayout(l: DeviceLayout): Pick<PortLayout, 'parts' | 'interfaces' | 'redundancy'> {
  const parts: DevicePart[] = [];
  const interfaces: Interface[] = [];
  l.parts.forEach(({ ports: groups, ...spec }, i) => {
    const id = `part-${i + 1}`;
    const pattern = groups?.length === 1 ? groups[0]!.pattern : undefined;
    parts.push({ id, ...spec, ...(pattern && spec.kind === 'ports' ? { pattern } : {}) });
    for (const group of groups ?? []) interfaces.push(...makePorts(group, id, spec.side ?? 'front'));
  });
  return { parts, interfaces, ...(l.redundancy ? { redundancy: l.redundancy } : {}) };
}

