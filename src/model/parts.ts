/**
 * The parts of a device: power supplies, cards, blocks of ports. Each has a place on the front
 * or the back, brings its own ports, and goes in and out as one thing.
 *
 * Pure: every function takes a device and gives back its new `parts` and `interfaces`. A device
 * without parts gets them on its first edit (`withParts`): its ports become one block, in the
 * same order and with the same ids, so nothing that is cabled comes loose.
 */
import { nanoid } from 'nanoid';
import { carriesPower, connector } from './portFit';
import type { Device, DevicePart, Interface, PartKind, PortLayout, Redundancy } from './types';

export const PART_LABEL: Record<PartKind, string> = {
  ports: 'Ports',
  supply: 'Power supply',
  'network-card': 'Network card',
  'storage-adapter': 'Storage adapter',
  management: 'Management port',
  console: 'Console port',
  usb: 'USB ports',
  stacking: 'Stacking ports',
  uplinks: 'Uplink module',
  'line-card': 'Line card',
  fans: 'Fan tray',
  bay: 'Empty bay',
};
export const REDUNDANCY_LABEL: Record<Redundancy, string> = {
  none: 'None: it needs all of them',
  'n+1': 'N+1: it can lose one',
  'n+n': 'N+N: it can lose half',
};

/** Most of what one group or device takes, so that a slip of the keyboard doesn't fill a tab. */
export const MAX_GROUP = 128;
export const MAX_DEVICE_PORTS = 1024;
export const MAX_SUPPLIES = 8;

export type Build = Pick<Device, 'parts' | 'interfaces'>;

/** The connectors offered for a group; whatever else somebody types is kept as it is. */
export const CONNECTOR_KINDS = [
  'RJ45', 'SFP', 'SFP+', 'SFP28', 'SFP56', 'QSFP+', 'QSFP28', 'QSFP56', 'QSFP-DD', 'OSFP', 'RJ45/SFP combo',
  'LC multimode', 'LC single-mode', 'SC single-mode', 'ST multimode', 'MPO multimode',
  '16G Fibre Channel', '32G Fibre Channel',
  'Console RJ45', 'Console USB', 'Console DB9', 'USB',
  'Stacking', 'StackWise-480', 'StackWise-320', 'StackWise-160', 'StackPower', 'FlexStack',
  'Coax F', 'Coax BNC', 'DOCSIS', 'RJ11',
  'C14', 'C20', 'C16', 'C8', 'C6', 'C13', 'C19', 'DC input', 'Schuko', 'NEMA 5-15',
] as const;

/** "Gi1/0/{n}" with 7 → "Gi1/0/7". Without {n} the number goes at the end; a name for one port stays as it is. */
export function portNameAt(pattern: string, n: number, count: number): string {
  const p = pattern.trim();
  if (/\{n\}/i.test(p)) return p.replace(/\{n\}/gi, String(n));
  return count === 1 && p ? p : `${p}${/\d$/.test(p) ? '/' : ''}${n}`;
}

export interface GroupSpec {
  count: number;
  /** Connector, as in `Interface.kind`. */
  kind?: string;
  speed?: string;
  pattern: string;
  /** The first number. */
  from?: number;
}

export const makePorts = (g: GroupSpec, partId: string, side: 'front' | 'rear'): Interface[] =>
  Array.from({ length: Math.max(0, Math.min(MAX_GROUP, Math.floor(g.count))) }, (_, i) => ({
    id: nanoid(),
    name: portNameAt(g.pattern, (g.from ?? 1) + i, g.count),
    ...(g.kind?.trim() ? { kind: g.kind.trim() } : {}),
    ...(g.speed?.trim() ? { speed: g.speed.trim() } : {}),
    ...(side === 'rear' ? { side } : {}),
    partId,
  }));

/** A part to choose from: what it is, and the ports it brings. */
export interface PartPreset {
  key: string;
  label: string;
  kind: PartKind;
  /** `{n}` in the part's name and `{s}` in a port pattern are the number of the part. */
  name: string;
  groups: GroupSpec[];
  rows?: number;
  watts?: number;
  hotSwap?: boolean;
}

const supply = (key: string, watts: number, kind = 'C14'): PartPreset => ({
  key, label: `Power supply, ${watts} W (${kind})`, kind: 'supply', name: 'PSU {n}', watts, hotSwap: true, groups: [{ count: 1, kind, pattern: 'PSU {s}' }],
});
const card = (key: string, label: string, count: number, kind: string, speed: string): PartPreset => ({
  key, label, kind: 'network-card', name: 'Slot {n}', groups: [{ count, kind, speed, pattern: 'slot{s}-p{n}' }],
});

export const PART_PRESETS: readonly PartPreset[] = [
  supply('psu-500', 500),
  supply('psu-800', 800),
  supply('psu-1100', 1100),
  supply('psu-2000', 2000, 'C20'),
  { key: 'psu-dc', label: 'Power supply, 48 V DC', kind: 'supply', name: 'PSU {n}', watts: 800, hotSwap: true, groups: [{ count: 1, kind: 'DC input', pattern: 'PSU {s}' }] },
  card('nic-2-rj45', 'Network card, 2 × RJ45', 2, 'RJ45', '1G'),
  card('nic-4-rj45', 'Network card, 4 × RJ45', 4, 'RJ45', '1G'),
  card('nic-2-10gt', 'Network card, 2 × RJ45 10G', 2, 'RJ45', '10G'),
  card('nic-2-sfpp', 'Network card, 2 × SFP+', 2, 'SFP+', '10G'),
  card('nic-2-sfp28', 'Network card, 2 × SFP28', 2, 'SFP28', '25G'),
  card('nic-2-qsfp28', 'Network card, 2 × QSFP28', 2, 'QSFP28', '100G'),
  { key: 'hba-2-fc', label: 'Fibre Channel adapter (HBA), 2 × 16G', kind: 'storage-adapter', name: 'HBA {n}', groups: [{ count: 2, kind: '16G Fibre Channel', speed: '16G', pattern: 'hba{s}-p{n}' }] },
  { key: 'mgmt-idrac', label: 'Management port, iDRAC', kind: 'management', name: 'iDRAC', groups: [{ count: 1, kind: 'RJ45', speed: '1G', pattern: 'iDRAC' }] },
  { key: 'mgmt-ilo', label: 'Management port, iLO', kind: 'management', name: 'iLO', groups: [{ count: 1, kind: 'RJ45', speed: '1G', pattern: 'iLO' }] },
  { key: 'mgmt-xcc', label: 'Management port, XCC', kind: 'management', name: 'XCC', groups: [{ count: 1, kind: 'RJ45', speed: '1G', pattern: 'XCC' }] },
  { key: 'mgmt-ipmi', label: 'Management port, IPMI', kind: 'management', name: 'IPMI', groups: [{ count: 1, kind: 'RJ45', speed: '1G', pattern: 'IPMI' }] },
  { key: 'mgmt', label: 'Management port', kind: 'management', name: 'MGMT', groups: [{ count: 1, kind: 'RJ45', speed: '1G', pattern: 'mgmt0' }] },
  { key: 'console', label: 'Console port, RJ45', kind: 'console', name: 'CONSOLE', groups: [{ count: 1, kind: 'Console RJ45', pattern: 'Console' }] },
  { key: 'console-db9', label: 'Serial port, DB9', kind: 'console', name: 'SERIAL', groups: [{ count: 1, kind: 'Console DB9', pattern: 'Serial' }] },
  { key: 'usb', label: 'USB ports, 2', kind: 'usb', name: 'USB', rows: 2, groups: [{ count: 2, kind: 'USB', pattern: 'USB {n}' }] },
  { key: 'stack', label: 'Stacking ports, 2', kind: 'stacking', name: 'STACK', groups: [{ count: 2, kind: 'Stacking', pattern: 'Stack {n}' }] },
  { key: 'uplink-4-sfpp', label: 'Uplink module, 4 × SFP+', kind: 'uplinks', name: 'UPLINKS', groups: [{ count: 4, kind: 'SFP+', speed: '10G', pattern: 'uplink{n}' }] },
  { key: 'uplink-2-qsfp', label: 'Uplink module, 2 × QSFP28', kind: 'uplinks', name: 'UPLINKS', groups: [{ count: 2, kind: 'QSFP28', speed: '100G', pattern: 'uplink{n}' }] },
  { key: 'line-48-rj45', label: 'Line card, 48 × RJ45', kind: 'line-card', name: 'Slot {n}', rows: 2, groups: [{ count: 48, kind: 'RJ45', speed: '1G', pattern: 'Gi{s}/{n}' }] },
  { key: 'line-36-qsfp', label: 'Line card, 36 × QSFP28', kind: 'line-card', name: 'Slot {n}', rows: 2, groups: [{ count: 36, kind: 'QSFP28', speed: '100G', pattern: 'Hu{s}/{n}' }] },
  { key: 'fans', label: 'Fan tray', kind: 'fans', name: 'FAN {n}', hotSwap: true, groups: [] },
  { key: 'bay-card', label: 'Empty slot for a card', kind: 'bay', name: 'Slot {n}', groups: [] },
  { key: 'bay-supply', label: 'Empty bay for a power supply', kind: 'bay', name: 'PSU {n}', groups: [] },
];
export const partPreset = (key: string): PartPreset | undefined => PART_PRESETS.find((p) => p.key === key);

const sideOf = (p: Pick<DevicePart, 'side'>): 'front' | 'rear' => (p.side === 'rear' ? 'rear' : 'front');

/** Whether a bay is for a power supply, going by what is written on it. */
export const isSupplyBay = (p: DevicePart): boolean => p.kind === 'bay' && /\b(?:psu|ps|power|pem)\b/i.test(p.name ?? '');

/** Whether the device is composed of parts. One whose ports all belong to none is drawn as before. */
export const hasParts = (d: Pick<Device, 'parts'>): boolean => Array.isArray(d.parts) && d.parts.length > 0;

/** The ports of a part, in their order. `null`: those that name no part that is there. */
export function portsOf(d: Build, partId: string | null): Interface[] {
  if (partId !== null) return (d.interfaces ?? []).filter((i) => i.partId === partId);
  const known = new Set((d.parts ?? []).map((p) => p.id));
  return (d.interfaces ?? []).filter((i) => !i.partId || !known.has(i.partId));
}

export const suppliesOf = (d: Pick<Device, 'parts'>): DevicePart[] => (d.parts ?? []).filter((p) => p.kind === 'supply');

/** "2 power supplies, 48 ports, 1 network card", for the list of changes and screen readers. */
export function partsWords(d: Pick<Device, 'parts'>): string {
  const counts = new Map<string, number>();
  for (const p of d.parts ?? []) counts.set(PART_LABEL[p.kind] ?? 'Part', (counts.get(PART_LABEL[p.kind] ?? 'Part') ?? 0) + 1);
  return [...counts].map(([label, n]) => (n === 1 ? label : `${n} × ${label.toLowerCase()}`)).join(', ');
}

/**
 * The device as parts: what it has, plus blocks for the ports that belong to none. Power inlets
 * become supplies, so that what a device already says about its cords is kept.
 */
export function withParts(d: Device): Required<Build> {
  const parts = [...(d.parts ?? [])];
  const loose = portsOf(d, null);
  if (loose.length === 0) return { parts, interfaces: [...(d.interfaces ?? [])] };
  const joinTo = new Map<string, string>();
  const isInlet = (i: Interface) => {
    const c = connector({ device: d, iface: i });
    return d.type !== 'ups' && c.is === 'power' && c.flow !== 'out';
  };
  for (const i of loose.filter(isInlet)) {
    const part: DevicePart = { id: nanoid(), kind: 'supply', name: i.name, side: 'rear' };
    parts.push(part);
    joinTo.set(i.id, part.id);
  }
  // A panel's rear halves stay with the front one they are joined to.
  for (const side of ['front', 'rear'] as const) {
    const own = loose.filter((i) => !joinTo.has(i.id) && (i.side === 'rear') === (side === 'rear'));
    if (own.length === 0) continue;
    const part: DevicePart = { id: nanoid(), kind: 'ports', name: '', ...(side === 'rear' ? { side } : {}) };
    parts.push(part);
    for (const i of own) joinTo.set(i.id, part.id);
  }
  return { parts, interfaces: (d.interfaces ?? []).map((i) => (joinTo.has(i.id) ? { ...i, partId: joinTo.get(i.id)! } : i)) };
}

/** Port names that are used twice get a number, so that lists and labels stay clear. */
function freeNames(add: Interface[], have: readonly Interface[]): Interface[] {
  const taken = new Set(have.map((i) => i.name.trim().toLowerCase()));
  return add.map((i) => {
    let name = i.name;
    for (let n = 2; taken.has(name.trim().toLowerCase()); n++) name = `${i.name}-${n}`;
    taken.add(name.trim().toLowerCase());
    return name === i.name ? i : { ...i, name };
  });
}

/** The feed that fewer of the supplies are on, so that a new one backs the others up. */
const barerFeed = (d: Pick<Device, 'parts' | 'powerFeed'>): 'A' | 'B' => {
  const on = supplyFeeds(d).map((f) => f.feed);
  return on.filter((f) => f === 'A').length <= on.filter((f) => f === 'B').length ? 'A' : 'B';
};

/** Take a part from the shelf. It lands in the first empty bay for it, else where there is room. */
export function addPart(d: Device, preset: PartPreset, side: 'front' | 'rear'): Required<Build> & { partId: string } | null {
  const b = withParts(d);
  if (preset.kind === 'supply' && suppliesOf(b).length >= MAX_SUPPLIES) return null;
  if (b.interfaces.length + preset.groups.reduce((n, g) => n + g.count, 0) > MAX_DEVICE_PORTS) return null;
  const isCard = ['network-card', 'storage-adapter', 'line-card'].includes(preset.kind);
  const bay = b.parts.findIndex((p) => p.kind === 'bay' && sideOf(p) === side && (preset.kind === 'supply' ? isSupplyBay(p) : isCard && !isSupplyBay(p)));
  const like = b.parts.filter((p) => (p.name ?? '').replace(/\d+$/, '') === preset.name.replace('{n}', ''));
  const used = like.map((p) => Number(/(\d+)$/.exec(p.name ?? '')?.[1] ?? 0));
  const n = bay >= 0 ? Number(/(\d+)$/.exec(b.parts[bay]!.name ?? '')?.[1] ?? 1) : Math.max(0, ...used) + 1;
  const place = bay >= 0 ? b.parts[bay]! : undefined;
  const part: DevicePart = {
    id: nanoid(),
    kind: preset.kind,
    name: place?.name || preset.name.replace('{n}', String(n)),
    ...(side === 'rear' ? { side } : {}),
    ...(place?.x !== undefined ? { x: place.x } : {}),
    ...(place?.y !== undefined ? { y: place.y } : {}),
    ...(preset.rows ? { rows: preset.rows } : {}),
    ...(preset.watts ? { watts: preset.watts } : {}),
    ...(preset.hotSwap ? { hotSwap: true } : {}),
    ...(preset.kind === 'supply' ? { feed: barerFeed(b) } : {}),
  };
  const ports = preset.groups.flatMap((g) => makePorts({ ...g, pattern: g.pattern.replace('{s}', String(n)) }, part.id, side));
  const parts = [...b.parts];
  if (bay >= 0) parts.splice(bay, 1, part);
  else parts.push(part);
  return { parts, interfaces: [...b.interfaces, ...freeNames(ports, b.interfaces)], partId: part.id };
}

export function addGroup(d: Device, g: GroupSpec, side: 'front' | 'rear', name = ''): Required<Build> & { partId: string } {
  const b = withParts(d);
  const part: DevicePart = { id: nanoid(), kind: 'ports', name, pattern: g.pattern, ...(side === 'rear' ? { side } : {}) };
  const ports = makePorts({ ...g, count: Math.min(g.count, MAX_DEVICE_PORTS - b.interfaces.length) }, part.id, side);
  return { parts: [...b.parts, part], interfaces: [...b.interfaces, ...freeNames(ports, b.interfaces)], partId: part.id };
}

/** Out as one thing, with its ports. A card or a supply leaves its bay behind, with a blank over it. */
export function removePart(d: Device, partId: string, leaveBay = true): Required<Build> {
  const b = withParts(d);
  const gone = b.parts.find((p) => p.id === partId);
  if (!gone) return b;
  const bay = leaveBay && ['supply', 'network-card', 'storage-adapter', 'line-card'].includes(gone.kind);
  const blank: DevicePart = { id: nanoid(), kind: 'bay', name: gone.kind === 'supply' && !/psu|ps|power|pem/i.test(gone.name ?? '') ? `PSU ${gone.name ?? ''}`.trim() : gone.name, ...(gone.side ? { side: gone.side } : {}), ...(gone.x !== undefined ? { x: gone.x } : {}), ...(gone.y !== undefined ? { y: gone.y } : {}) };
  return {
    parts: b.parts.flatMap((p) => (p.id !== partId ? [p] : bay ? [blank] : [])),
    interfaces: b.interfaces.filter((i) => i.partId !== partId),
  };
}

export function duplicatePart(d: Device, partId: string): Required<Build> & { partId: string } | null {
  const b = withParts(d);
  const from = b.parts.find((p) => p.id === partId);
  const ports = from ? portsOf(b, partId) : [];
  if (!from || b.interfaces.length + ports.length > MAX_DEVICE_PORTS || (from.kind === 'supply' && suppliesOf(b).length >= MAX_SUPPLIES)) return null;
  const { x: _x, y: _y, ...rest } = from;
  const next = (name: string) => name.replace(/(\d+)(?!.*\d)/, (n) => String(Number(n) + 1));
  const part: DevicePart = { ...rest, id: nanoid(), name: next(from.name ?? ''), ...(from.feed ? { feed: from.feed === 'A' ? 'B' as const : 'A' as const } : {}) };
  // The copy goes on counting where the last port stopped.
  const last = Math.max(0, ...ports.map((i) => Number(/(\d+)(?!.*\d)/.exec(i.name)?.[1] ?? 0)));
  const first = Math.min(...ports.map((i) => Number(/(\d+)(?!.*\d)/.exec(i.name)?.[1] ?? 0)));
  const copies = ports.map(({ ip: _ip, notes: _notes, module: _module, throughTo: _through, ...i }) => ({ ...i, id: nanoid(), partId: part.id, name: i.name.replace(/(\d+)(?!.*\d)/, (n) => String(Number(n) + last - first + 1)) }));
  const at = b.parts.indexOf(from);
  return { parts: [...b.parts.slice(0, at + 1), part, ...b.parts.slice(at + 1)], interfaces: [...b.interfaces, ...freeNames(copies, b.interfaces)], partId: part.id };
}

export function editPart(d: Device, partId: string, patch: Partial<Omit<DevicePart, 'id'>>): Required<Build> {
  const b = withParts(d);
  return {
    parts: b.parts.map((p) => {
      if (p.id !== partId) return p;
      const next: Record<string, unknown> = { ...p, ...patch };
      for (const k of Object.keys(patch)) if (next[k] === undefined) delete next[k];
      return next as unknown as DevicePart;
    }),
    // A part and its ports are on the same side.
    interfaces: 'side' in patch ? b.interfaces.map((i) => (i.partId === partId ? withSide(i, patch.side) : i)) : b.interfaces,
  };
}
function withSide(i: Interface, side: 'front' | 'rear' | undefined): Interface {
  const { side: _, ...rest } = i;
  return side === 'rear' ? { ...rest, side } : rest;
}

/** Name the ports of a part again, in their order. */
export function renumber(d: Device, partId: string, pattern: string, from = 1): Required<Build> {
  const b = withParts(d);
  const count = portsOf(b, partId).length;
  let n = from;
  return {
    parts: b.parts.map((p) => (p.id === partId ? { ...p, pattern } : p)),
    interfaces: b.interfaces.map((i) => (i.partId === partId ? { ...i, name: portNameAt(pattern, n++, count) } : i)),
  };
}

/** Change the number of ports, their connector or speed. Ports that are left over go from the end. */
export function reshape(d: Device, partId: string, to: { count?: number; kind?: string; speed?: string }): Required<Build> {
  const b = withParts(d);
  const part = b.parts.find((p) => p.id === partId);
  const own = portsOf(b, partId);
  if (!part) return b;
  const count = Math.max(0, Math.min(MAX_GROUP, Math.floor(to.count ?? own.length), MAX_DEVICE_PORTS - b.interfaces.length + own.length));
  const set = (i: Interface): Interface => {
    const next = { ...i };
    for (const k of ['kind', 'speed'] as const) {
      const v = to[k];
      if (v === undefined) continue;
      if (v.trim()) next[k] = v.trim();
      else delete next[k];
    }
    return next;
  };
  const drop = new Set(own.slice(count).map((i) => i.id));
  const last = own[own.length - 1];
  const pattern = part.pattern ?? (last ? last.name.replace(/\d+(?!.*\d)/, '{n}') : '{n}');
  const start = last ? Number(/(\d+)(?!.*\d)/.exec(last.name)?.[1] ?? own.length) + 1 : 1;
  const more = makePorts({ count: Math.max(0, count - own.length), pattern: /\{n\}/.test(pattern) ? pattern : `${pattern}{n}`, from: start, kind: to.kind ?? last?.kind, speed: to.speed ?? last?.speed }, partId, sideOf(part));
  const kept = b.interfaces.filter((i) => !drop.has(i.id)).map((i) => (i.partId === partId ? set(i) : i));
  return { parts: b.parts, interfaces: [...kept, ...freeNames(more, kept)] };
}

/** Put a port before another one, or at the end of a part. */
export function movePort(d: Device, ifaceId: string, to: { partId: string; before?: string }): Required<Build> {
  const b = withParts(d);
  const port = b.interfaces.find((i) => i.id === ifaceId);
  const part = b.parts.find((p) => p.id === to.partId);
  if (!port || !part || to.before === ifaceId) return b;
  const rest = b.interfaces.filter((i) => i.id !== ifaceId);
  const moved = withSide({ ...port, partId: part.id }, sideOf(part));
  let at = to.before ? rest.findIndex((i) => i.id === to.before) : -1;
  if (at < 0) {
    at = rest.length;
    for (let i = rest.length - 1; i >= 0; i--)
      if (rest[i]!.partId === part.id) {
        at = i + 1;
        break;
      }
  }
  return { parts: b.parts, interfaces: [...rest.slice(0, at), moved, ...rest.slice(at)] };
}

/** One place earlier or later in the row of parts, for the keyboard. */
export function shiftPart(d: Device, partId: string, by: -1 | 1): Required<Build> {
  const b = withParts(d);
  const at = b.parts.findIndex((p) => p.id === partId);
  const side = at < 0 ? 'front' : sideOf(b.parts[at]!);
  let to = at + by;
  while (b.parts[to] && sideOf(b.parts[to]!) !== side) to += by;
  if (at < 0 || !b.parts[to]) return b;
  const parts = [...b.parts];
  const [p, q] = [parts[at]!, parts[to]!];
  // Parts with a place of their own swap it.
  const place = (x: DevicePart, y: DevicePart): DevicePart => {
    const { x: _x, y: _y, ...rest } = x;
    return { ...rest, ...(y.x !== undefined ? { x: y.x } : {}), ...(y.y !== undefined ? { y: y.y } : {}) };
  };
  parts[at] = place(q, p);
  parts[to] = place(p, q);
  return { parts, interfaces: b.interfaces };
}

/** Ports whose cables or connections would come loose with an edit. */
export function lostPorts(d: Device, next: Build): Interface[] {
  const left = new Set((next.interfaces ?? []).map((i) => i.id));
  return (d.interfaces ?? []).filter((i) => !left.has(i.id));
}

/** Without what belongs to one device alone: addresses, notes, VLANs, modules. */
export function layoutOf(d: Device, name: string): PortLayout {
  const b = withParts(d);
  return {
    id: nanoid(),
    name,
    type: d.type,
    ...(d.ruSpan ? { ruSpan: d.ruSpan } : {}),
    ...(d.redundancy ? { redundancy: d.redundancy } : {}),
    parts: b.parts,
    interfaces: b.interfaces.map(({ ip: _ip, notes: _notes, vlan: _vlan, module: _module, extra: _extra, ...i }) => i),
  };
}

/**
 * A layout given to a device: its ports take the names and places of the layout. A port the
 * device already has keeps its id, and with it its cables, its address and its VLAN: matched by
 * name first, then in order among those with the same kind of connector. Cabled ports that find
 * no place stay, in a block of their own.
 */
export function applyLayout(d: Device, l: Pick<PortLayout, 'parts' | 'interfaces' | 'redundancy'>, inUse: ReadonlySet<string>): Required<Build> & { redundancy?: Redundancy } {
  const partIds = new Map(l.parts.map((p) => [p.id, nanoid()]));
  const have = [...(d.interfaces ?? [])];
  const taken = new Set<string>();
  const take = (ok: (i: Interface) => boolean) => {
    const found = have.find((i) => !taken.has(i.id) && ok(i));
    if (found) taken.add(found.id);
    return found;
  };
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const byName = l.interfaces.map((i) => take((h) => same(h.name, i.name)));
  const isPower = (i: Interface) => carriesPower({ device: d, iface: i });
  // Those in use go first, so that a cable finds a place before a free port takes it.
  have.sort((a, b) => Number(inUse.has(b.id)) - Number(inUse.has(a.id)));
  const ids = new Map<string, string>();
  const interfaces = l.interfaces.map((i, n): Interface => {
    const old = byName[n] ?? take((h) => inUse.has(h.id) && isPower(h) === isPower(i) && (h.kind ?? i.kind) === i.kind) ?? take((h) => inUse.has(h.id) && isPower(h) === isPower(i) && !h.kind);
    const id = old?.id ?? nanoid();
    ids.set(i.id, id);
    const { partId, throughTo: _through, ...rest } = i;
    const own = old ? { ...(old.ip ? { ip: old.ip } : {}), ...(old.vlan !== undefined ? { vlan: old.vlan } : {}), ...(old.notes ? { notes: old.notes } : {}), ...(old.module ? { module: old.module } : {}), ...(old.extra ? { extra: old.extra } : {}) } : {};
    return { ...rest, ...own, id, ...(partId && partIds.has(partId) ? { partId: partIds.get(partId)! } : {}) };
  });
  l.interfaces.forEach((i, n) => {
    const through = i.throughTo && ids.get(i.throughTo);
    if (through) interfaces[n] = { ...interfaces[n]!, throughTo: through };
  });
  const parts = l.parts.map((p) => ({ ...p, id: partIds.get(p.id)! }));
  const left = have.filter((i) => !taken.has(i.id) && inUse.has(i.id));
  if (left.length > 0) {
    const part: DevicePart = { id: nanoid(), kind: 'ports', name: 'In use before' };
    parts.push(part);
    interfaces.push(...freeNames(left.map((i) => ({ ...withSide(i, undefined), partId: part.id, throughTo: undefined })), interfaces));
  }
  return { parts, interfaces, ...(l.redundancy ? { redundancy: l.redundancy } : {}) };
}

/** Which feed each supply's cord goes to: as said, else the device's own feed, else A and B by turns. */
export function supplyFeeds(d: Pick<Device, 'parts' | 'powerFeed'>): { part: DevicePart; feed: 'A' | 'B' }[] {
  const turns = d.powerFeed === 'A' || d.powerFeed === 'B' ? [d.powerFeed] : (['A', 'B'] as const);
  return suppliesOf(d).map((part, i) => ({ part, feed: part.feed === 'A' || part.feed === 'B' ? part.feed : turns[i % turns.length]! }));
}

/** How many supplies the device needs to run. Said, or half when they are on both feeds, or all. */
export function suppliesNeeded(d: Pick<Device, 'parts' | 'powerFeed' | 'redundancy'>): number {
  const feeds = supplyFeeds(d);
  const n = feeds.length;
  if (n <= 1) return n;
  const how = d.redundancy === 'none' || d.redundancy === 'n+1' || d.redundancy === 'n+n' ? d.redundancy : new Set(feeds.map((f) => f.feed)).size > 1 ? 'n+n' : 'n+1';
  return how === 'none' ? n : how === 'n+1' ? n - 1 : Math.ceil(n / 2);
}

/** The device's `powerFeed` as its supplies have it, for everything that asks for that. */
export function feedOfSupplies(d: Pick<Device, 'parts' | 'powerFeed'>): Device['powerFeed'] {
  const feeds = new Set(supplyFeeds(d).map((f) => f.feed));
  return feeds.size === 0 ? d.powerFeed : feeds.size > 1 ? 'AB' : [...feeds][0];
}

/** Setting the feed of a whole device sets its supplies too: all on one, or A and B by turns. */
export function feedPatch(d: Pick<Device, 'parts'>, feed: Device['powerFeed']): Pick<Device, 'powerFeed' | 'parts'> {
  if (suppliesOf(d).length === 0) return { powerFeed: feed };
  let n = 0;
  return { powerFeed: feed, parts: d.parts!.map((p) => (p.kind !== 'supply' ? p : { ...p, feed: feed === 'A' || feed === 'B' ? feed : n++ % 2 ? 'B' : 'A' })) };
}
