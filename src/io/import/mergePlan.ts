/**
 * Turn pasted command output into a reviewable merge with the open design, instead of a
 * second copy of every device. Pure: reads the paste and the design, returns the changes
 * a person can tick, then `compileMerge` turns the ticked ones into one set of edits.
 *
 * Three groups, by what they do to something the user may have typed:
 *  - `new`      fills a blank or adds an object. Nothing is lost.
 *  - `changed`  says the same thing better: "10.0.0.2" → "10.0.0.2/24", a generic node →
 *               a switch, "VLAN0010" → "Cameras". The old value is shown.
 *  - `conflict` the design and the device disagree. Never applied unless ticked.
 */
import {
  interfaceKey,
  isManagementInterface,
  isVirtualInterface,
  normalizeSpeed,
} from '@/lib/ifaceName';
import { canonicalIp, stripPrefix } from '@/lib/ipcidr';
import {
  createDevice,
  createInterface,
  createLink,
  createVlan,
  defaultDeviceName,
} from '@/model/schema';
import { moduleName } from '@/model/modules';
import { bareConnector, ruleFor } from '@/model/portFit';
import type { CanvasObject, Device, Interface, Link, Vlan } from '@/model/types';
import { parseDeviceFacts, sameHost, type DeviceFacts, type FactKind } from './deviceFacts';
import type { ImportResult } from './graphImport';
import { detectShowOutput, guessDeviceType, parseShowOutput, shortOf, type ShowKind } from './showCommands';

export const NAMELESS = 'This device';
const COLS = 8;
const STEP = 130;

// ── Reading the paste ───────────────────────────────────────────────────────────────────

/** One device the paste talks about, from every command that mentions it. */
export interface PastedDevice {
  key: string;
  /** NAMELESS when the paste has no prompt or hostname. */
  name: string;
  /** What the device said about itself; absent for one only seen as a neighbour. */
  facts?: DeviceFacts;
  /** The device as the neighbour parser drew it; its ids are what `links` refer to. */
  seen?: Device;
}

export interface PastedOutput {
  devices: PastedDevice[];
  links: Link[];
  warnings: string[];
  skipped: number;
  showKinds: ShowKind[];
  factKinds: FactKind[];
}

/** What is in the first megabyte: for the "Found: …" line while typing or pasting. */
export function detectCommandOutput(text: string): { show: ShowKind[]; facts: FactKind[] } {
  const facts = parseDeviceFacts(text.slice(0, 1_000_000));
  return { show: detectShowOutput(facts.rest), facts: facts.kinds };
}

export function readCommandOutput(text: string, layerId: string): PastedOutput {
  const facts = parseDeviceFacts(text);
  const nameless = facts.devices.find((d) => !d.name);
  const only = facts.devices.length === 1 ? facts.devices[0]!.name : '';
  const showKinds = detectShowOutput(facts.rest);
  const seen: ImportResult = showKinds.length
    ? parseShowOutput(facts.rest, layerId, {
        localName: nameless ? NAMELESS : only || NAMELESS,
      })
    : { devices: [], links: [], warnings: [], skipped: 0 };

  const devices: PastedDevice[] = facts.devices.map((f, i) => ({
    key: `f${i}:${(f.name || NAMELESS).toLowerCase()}`,
    name: f.name || NAMELESS,
    facts: f,
  }));
  const byShort = new Map<string, PastedDevice[]>();
  for (const d of devices) push(byShort, shortOf(d.name.toLowerCase()), d);
  for (const s of seen.devices) {
    const mine = (byShort.get(shortOf(s.name.toLowerCase())) ?? []).find(
      (d) => !d.seen && sameHost(d.name, s.name),
    );
    if (mine) mine.seen = s;
    else devices.push({ key: `n:${s.name.toLowerCase()}`, name: s.name, seen: s });
  }
  const warnings = [...facts.warnings, ...seen.warnings];
  const links = placeByMac(devices, seen.links, layerId);
  if (!showKinds.length && devices.some((d) => d.name === NAMELESS)) {
    warnings.push(
      'The paste doesn\'t say which device it came from. Choose it below, or paste with the prompt line (e.g. "core-sw1#show vlan brief").',
    );
  }
  if (!devices.length) warnings.push('No devices were found in that text.');
  return { devices, links, warnings, skipped: seen.skipped, showKinds, factKinds: facts.kinds };
}

function push<K, V>(m: Map<K, V[]>, k: K, v: V): void {
  const list = m.get(k);
  if (list) list.push(v);
  else m.set(k, [v]);
}

const MAC_NOTE = /^MAC ([0-9a-f:]{17})/gm;
const macsOf = (d: Device): string[] =>
  d.notes ? [...d.notes.slice(0, 10_000).matchAll(MAC_NOTE)].map((m) => m[1]!) : [];

/**
 * ARP says which host has a MAC; a switch's MAC table says which port it was heard on.
 * Together they move a host from "seen on Vlan10" to the port it hangs off, when that
 * port heard nothing else. Still inferred: an unmanaged switch may sit in between.
 */
function placeByMac(devices: PastedDevice[], links: Link[], layerId: string): Link[] {
  const edge = new Map<string, { device: PastedDevice; port: string }[]>();
  for (const d of devices) {
    for (const p of d.facts?.ports.values() ?? []) {
      if (p.macCount !== 1 || p.trunk || p.member || isVirtualInterface(p.name)) continue;
      push(edge, p.macs[0]!, { device: d, port: p.name });
    }
  }
  if (!edge.size) return links;
  const out = [...links];
  for (const host of devices) {
    if (!host.seen || host.facts) continue;
    const homes = macsOf(host.seen).flatMap((m) => edge.get(m) ?? []);
    if (homes.length !== 1) continue;
    const i = out.findIndex(
      (l) => l.inferred && (l.sourceId === host.seen!.id || l.targetId === host.seen!.id),
    );
    if (i < 0) continue;
    const { device, port } = homes[0]!;
    // The switch may not have been drawn by the neighbour parser yet: give it an identity.
    device.seen ??= createDevice('generic', 0, 0, layerId, { name: device.name });
    let iface = device.seen.interfaces?.find((x) => interfaceKey(x.name) === interfaceKey(port));
    if (!iface) {
      iface = createInterface(port);
      device.seen.interfaces = [...(device.seen.interfaces ?? []), iface];
    }
    out[i] = createLink(device.seen.id, host.seen.id, layerId, {
      sourceIfaceId: iface.id,
      sourceInterface: iface.name,
      inferred: true,
    });
  }
  return out;
}

// ── Matching pasted devices to the design ───────────────────────────────────────────────

/** An existing device's id, 'new' to add it, or 'skip' to leave it (and its links) out. */
export type Target = string;

export interface Match {
  target: Target;
  /** How an existing device was found; 'ambiguous' when several fit and none was picked. */
  by?: 'name' | 'serial' | 'address' | 'ambiguous';
  candidates: string[];
}

interface DesignIndex {
  full: Map<string, Device[]>;
  short: Map<string, Device[]>;
  serial: Map<string, Device[]>;
  address: Map<string, Device[]>;
}

function indexDesign(devices: readonly Device[]): DesignIndex {
  const ix: DesignIndex = { full: new Map(), short: new Map(), serial: new Map(), address: new Map() };
  for (const d of devices) {
    const name = d.name.trim().toLowerCase();
    if (name) {
      push(ix.full, name, d);
      push(ix.short, shortOf(name), d);
    }
    if (d.serial?.trim()) push(ix.serial, d.serial.trim().toLowerCase(), d);
    const ips = new Set(
      [d.managementIp, ...(d.interfaces ?? []).map((i) => i.ip)].flatMap((ip) => hostOf(ip) ?? []),
    );
    for (const ip of ips) push(ix.address, ip, d);
  }
  return ix;
}

/** The bare address, in one spelling; undefined for blank. */
function hostOf(ip: string | undefined): string | undefined {
  const t = ip?.trim();
  return t ? (canonicalIp(t) ?? stripPrefix(t).toLowerCase()) : undefined;
}

function matchDevice(p: PastedDevice, ix: DesignIndex): Match {
  const by = (list: Device[] | undefined, how: 'name' | 'serial' | 'address'): Match | null => {
    if (!list?.length) return null;
    const candidates = list.map((d) => d.id);
    return candidates.length === 1
      ? { target: candidates[0]!, by: how, candidates }
      : { target: 'skip', by: 'ambiguous', candidates };
  };
  const name = p.name.trim().toLowerCase();
  if (p.name !== NAMELESS) {
    const named =
      by(ix.full.get(name), 'name') ??
      by((ix.short.get(shortOf(name)) ?? []).filter((d) => sameHost(d.name, name)), 'name');
    if (named) return named;
  }
  const serial = by(ix.serial.get(p.facts?.serial?.value.toLowerCase() ?? ''), 'serial');
  if (serial?.by === 'serial') return serial;
  // Only a clear answer counts: a shared address is a clue, not an identity.
  const addr = by(ix.address.get(hostOf(p.seen?.managementIp) ?? ''), 'address');
  return addr?.by === 'address' ? addr : { target: 'new', candidates: [] };
}

export function matchDevices(pasted: PastedOutput, design: readonly Device[]): Map<string, Match> {
  const ix = indexDesign(design);
  const out = new Map(pasted.devices.map((p) => [p.key, matchDevice(p, ix)]));
  // sw1.nyc and sw1.lon both look like the design's "sw1". They are two devices, so at most
  // one of them is it: folding both in would mix their ports and serials. Ask.
  const claims = new Map<string, string[]>();
  for (const [key, m] of out) if (m.target !== 'new' && m.target !== 'skip') push(claims, m.target, key);
  for (const [target, keys] of claims) {
    if (keys.length < 2) continue;
    for (const key of keys) out.set(key, { target: 'skip', by: 'ambiguous', candidates: [target] });
  }
  return out;
}

// ── Planning ────────────────────────────────────────────────────────────────────────────

export type ChangeGroup = 'new' | 'changed' | 'conflict';

export type MergeOp =
  | { t: 'addDevice'; device: Device }
  | { t: 'device'; id: string; patch: Partial<Device> }
  | { t: 'addPort'; deviceId: string; iface: Interface }
  | { t: 'port'; deviceId: string; ifaceId: string; patch: Partial<Interface> }
  | { t: 'addLink'; link: Link }
  | { t: 'link'; id: string; patch: Partial<Link> }
  | { t: 'addVlan'; vlan: Vlan }
  | { t: 'vlan'; id: string; patch: Partial<Vlan> };

export interface MergeChange {
  /** Stable across re-planning, so ticks survive choosing another target device. */
  id: string;
  group: ChangeGroup;
  /** Heading it is listed under: a device name, "VLANs" or "Links". */
  section: string;
  label: string;
  from?: string;
  to: string;
  /** The command it came from. */
  source?: string;
  ops: MergeOp[];
  /** Changes this one needs (a link needs its new devices). */
  needs?: string[];
}

export interface MergeInput {
  pasted: PastedOutput;
  devices: readonly Device[];
  links: readonly Link[];
  vlans: readonly Vlan[];
  layerId: string;
  /** Target per pasted device key; see `matchDevices`. */
  targets: ReadonlyMap<string, Target>;
}

const eq = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** VLAN names that only repeat the number: "VLAN0010", "Vlan 10", "". */
const plainVlanName = (name: string, id: number) => {
  const m = /^\s*(?:vlan\s*[-_]?\s*0*(\d+))?\s*$/i.exec(name);
  return !!m && (m[1] === undefined || Number(m[1]) === id);
};

type Verdict = 'same' | ChangeGroup;

function compareIp(old: string | undefined, next: string): Verdict {
  if (!old?.trim()) return 'new';
  if (hostOf(old) !== hostOf(next)) return 'conflict';
  if (!next.includes('/') || eq(old, next)) return 'same';
  return old.includes('/') ? 'conflict' : 'changed';
}

function compareText(old: string | undefined, next: string, generic?: (v: string) => boolean): Verdict {
  if (!old?.trim()) return 'new';
  if (eq(old, next)) return 'same';
  return generic?.(old) ? 'changed' : 'conflict';
}

/** The settled port values of one pasted device, minus what isn't worth storing. */
interface PortValues {
  key: string;
  name: string;
  patch: Partial<Interface>;
  source?: string;
}

function portValues(f: DeviceFacts | undefined, managementIp: string | undefined): PortValues[] {
  const out: PortValues[] = [];
  const mgmt = hostOf(managementIp);
  for (const p of f?.ports.values() ?? []) {
    const patch: Partial<Interface> = {};
    if (p.vlan) patch.vlan = p.vlan.value;
    if (p.speed) patch.speed = p.speed.value;
    if (p.kind) patch.kind = p.kind.value;
    if (p.module) patch.module = p.module.value;
    // The management address is already on the device; twice would read as a duplicate IP.
    if (p.ip && hostOf(p.ip.value) !== mgmt) patch.ip = p.ip.value;
    if (p.description) patch.notes = p.description.value;
    // A VLAN interface or loopback is worth a port only for its address.
    if (isVirtualInterface(p.name) && !patch.ip) continue;
    const source = [...new Set([p.vlan, p.speed, p.kind, p.ip, p.description].flatMap((x) => (x ? [x.source] : [])))];
    out.push({ key: p.key, name: p.name, patch, source: source.join(', ') || undefined });
  }
  return out;
}

/** The address to reach a device on: its management port's, or its only one. */
function managementIpOf(p: PastedDevice): { value: string; source: string } | undefined {
  if (p.seen?.managementIp) return { value: p.seen.managementIp, source: 'neighbour output' };
  const withIp = [...(p.facts?.ports.values() ?? [])].filter((x) => x.ip);
  const best = withIp.find((x) => isManagementInterface(x.name)) ?? (withIp.length === 1 ? withIp[0] : undefined);
  return best?.ip;
}

const PORT_LABEL = { vlan: 'VLAN', speed: 'Speed', kind: 'Connector', module: 'Module', ip: 'IP', notes: 'Notes' } as const;
type PortField = keyof typeof PORT_LABEL;

function describePort(patch: Partial<Interface>): string {
  const parts = [
    patch.vlan !== undefined ? `VLAN ${patch.vlan}` : '',
    patch.speed ?? '',
    patch.kind ?? '',
    patch.module ? moduleName(patch) : '',
    patch.ip ?? '',
    patch.notes ? `“${patch.notes}”` : '',
  ].filter(Boolean);
  return parts.join(' · ');
}

export function planMerge(input: MergeInput): MergeChange[] {
  const { pasted, layerId, targets } = input;
  const byId = new Map(input.devices.map((d) => [d.id, d]));
  const changes: MergeChange[] = [];
  /** Pasted neighbour-device id → where its ports and links should land. */
  const landing = new Map<string, Landing>();

  interface Landing {
    id: string;
    name: string;
    /** Set when the device is new: links to it need that change. */
    needs?: string;
    ports: Map<string, Interface>;
    /** Ports that exist (or will, with the device) without help from a link. */
    known: Set<string>;
    trunks: Set<string>;
  }

  const taken = new Set<string>();
  for (const p of pasted.devices) {
    const target = targets.get(p.key) ?? 'new';
    if (target === 'skip') continue;
    const existing = byId.get(target);
    // One pasted device per design device, whatever was chosen (see matchDevices).
    if (existing && taken.has(target)) continue;
    taken.add(target);
    const trunks = new Set([...(p.facts?.ports.values() ?? [])].filter((x) => x.trunk).map((x) => x.key));
    const land = (l: Omit<Landing, 'trunks'>) => {
      if (p.seen) landing.set(p.seen.id, { ...l, trunks });
    };
    if (existing) land(planExisting(p, existing, changes));
    else {
      const made = planNew(p, layerId, changes);
      land(made);
    }
  }

  layoutNew(changes, input.devices);
  planVlans(input, changes);
  planLinks(input, landing, changes);
  return changes;
}

function planNew(p: PastedDevice, layerId: string, changes: MergeChange[]) {
  const f = p.facts;
  const model = p.seen?.model ?? f?.model?.value;
  const device = createDevice('generic', p.seen?.x ?? 0, p.seen?.y ?? 0, layerId, { name: p.name });
  if (p.seen) {
    Object.assign(device, p.seen, { id: device.id, name: p.name });
  }
  const mgmt = managementIpOf(p);
  if (mgmt) device.managementIp ??= mgmt.value;
  if (f?.vendor) device.vendor ??= f.vendor;
  if (f?.model) device.model = f.model.value;
  if (f?.serial) device.serial = f.serial.value;
  if (device.type === 'generic') device.type = guessType(p, model);
  const ports = new Map((device.interfaces ?? []).map((i) => [interfaceKey(i.name), i]));
  for (const v of portValues(f, device.managementIp)) {
    const have = ports.get(v.key);
    ports.set(v.key, have ? { ...have, ...v.patch } : createInterface(v.name, v.patch));
  }
  device.interfaces = [...ports.values()];
  const id = `new|${p.key}`;
  const n = device.interfaces.length;
  changes.push({
    id,
    group: 'new',
    section: device.name,
    label: 'New device',
    to: [
      defaultLabel(device),
      device.model,
      device.serial ? `serial ${device.serial}` : '',
      device.managementIp,
      n ? `${n} port${n === 1 ? '' : 's'}` : '',
    ]
      .filter(Boolean)
      .join(' · '),
    source: f ? sourcesOf(f) : undefined,
    ops: [{ t: 'addDevice', device }],
  });
  return { id: device.id, name: device.name, needs: id, ports, known: new Set(ports.keys()) };
}

const SOURCE_LABEL: Record<FactKind, string> = {
  status: 'show interfaces status',
  vlans: 'show vlan brief',
  'ip-brief': 'show ip interface brief',
  mac: 'show mac address-table',
  inventory: 'show inventory',
  version: 'show version',
  config: 'running-config',
};
const sourcesOf = (f: DeviceFacts) => [...f.kinds].map((k) => SOURCE_LABEL[k]).join(', ');
const defaultLabel = (d: Device) => (d.type === 'generic' ? '' : defaultDeviceName(d.type));

function guessType(p: PastedDevice, model: string | undefined): Device['type'] {
  const seen = p.seen && p.seen.type !== 'generic' ? p.seen.type : undefined;
  const guess = seen ?? guessDeviceType(p.name, model);
  if (guess !== 'generic') return guess;
  // It has switch ports in VLANs, so whatever it is called, it switches.
  const k = p.facts?.kinds;
  return k && (k.has('status') || k.has('vlans') || k.has('mac')) ? 'switch' : 'generic';
}

function planExisting(p: PastedDevice, d: Device, changes: MergeChange[]) {
  const f = p.facts;
  const section = d.name || p.name;
  const add = (
    verdict: Verdict,
    key: string,
    label: string,
    from: string | undefined,
    to: string,
    source: string | undefined,
    ops: MergeOp[],
  ) => {
    if (verdict === 'same') return;
    changes.push({
      id: `${p.key}|${key}`,
      group: verdict,
      section,
      label,
      ...(verdict === 'new' ? {} : { from: from ?? '' }),
      to,
      source,
      ops,
    });
  };
  const field = (key: 'name' | 'vendor' | 'model' | 'serial' | 'managementIp', label: string, verdict: Verdict, to: string, source?: string) =>
    add(verdict, key, label, d[key], to, source, [{ t: 'device', id: d.id, patch: { [key]: to } }]);
  const seenBy = 'neighbour output';

  if (p.name !== NAMELESS && !sameHost(p.name, d.name) && hostOf(p.name) !== hostOf(p.seen?.managementIp)) {
    field('name', 'Name', compareText(d.name, p.name, (v) => eq(v, defaultDeviceName(d.type))), p.name, f ? sourcesOf(f) : seenBy);
  }
  const model = f?.model ?? (p.seen?.model ? { value: p.seen.model, source: seenBy } : undefined);
  const type = guessType(p, model?.value);
  if (d.type === 'generic' && type !== 'generic') {
    add('changed', 'type', 'Type', defaultDeviceName('generic'), defaultDeviceName(type), undefined, [
      { t: 'device', id: d.id, patch: { type } },
    ]);
  }
  const vendor = f?.vendor ?? p.seen?.vendor;
  if (vendor) {
    // "Cisco Systems" and "Cisco" are one maker.
    const v = compareText(d.vendor, vendor);
    field('vendor', 'Vendor', d.vendor && d.vendor.toLowerCase().includes(vendor.toLowerCase()) ? 'same' : v, vendor, f ? f.model?.source : seenBy);
  }
  if (model) field('model', 'Model', compareText(d.model, model.value, (v) => model.value.toLowerCase().startsWith(v.trim().toLowerCase())), model.value, model.source);
  if (f?.serial) field('serial', 'Serial', compareText(d.serial, f.serial.value), f.serial.value, f.serial.source);

  // Which address counts as "management" is the user's call: a pasted one only fills a
  // blank, sharpens the same address, or (a neighbour's own report) raises a conflict.
  const mgmt = managementIpOf(p);
  if (mgmt) {
    const v = compareIp(d.managementIp, mgmt.value);
    const own = (f ? [...f.ports.values()] : []).some((x) => x.ip && hostOf(x.ip.value) === hostOf(d.managementIp));
    if (!(v === 'conflict' && (own || !p.seen?.managementIp))) field('managementIp', 'Management IP', v, mgmt.value, mgmt.source);
  }

  const ports = new Map<string, Interface>();
  // Front jacks first: a patch panel's rear twin has the same name.
  for (const i of d.interfaces ?? []) {
    const k = interfaceKey(i.name);
    if (k && (!ports.has(k) || (ports.get(k)!.side === 'rear' && i.side !== 'rear'))) ports.set(k, i);
  }
  const known = new Set(ports.keys());
  for (const v of portValues(f, d.managementIp ?? mgmt?.value)) {
    const have = ports.get(v.key);
    if (!have) {
      const iface = createInterface(v.name, v.patch);
      ports.set(v.key, { id: iface.id, name: iface.name });
      add('new', `port|${v.key}`, v.name, undefined, describePort(v.patch) || 'New port', v.source, [
        { t: 'addPort', deviceId: d.id, iface },
      ]);
      continue;
    }
    const fill: Partial<Interface> = {};
    for (const k of Object.keys(v.patch) as PortField[]) {
      const next = v.patch[k]!;
      const old = have[k];
      const verdict = comparePort(k, old, next);
      if (verdict === 'new') Object.assign(fill, { [k]: next });
      else {
        add(verdict, `port|${v.key}|${k}`, `${have.name} ${PORT_LABEL[k]}`, String(old), String(next), v.source, [
          { t: 'port', deviceId: d.id, ifaceId: have.id, patch: { [k]: next } },
        ]);
      }
    }
    if (Object.keys(fill).length) {
      add('new', `port|${v.key}`, have.name, undefined, describePort(fill), v.source, [
        { t: 'port', deviceId: d.id, ifaceId: have.id, patch: fill },
      ]);
    }
  }
  return { id: d.id, name: section, ports, known };
}

function comparePort(k: PortField, old: string | number | undefined, next: string | number): Verdict {
  if (old === undefined || String(old).trim() === '') return 'new';
  if (k === 'vlan') return old === next ? 'same' : 'conflict';
  const a = String(old);
  const b = String(next);
  if (k === 'ip') return compareIp(a, b);
  // What somebody wrote about a socket is often more exact than what the device says.
  if (k === 'kind') return ruleFor(bareConnector({ device: { type: 'switch' }, iface: { name: '', kind: a } }), bareConnector({ device: { type: 'switch' }, iface: { name: '', kind: b } })) === 'fits' || a.toLowerCase().startsWith(b.toLowerCase().slice(0, 3)) ? 'same' : 'conflict';
  if (k === 'speed') return (normalizeSpeed(a) ?? a.trim().toLowerCase()) === (normalizeSpeed(b) ?? b) ? 'same' : 'conflict';
  // A cut-off or shorter description says less than the one already there.
  return a.toLowerCase().startsWith(b.toLowerCase()) ? 'same' : compareText(a, b, (v) => b.toLowerCase().startsWith(v.trim().toLowerCase()));
}

/** Put new devices in a grid under the design, or at the top-left of an empty one. */
function layoutNew(changes: MergeChange[], existing: readonly Device[]): void {
  const added = changes.flatMap((c) => c.ops.flatMap((o) => (o.t === 'addDevice' ? [o.device] : [])));
  if (!added.length) return;
  let x0 = 80;
  let y0 = 80;
  if (existing.length) {
    x0 = Infinity;
    y0 = -Infinity;
    for (const d of existing) {
      x0 = Math.min(x0, d.x);
      y0 = Math.max(y0, d.y + d.height);
    }
    y0 += 90;
  }
  // Devices that spoke for themselves, then their neighbours, as the neighbour parser drew
  // them (it numbers its rows: speakers, neighbours, ARP-only hosts).
  const rows = [...new Set(added.map((d) => d.y))].sort((a, b) => a - b);
  let row = 0;
  for (const y of rows) {
    const line = added.filter((d) => d.y === y);
    line.forEach((d, i) => {
      d.x = Math.round(x0 + (i % COLS) * STEP);
      d.y = Math.round(y0 + (row + Math.floor(i / COLS)) * STEP);
    });
    row += Math.ceil(line.length / COLS);
  }
}

function planVlans({ pasted, vlans, targets }: MergeInput, changes: MergeChange[]): void {
  const named = new Map<number, { name: string; device: string }>();
  for (const p of pasted.devices) {
    if ((targets.get(p.key) ?? 'new') === 'skip') continue;
    for (const [id, name] of p.facts?.vlans ?? []) {
      const have = named.get(id);
      if (!have || (plainVlanName(have.name, id) && !plainVlanName(name, id))) named.set(id, { name, device: p.name });
    }
  }
  const existing = new Map(vlans.map((v) => [v.vlanId, v]));
  for (const [id, { name, device }] of [...named].sort((a, b) => a[0] - b[0])) {
    const have = existing.get(id);
    const base = { id: `vlan|${id}`, section: 'VLANs', source: device };
    if (!have) {
      const vlan = createVlan(id, plainVlanName(name, id) ? `VLAN ${id}` : name);
      changes.push({ ...base, group: 'new', label: `VLAN ${id}`, to: vlan.name, ops: [{ t: 'addVlan', vlan }] });
      continue;
    }
    if (plainVlanName(name, id)) continue;
    const verdict = plainVlanName(have.name, id) ? 'changed' : eq(have.name, name) ? 'same' : 'conflict';
    if (verdict === 'same') continue;
    changes.push({
      ...base,
      group: verdict,
      label: `VLAN ${id} name`,
      from: have.name,
      to: name,
      ops: [{ t: 'vlan', id: have.id, patch: { name } }],
    });
  }
}

type LinkEnd = { deviceId: string; ifaceId?: string; name?: string };

function planLinks(
  input: MergeInput,
  landing: Map<string, { id: string; name: string; needs?: string; ports: Map<string, Interface>; known: Set<string>; trunks: Set<string> }>,
  changes: MergeChange[],
): void {
  const byId = new Map(input.devices.map((d) => [d.id, d]));
  const byPair = new Map<string, Link[]>();
  const byPort = new Map<string, Link>();
  const pair = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  /** The port a link end names, whether by id or by typed label. */
  const portKey = (l: Link, end: 'source' | 'target'): string => {
    const ifaceId = end === 'source' ? l.sourceIfaceId : l.targetIfaceId;
    const label = end === 'source' ? l.sourceInterface : l.targetInterface;
    const d = byId.get(end === 'source' ? l.sourceId : l.targetId);
    return interfaceKey(d?.interfaces?.find((i) => i.id === ifaceId)?.name ?? label ?? '');
  };
  for (const l of input.links) {
    push(byPair, pair(l.sourceId, l.targetId), l);
    for (const end of ['source', 'target'] as const) {
      const k = portKey(l, end);
      if (k) byPort.set(`${end === 'source' ? l.sourceId : l.targetId}|${k}`, l);
    }
  }
  const nameOf = (id: string) => byId.get(id)?.name || 'another device';
  const seen = new Set<string>();
  const claimed = new Set<string>();

  for (const l of input.pasted.links) {
    const a = landing.get(l.sourceId);
    const b = landing.get(l.targetId);
    if (!a || !b || a.id === b.id) continue;
    const ka = interfaceKey(l.sourceInterface ?? '');
    const kb = interfaceKey(l.targetInterface ?? '');
    const id = `link|${[`${a.name}:${ka}`, `${b.name}:${kb}`].sort().join('|').toLowerCase()}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const existing = (byPair.get(pair(a.id, b.id)) ?? []).filter((x) => !claimed.has(x.id));
    // Reachability says nothing new about devices that are already linked.
    if (l.inferred && byPair.has(pair(a.id, b.id))) continue;

    const end = (side: typeof a, key: string, raw?: string): { end: LinkEnd; ops: MergeOp[] } => {
      if (!key || !raw) return { end: { deviceId: side.id }, ops: [] };
      let iface = side.ports.get(key);
      if (!iface) {
        iface = createInterface(raw);
        side.ports.set(key, iface);
      }
      return {
        end: { deviceId: side.id, ifaceId: iface.id, name: iface.name },
        ops: side.known.has(key) ? [] : [{ t: 'addPort', deviceId: side.id, iface: { id: iface.id, name: iface.name } }],
      };
    };
    const A = end(a, ka, l.sourceInterface);
    const B = end(b, kb, l.targetInterface);
    const trunk = a.trunks.has(ka) || b.trunks.has(kb);
    const needs = [a.needs, b.needs].filter((x): x is string => !!x);
    const text = (e: LinkEnd, name: string) => (e.name ? `${name} ${e.name}` : name);
    const label = `${text(A.end, a.name)} ↔ ${text(B.end, b.name)}`;
    const source = l.inferred ? 'ARP table' : 'neighbour output';

    // A link already drawn between the two, whose known ends don't contradict this one.
    const ends = (x: Link) => {
      const flip = x.sourceId === b.id;
      // An ARP link's "Vlan10" is where the host was seen, not a port to contradict.
      const key = (e: 'source' | 'target') => {
        const k = portKey(x, e);
        return x.inferred && isVirtualInterface(k) ? '' : k;
      };
      return { flip, xa: key(flip ? 'target' : 'source'), xb: key(flip ? 'source' : 'target') };
    };
    const fits = existing.filter((x) => {
      const { xa, xb } = ends(x);
      return (!xa || !ka || xa === ka) && (!xb || !kb || xb === kb);
    });
    const same = fits.find((x) => ends(x).xa === ka && ends(x).xb === kb) ?? fits.find((x) => ends(x).xa || ends(x).xb) ?? fits[0];
    if (same) {
      claimed.add(same.id);
      const { flip, xa, xb } = ends(same);
      const patch: Partial<Link> = {};
      const put = (e: LinkEnd, atSource: boolean) =>
        Object.assign(
          patch,
          atSource
            ? { sourceIfaceId: e.ifaceId, sourceInterface: e.name }
            : { targetIfaceId: e.ifaceId, targetInterface: e.name },
        );
      if (!xa && A.end.ifaceId) put(A.end, !flip);
      if (!xb && B.end.ifaceId) put(B.end, flip);
      const portsFilled = Object.keys(patch).length > 0;
      if (trunk && !same.mode) patch.mode = 'trunk';
      if (same.inferred && !l.inferred) patch.inferred = false;
      if (Object.keys(patch).length) {
        const what = [
          portsFilled ? 'ports filled in' : '',
          patch.mode ? 'trunk' : '',
          patch.inferred === false ? 'confirmed by neighbour output' : '',
        ].filter(Boolean);
        changes.push({
          id,
          group: 'new',
          section: 'Links',
          label,
          to: what.join(', '),
          source,
          ops: [...A.ops, ...B.ops, { t: 'link', id: same.id, patch }],
        });
      }
      continue;
    }

    // The port is drawn as going somewhere else: that is the user's to settle.
    const taken = l.inferred
      ? undefined
      : [ka && byPort.get(`${a.id}|${ka}`), kb && byPort.get(`${b.id}|${kb}`)].find((x): x is Link => !!x);
    const link = createLink(a.id, b.id, input.layerId, {
      ...(A.end.ifaceId ? { sourceIfaceId: A.end.ifaceId, sourceInterface: A.end.name } : {}),
      ...(B.end.ifaceId ? { targetIfaceId: B.end.ifaceId, targetInterface: B.end.name } : {}),
      ...(trunk ? { mode: 'trunk' as const } : {}),
      ...(l.inferred ? { inferred: true } : {}),
    });
    changes.push({
      id,
      group: taken ? 'conflict' : 'new',
      section: 'Links',
      label,
      ...(taken ? { from: `${nameOf(taken.sourceId)} ↔ ${nameOf(taken.targetId)}` } : {}),
      to: taken ? 'Add this link as well' : l.inferred ? 'Inferred link' : trunk ? 'Trunk link' : 'New link',
      source,
      ops: [...A.ops, ...B.ops, { t: 'addLink', link }],
      ...(needs.length ? { needs } : {}),
    });
  }
}

// ── Applying ────────────────────────────────────────────────────────────────────────────

/** The edits to make, one per object, ready for a single undoable transaction. */
export interface MergeEdits {
  /** What Undo calls it; "Import command output" unless given. */
  label?: string;
  objects?: CanvasObject[];
  devices: Device[];
  links: Link[];
  vlans: Vlan[];
  devicePatches: { id: string; patch: Partial<Device> }[];
  linkPatches: { id: string; patch: Partial<Link> }[];
  vlanPatches: { id: string; patch: Partial<Vlan> }[];
}

/** Drop changes whose prerequisites aren't ticked (a link to a device being left out). */
export function applicable(changes: readonly MergeChange[], ticked: (c: MergeChange) => boolean): MergeChange[] {
  const on = new Set(changes.filter(ticked).map((c) => c.id));
  return changes.filter((c) => on.has(c.id) && (c.needs ?? []).every((n) => on.has(n)));
}

export function compileMerge(changes: readonly MergeChange[], design: readonly Device[]): MergeEdits {
  const out: MergeEdits = { devices: [], links: [], vlans: [], devicePatches: [], linkPatches: [], vlanPatches: [] };
  const current = new Map(design.map((d) => [d.id, d]));
  const patches = new Map<string, Partial<Device>>();
  const added = new Map<string, Device>();
  const linkPatch = new Map<string, Partial<Link>>();
  const ops = changes.flatMap((c) => c.ops);
  // Full ports first, so a link's bare copy of the same port never wins.
  const isBare = (o: MergeOp) => o.t === 'addPort' && Object.keys(o.iface).length <= 2;
  for (const o of [...ops.filter((x) => !isBare(x)), ...ops.filter(isBare)]) {
    if (o.t === 'addDevice') {
      added.set(o.device.id, o.device);
      out.devices.push(o.device);
    } else if (o.t === 'addLink') out.links.push(o.link);
    else if (o.t === 'addVlan') out.vlans.push(o.vlan);
    else if (o.t === 'vlan') out.vlanPatches.push({ id: o.id, patch: o.patch });
    else if (o.t === 'link') linkPatch.set(o.id, { ...linkPatch.get(o.id), ...o.patch });
    else if (o.t === 'device') patches.set(o.id, { ...patches.get(o.id), ...o.patch });
    else {
      const d = current.get(o.deviceId);
      const patch = patches.get(o.deviceId) ?? {};
      const list = patch.interfaces ?? d?.interfaces ?? added.get(o.deviceId)?.interfaces ?? [];
      const next =
        o.t === 'port'
          ? list.map((i) => (i.id === o.ifaceId ? { ...i, ...o.patch } : i))
          : list.some((i) => i.id === o.iface.id)
            ? list
            : [...list, o.iface];
      const fresh = added.get(o.deviceId);
      if (fresh) fresh.interfaces = next;
      else patches.set(o.deviceId, { ...patch, interfaces: next });
    }
  }
  for (const [id, patch] of patches) if (current.has(id)) out.devicePatches.push({ id, patch });
  for (const [id, patch] of linkPatch) out.linkPatches.push({ id, patch });
  return out;
}
