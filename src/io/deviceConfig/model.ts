/**
 * What the design says about one device's configuration, before any vendor syntax.
 *
 * The rule throughout: record what the diagram states, and turn everything it leaves
 * open into an issue. An issue becomes a TODO comment in the output; it never becomes
 * a plausible-looking value.
 */
import type { Device, Interface, Link, RackCable, Subnet, Vlan } from '@/model/types';
import { canonicalIp, isValidIpv4, isValidIpWithPrefix, ipInCidr, parseCidr, parseIpv4, stripPrefix } from '@/lib/ipcidr';
import { buildTraceIndex, traceEndpoint, traceWith, type TraceIndex } from '@/rack/cableTrace';
import { isValidVlanId } from '@/rack/vlan';
import { kindOf, type DeviceKind } from './kind';
import { safeText } from './sanitize';
import { formatRanges, inRanges, mergeRanges, parseVlanList, singleOf, type VlanRange } from './vlanList';

export interface ConfigSource {
  projectName?: string;
  devices: readonly Device[];
  links: readonly Link[];
  vlans: readonly Vlan[];
  subnets: readonly Subnet[];
  rackCables: readonly RackCable[];
}

interface KnownSubnet {
  cidr: string;
  prefix: number;
  gateway?: string;
  vlanId?: number;
}

/** Lookups shared by every device, built once so a large design stays quick. */
export interface ConfigContext {
  projectName: string;
  linksByDevice: ReadonlyMap<string, Link[]>;
  trace: TraceIndex;
  /** VLAN id → the name the design gives it ('' when it has none). */
  vlanNames: ReadonlyMap<number, string>;
  idByVlanName: ReadonlyMap<string, number>;
  /** Most specific first. */
  subnets: readonly KnownSubnet[];
}

export interface ConfigAddress {
  ip: string;
  v6: boolean;
  /** Missing when neither the address nor the IP plan gives one. */
  prefix?: number;
}

export type PortL2 =
  | { mode: 'access'; vlan: number }
  /** `allowed` includes the native VLAN; null when the design doesn't list any. */
  | { mode: 'trunk'; allowed: VlanRange[] | null; native?: number };

export type PortRole = 'physical' | 'svi' | 'loopback' | 'sub' | 'mgmt';

export interface ConfigIssue {
  text: string;
  /** Only matters where the port is a switch port. */
  l2?: boolean;
}

export interface ConfigPort {
  /** As written in the design (untrusted); '' for a VLAN interface the IP plan implies. */
  name: string;
  role: PortRole;
  /** 'svi': its VLAN. 'sub': its 802.1Q tag. */
  vlanId?: number;
  /** 'sub': the parent port and the number after the dot. */
  parent?: string;
  unit?: number;
  /** Far end in plain words, already safe: "to core-sw Gi1/0/1". */
  description: string;
  linked: boolean;
  l2?: PortL2;
  address?: ConfigAddress;
  issues: ConfigIssue[];
  /** Where an implied value came from, already safe. */
  note?: string;
}

export interface ConfigVlan {
  id: number;
  name: string;
}

export interface DeviceConfigModel {
  device: Device;
  kind: DeviceKind;
  projectName: string;
  ports: ConfigPort[];
  /** Ports with nothing recorded, left out of the config. */
  unusedPorts: string[];
  vlans: ConfigVlan[];
  /** The management address when no port or VLAN could be found for it. */
  unplacedManagement?: { address: ConfigAddress; reason: string };
  gateway?: string;
  /** VLANs the trunks carry that the design never lists, e.g. "40-50". */
  unlistedVlans?: string;
  /** Holds more than one address, or a routed port: it probably routes. */
  layer3: boolean;
  issues: string[];
}

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const nameKey = (s: string): string => s.toLowerCase().replace(/\s+/g, '');

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

export function buildConfigContext(src: ConfigSource): ConfigContext {
  const linksByDevice = new Map<string, Link[]>();
  for (const l of src.links) {
    if (l.sourceId === l.targetId) continue;
    push(linksByDevice, l.sourceId, l);
    push(linksByDevice, l.targetId, l);
  }
  const vlanNames = new Map<number, string>();
  const idByVlanName = new Map<string, number>();
  const ambiguous = new Set<string>();
  for (const v of src.vlans) {
    if (!isValidVlanId(v.vlanId) || vlanNames.has(v.vlanId)) continue;
    const name = str(v.name);
    vlanNames.set(v.vlanId, name);
    const key = name.toLowerCase();
    if (!key) continue;
    if (idByVlanName.has(key)) ambiguous.add(key);
    idByVlanName.set(key, v.vlanId);
  }
  for (const key of ambiguous) idByVlanName.delete(key);

  const subnets: KnownSubnet[] = [];
  for (const s of src.subnets) {
    const cidr = str(s.cidr);
    const parsed = parseCidr(cidr);
    if (!parsed) continue;
    const gateway = stripPrefix(str(s.gateway));
    subnets.push({
      cidr,
      prefix: parsed.prefix,
      gateway: isValidIpv4(gateway) && ipInCidr(gateway, cidr) ? gateway : undefined,
      vlanId: s.vlanId !== undefined && isValidVlanId(s.vlanId) ? s.vlanId : undefined,
    });
  }
  subnets.sort((a, b) => b.prefix - a.prefix);

  return {
    projectName: str(src.projectName),
    linksByDevice,
    trace: buildTraceIndex(src.devices, src.rackCables),
    vlanNames,
    idByVlanName,
    subnets,
  };
}

const subnetOf = (ctx: ConfigContext, ip: string): KnownSubnet | undefined =>
  ctx.subnets.find((s) => ipInCidr(ip, s.cidr));

/** Read "10.0.0.2" or "10.0.0.2/24"; the prefix falls back to the subnet holding the address. */
function readAddress(ctx: ConfigContext, raw: string): ConfigAddress | null {
  const ip = canonicalIp(raw);
  if (!ip || (raw.includes('/') && !isValidIpWithPrefix(raw))) return null;
  const v6 = parseIpv4(ip) === null;
  const written = raw.includes('/') ? Number(raw.slice(raw.indexOf('/') + 1)) : undefined;
  // A /0 describes every address there is, never one interface's network.
  const prefix = written || (v6 ? undefined : subnetOf(ctx, ip)?.prefix) || undefined;
  return { ip, v6, prefix };
}

const SVI = /^(?:vlan(?:-?interface)?|vl|irb)[\s.]*(\d{1,5})$/i;
const LOOPBACK = /^(?:lo|loopback)\s*\d*$/i;
const MGMT = /^(?:mgmt|management|oob|ma\d|fxp\d|me\d|vme)/i;
const SUBIF = /^(.+)\.(\d{1,5})$/;
/** Out-of-band controllers: an address here belongs to the BMC, not the operating system. */
export const BMC = /^(?:i?drac|ilo|ipmi|bmc|imm|xcc|cimc)/i;

function classify(name: string, kind: DeviceKind): Pick<ConfigPort, 'role' | 'vlanId' | 'parent' | 'unit'> {
  const svi = SVI.exec(name);
  if (svi) {
    const id = Number(svi[1]);
    return { role: 'svi', vlanId: isValidVlanId(id) ? id : undefined };
  }
  if (LOOPBACK.test(name)) return { role: 'loopback' };
  if (kind !== 'host' && MGMT.test(name)) return { role: 'mgmt' };
  const sub = SUBIF.exec(name);
  // Unit 0 is Junos for "the port itself".
  if (sub && Number(sub[2]) > 0) return { role: 'sub', parent: sub[1], unit: Number(sub[2]) };
  return { role: 'physical' };
}

interface FarEnd {
  link?: Link;
  deviceId: string;
  deviceName: string;
  port: string;
}

function farDescription(ends: readonly FarEnd[]): string {
  return ends.map((e) => safeText(`to ${e.deviceName || 'unnamed device'} ${e.port}`)).join(', ');
}

/** The switch-port settings the links and the port itself record. */
function readL2(ctx: ConfigContext, iface: Interface | undefined, links: readonly Link[]): { l2?: PortL2; issues: ConfigIssue[] } {
  const issues: ConfigIssue[] = [];
  const note = (text: string) => issues.push({ text, l2: true });
  const own = iface?.vlan !== undefined && isValidVlanId(iface.vlan) ? iface.vlan : undefined;

  const parsed = links.map((l) => ({ l, vlans: parseVlanList(l.vlan, ctx.idByVlanName) }));
  for (const { l, vlans } of parsed) {
    if (!vlans.complete) note(`the link's VLAN list "${safeText(l.vlan, 60)}" could not be read in full`);
  }
  const carried = mergeRanges(parsed.flatMap((p) => p.vlans.ranges));
  const single = singleOf(carried);
  const modes = new Set(links.map((l) => l.mode).filter((m) => m === 'trunk' || m === 'access'));
  if (modes.size > 1) note('its links disagree on access or trunk');
  const several = carried.length > 0 && single === undefined;

  if (modes.has('trunk') || (modes.size === 0 && several)) {
    if (!modes.has('trunk')) note('the link lists several VLANs but is not marked as a trunk');
    const natives = new Set<number>();
    for (const l of links) {
      if (!str(l.nativeVlan)) continue;
      const id = singleOf(parseVlanList(l.nativeVlan, ctx.idByVlanName).ranges);
      if (id === undefined) note(`the native VLAN "${safeText(l.nativeVlan, 30)}" could not be read`);
      else natives.add(id);
    }
    if (natives.size > 1) note('its links disagree on the native VLAN');
    const native = natives.size === 1 ? [...natives][0] : natives.size === 0 ? own : undefined;
    // A native VLAN only passes when the trunk carries it.
    const allowed = carried.length === 0 ? null : native === undefined ? carried : mergeRanges([...carried, [native, native]]);
    return { l2: { mode: 'trunk', allowed, native }, issues };
  }
  if (own !== undefined) {
    if (single !== undefined && single !== own) note(`the port says VLAN ${own} but its link says VLAN ${single}`);
    return { l2: { mode: 'access', vlan: own }, issues };
  }
  if (single !== undefined) return { l2: { mode: 'access', vlan: single }, issues };
  if (several) note('the link is marked access but lists several VLANs');
  return { issues };
}

export function buildDeviceModel(ctx: ConfigContext, device: Device): DeviceConfigModel {
  const kind = kindOf(device.type);
  const issues: string[] = [];
  const ifaces = (device.interfaces ?? []).filter((i) => !!i && typeof i === 'object');
  const byId = new Map(ifaces.map((i) => [i.id, i]));
  const byName = new Map<string, Interface>();
  for (const i of ifaces) if (str(i.name) && !byName.has(nameKey(i.name))) byName.set(nameKey(i.name), i);

  // Which port each link lands on: the port it references, else the label typed on it.
  const endsByIface = new Map<string, FarEnd[]>();
  const typedPorts = new Map<string, { name: string; ends: FarEnd[] }>();
  for (const link of ctx.linksByDevice.get(device.id) ?? []) {
    const isSource = link.sourceId === device.id;
    const peer = ctx.trace.devById.get(isSource ? link.targetId : link.sourceId);
    if (!peer) continue;
    const label = str(isSource ? link.sourceInterface : link.targetInterface);
    const iface = byId.get((isSource ? link.sourceIfaceId : link.targetIfaceId) ?? '') ?? byName.get(nameKey(label));
    const farIfaceId = isSource ? link.targetIfaceId : link.sourceIfaceId;
    const farIface = farIfaceId ? peer.interfaces?.find((i) => i.id === farIfaceId) : undefined;
    const end: FarEnd = {
      link,
      deviceId: peer.id,
      deviceName: str(peer.name),
      port: str(farIface?.name) || str(isSource ? link.targetInterface : link.sourceInterface),
    };
    if (iface) push(endsByIface, iface.id, end);
    else if (label) {
      const key = nameKey(label);
      const typed = typedPorts.get(key);
      if (typed) typed.ends.push(end);
      else typedPorts.set(key, { name: label, ends: [end] });
    } else {
      issues.push(`the link to ${safeText(end.deviceName) || 'an unnamed device'} has no port on this device`);
    }
  }

  // The rack's patching fills in a far end the diagram doesn't have.
  for (const i of ifaces) {
    const start = { deviceId: device.id, ifaceId: i.id };
    if (!ctx.trace.byPort.has(`${device.id}|${i.id}`)) continue;
    const hop = traceEndpoint(traceWith(ctx.trace, start));
    const far = hop && hop.deviceId !== device.id ? ctx.trace.devById.get(hop.deviceId) : undefined;
    if (!hop || !far) continue;
    const port = str(far.interfaces?.find((p) => p.id === hop.ifaceId)?.name);
    const ends = endsByIface.get(i.id);
    if (!ends) endsByIface.set(i.id, [{ deviceId: far.id, deviceName: str(far.name), port }]);
    else for (const e of ends) if (e.deviceId === far.id && !e.port) e.port = port;
  }

  const ports: ConfigPort[] = [];
  const unusedPorts: string[] = [];
  const addPort = (name: string, iface: Interface | undefined, ends: readonly FarEnd[]) => {
    const links = ends.flatMap((e) => (e.link ? [e.link] : []));
    const { l2, issues: l2Issues } = readL2(ctx, iface, links);
    const port: ConfigPort = {
      name,
      ...classify(name, kind),
      description: farDescription(ends),
      linked: ends.length > 0,
      l2,
      issues: l2Issues,
    };
    if (port.role === 'sub') {
      port.vlanId = l2?.mode === 'access' ? l2.vlan : undefined;
      port.l2 = undefined;
    }
    if (ends.length > 1) port.issues.push({ text: 'several links end on this port' });
    for (const l of links) {
      if (str(l.lacp)) port.issues.push({ text: `the link belongs to port-channel "${safeText(l.lacp, 30)}", which is not set up here` });
    }
    const raw = str(iface?.ip);
    if (raw) {
      const address = readAddress(ctx, raw);
      if (address) port.address = address;
      else port.issues.push({ text: `"${safeText(raw, 40)}" is not a valid IP address` });
    }
    const empty = !port.linked && !port.l2 && !port.address && port.issues.length === 0 && port.vlanId === undefined;
    if (empty && port.role !== 'mgmt' && kind !== 'host') unusedPorts.push(safeText(name, 40) || 'unnamed');
    else ports.push(port);
  };
  for (const i of ifaces) addPort(str(i.name), i, endsByIface.get(i.id) ?? []);
  for (const t of typedPorts.values()) addPort(t.name, undefined, t.ends);

  const model: DeviceConfigModel = {
    device,
    kind,
    projectName: ctx.projectName,
    ports,
    unusedPorts,
    vlans: [],
    layer3: false,
    issues,
  };
  const management = placeManagement(ctx, model);
  // A management port that ended up with nothing is as unused as any other.
  model.ports = model.ports.filter((p) => {
    if (kind === 'host' || p.role !== 'mgmt' || p.address || p.linked || p.issues.length) return true;
    unusedPorts.push(safeText(p.name, 40));
    return false;
  });

  const addressed = model.ports.filter((p) => p.address);
  model.layer3 =
    kind === 'router' ||
    addressed.filter((p) => p.role !== 'mgmt').length > 1 ||
    addressed.some((p) => p.role === 'physical' || p.role === 'sub');
  findGateway(ctx, model, management);
  collectVlans(ctx, model);
  return model;
}

/** Put the management address on the port or VLAN the design points to, if it points to one. */
function placeManagement(ctx: ConfigContext, m: DeviceConfigModel): ConfigAddress | undefined {
  const raw = str(m.device.managementIp);
  if (!raw) {
    if (!m.ports.some((p) => p.address)) m.issues.push('no management IP is set');
    return undefined;
  }
  const address = readAddress(ctx, raw);
  if (!address) {
    m.issues.push(`the management IP "${safeText(raw, 40)}" is not a valid address`);
    return undefined;
  }
  const same = m.ports.find((p) => p.address?.ip === address.ip);
  if (same) {
    same.address!.prefix ??= address.prefix;
    return same.address;
  }
  const mgmtPorts = m.ports.filter((p) => p.role === 'mgmt' && !p.address);
  if (mgmtPorts.length === 1) {
    mgmtPorts[0]!.address = address;
    return address;
  }
  const unplaced = (reason: string) => {
    m.unplacedManagement = { address, reason };
    return address;
  };
  if (m.kind === 'host') {
    if (m.ports.some((p) => BMC.test(p.name))) return unplaced('it may belong to the out-of-band controller');
    const nics = m.ports.filter((p) => p.role === 'physical');
    const linked = nics.filter((p) => p.linked);
    const only = nics.length === 1 ? nics[0] : linked.length === 1 ? linked[0] : undefined;
    if (!only || only.address) return unplaced('the diagram does not say which port holds it');
    only.address = address;
    return address;
  }
  if (m.kind === 'router') return unplaced('the diagram does not say which port holds it');
  const subnet = address.v6 ? undefined : subnetOf(ctx, address.ip);
  if (subnet?.vlanId === undefined) return unplaced('the diagram does not say which VLAN or port holds it');
  const svi = m.ports.find((p) => p.role === 'svi' && p.vlanId === subnet.vlanId);
  if (svi?.address) return unplaced(`VLAN ${subnet.vlanId} already has another address here`);
  const note = `VLAN ${subnet.vlanId} comes from subnet ${safeText(subnet.cidr)} in the IP plan`;
  if (svi) {
    svi.address = address;
    svi.note = note;
  } else {
    m.ports.push({
      name: '',
      role: 'svi',
      vlanId: subnet.vlanId,
      description: 'Management',
      linked: false,
      address,
      issues: [],
      note,
    });
  }
  return address;
}

function findGateway(ctx: ConfigContext, m: DeviceConfigModel, management?: ConfigAddress): void {
  // A device that routes needs a real next hop; its management subnet's gateway isn't one.
  if (m.layer3 && m.kind !== 'host') {
    m.issues.push('no default route: the diagram does not record the next hop');
    return;
  }
  const own = new Set(m.ports.flatMap((p) => (p.address ? [p.address.ip] : [])));
  if (management) own.add(management.ip);
  const addresses = [management, ...m.ports.map((p) => p.address)];
  let isGateway = false;
  for (const a of addresses) {
    if (!a || a.v6) continue;
    const gateway = subnetOf(ctx, a.ip)?.gateway;
    if (!gateway) continue;
    if (!own.has(gateway)) {
      m.gateway = gateway;
      return;
    }
    isGateway = true;
  }
  if (isGateway) m.issues.push('no default route: this device is its own subnet\'s gateway');
  else if (own.size > 0) m.issues.push('no default gateway is set for its subnet');
}

/** VLANs this device needs: those on its ports, plus the named ones its trunks carry. */
function collectVlans(ctx: ConfigContext, m: DeviceConfigModel): void {
  if (m.kind === 'host') return;
  const ids = new Set<number>();
  const carried: VlanRange[] = [];
  for (const p of m.ports) {
    if (p.role === 'svi' && p.vlanId !== undefined) ids.add(p.vlanId);
    if (p.role !== 'physical' || p.address || !p.l2) continue;
    if (p.l2.mode === 'access') ids.add(p.l2.vlan);
    else {
      if (p.l2.native !== undefined) ids.add(p.l2.native);
      if (p.l2.allowed) carried.push(...p.l2.allowed);
    }
  }
  const trunked = mergeRanges(carried);
  for (const id of ctx.vlanNames.keys()) if (inRanges(trunked, id)) ids.add(id);

  const unnamed: VlanRange[] = [];
  for (const [lo, hi] of trunked) {
    for (let id = lo; id <= hi; id++) if (!ids.has(id)) unnamed.push([id, id]);
  }
  if (unnamed.length > 0 && m.kind === 'switch') {
    m.unlistedVlans = formatRanges(mergeRanges(unnamed).slice(0, 16));
  }
  m.vlans = [...ids].sort((a, b) => a - b).map((id) => ({ id, name: ctx.vlanNames.get(id) ?? '' }));
}
