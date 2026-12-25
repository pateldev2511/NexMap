/**
 * "Color by" — which devices and links belong together, seen by VLAN, subnet, site,
 * location, status or vendor. Pure: it reads what the design records and nothing else,
 * so a device with no evidence is ungrouped, and one in several groups is in all of them.
 *
 * Where membership comes from:
 *  - VLAN: the device's own port VLANs, the port or link it is patched into (portVlan.ts),
 *    the VLANs listed on its links, and the VLAN of the subnet its addresses are in.
 *  - Subnet: every IPv4 address on the device, matched to the most specific subnet.
 *  - Site / location: its place in the location tree, else its rack's, else the older
 *    free-text label. Site is the top of the tree; location is the exact place.
 *  - Status: absent means active, as everywhere else in the app.
 *  - Vendor: the vendor field, ignoring case.
 *  - Kind of cable: the medium of a link, else what its two ports take.
 *
 * A link is in a group when both its ends are. VLANs are the exception, because a link
 * records its own: that evidence wins, and is only inferred for a plain link to a device
 * that sits in exactly one VLAN.
 */
import { ipInCidr, parseCidr, parseIpv4, stripPrefix } from '@/lib/ipcidr';
import { CABLE_KINDS, kindBetween, kindName, parseCableKind } from './cableKind';
import { linkPorts } from './portFit';
import { indexLocations, locationChain, locationPath } from './location';
import { portVlans } from './portVlan';
import type { Device, Link, Location, Rack, RackCable, Subnet, Vlan } from './types';

export type ColourBy = 'vlan' | 'subnet' | 'site' | 'location' | 'status' | 'vendor' | 'cable';

export const COLOUR_BY: readonly { key: ColourBy; label: string; none: string; empty: string }[] = [
  { key: 'vlan', label: 'VLAN', none: 'No VLAN recorded', empty: 'Set VLANs on ports, links or subnets to see them here.' },
  { key: 'subnet', label: 'Subnet', none: 'Not in a subnet', empty: 'Add subnets in IP Plan and give devices an address to see them here.' },
  { key: 'site', label: 'Site', none: 'No site', empty: 'Place devices or their racks in Locations to see them here.' },
  { key: 'location', label: 'Location', none: 'No location', empty: 'Place devices or their racks in Locations to see them here.' },
  { key: 'status', label: 'Status', none: 'No status', empty: 'Add a device to see its status here.' },
  { key: 'vendor', label: 'Vendor', none: 'No vendor', empty: 'Fill in Vendor on your devices to see them here.' },
  { key: 'cable', label: 'Kind of cable', none: 'Not known', empty: 'Say which ports your connections use, and what those ports are, to see them here.' },
];

export const colourByInfo = (by: ColourBy) => COLOUR_BY.find((c) => c.key === by)!;

/**
 * Six hues that stay apart for the common colour-vision deficiencies, any two side by
 * side, stepped for a light and a dark background. Mirrored by --cb-0…5 in global.css
 * (a test keeps them in step); exports have no CSS, so they use these.
 */
export const GROUP_COLOURS = {
  light: ['#2a6fd6', '#dd9000', '#00916a', '#c03a1e', '#3ea6e0', '#c86fa6'],
  dark: ['#2b78c8', '#e8a81c', '#12a27a', '#d4521a', '#74c0f0', '#cf7fb4'],
} as const;
const HUES = GROUP_COLOURS.light.length;
/** Past six groups the hues come round again with a different line: solid, dashed, dotted. */
const LINES = 3;

/** The legend key for everything without a group. */
export const NO_GROUP = 'none';

/** How a group is drawn: a hue, and a line style that tells apart groups sharing one. */
export interface GroupStyle {
  hue: number;
  line: number;
}

export interface ColourGroup extends GroupStyle {
  key: string;
  label: string;
  /** A second name for the same thing: a VLAN's or subnet's name, a location's path. */
  detail?: string;
  devices: number;
  links: number;
}

export interface GroupMark extends GroupStyle {
  key: string;
  /** Written on the canvas, so a group never depends on its colour alone. */
  text: string;
}

/** The groups one device or link is in. Shared by identity between everything in the same ones. */
export interface GroupTag {
  id: string;
  marks: readonly GroupMark[];
  /** All of them in words, for tooltips and screen readers. */
  names: string;
}

export interface ColourView {
  by: ColourBy;
  groups: readonly ColourGroup[];
  devices: ReadonlyMap<string, GroupTag>;
  links: ReadonlyMap<string, GroupTag>;
  ungroupedDevices: number;
  /** Devices in more than one group, so the counts add up to more than the total. */
  multiDevices: number;
}

/** What a device or link with no group carries while a view is on. */
export const NO_TAG: GroupTag = { id: NO_GROUP, marks: [], names: '' };

export interface ColourInput {
  devices: readonly Device[];
  links: readonly Link[];
  vlans: readonly Vlan[];
  subnets: readonly Subnet[];
  locations: readonly Location[];
  racks: readonly Rack[];
  rackCables?: readonly RackCable[];
}

interface Found {
  key: string;
  label: string;
  detail?: string;
  /** Text on the canvas when it is the device's only group, and when space is shared. */
  text: string;
  short?: string;
  /** Position in the legend; ties go by label. */
  order: number;
  style?: GroupStyle;
}

const STATUS = [
  { key: 'planned', label: 'Planned', hue: 0 },
  { key: 'active', label: 'Active', hue: 2 },
  { key: 'maintenance', label: 'Maintenance', hue: 1 },
  { key: 'decommissioned', label: 'Decommissioned', hue: 3 },
] as const;

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const isVlanId = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 4094;

/** A range wider than this names a policy ("1-4094"), not a list of VLANs in use. */
const WIDE_RANGE = 16;

/** VLAN ids in a link's free text: "10, 20, 30-32". Wide ranges count only `known` VLANs. */
export function parseVlanList(raw: string | undefined, known: ReadonlySet<number> = new Set()): number[] {
  const out = new Set<number>();
  const parts = text(raw).slice(0, 500).replace(/\s*[-–]\s*/g, '-').split(/[,;/\s]+/);
  for (const part of parts) {
    const m = part.match(/^(?:vlans?)?(\d{1,4})(?:-(\d{1,4}))?$/i);
    if (!m) continue;
    const from = Number(m[1]);
    const to = m[2] ? Number(m[2]) : from;
    if (!isVlanId(from) || !isVlanId(to) || to < from) continue;
    if (to - from < WIDE_RANGE) for (let v = from; v <= to; v++) out.add(v);
    else for (const v of known) if (v >= from && v <= to) out.add(v);
  }
  return [...out].sort((a, b) => a - b);
}

/** Every IPv4 address on a device → the most specific subnet each is in. */
function subnetFinder(subnets: readonly Subnet[]) {
  const parsed = subnets
    .map((subnet) => ({ subnet, prefix: parseCidr(subnet.cidr)?.prefix ?? -1 }))
    .filter((s) => s.prefix >= 0)
    .sort((a, b) => b.prefix - a.prefix);
  return (d: Device): Subnet[] => {
    const out = new Set<Subnet>();
    for (const raw of [d.managementIp, ...(d.interfaces ?? []).map((i) => i.ip)]) {
      const ip = stripPrefix(text(raw));
      if (!ip || parseIpv4(ip) === null) continue;
      const hit = parsed.find((s) => ipInCidr(ip, s.subnet.cidr));
      if (hit) out.add(hit.subnet);
    }
    return [...out];
  };
}

type Membership = { devices: Map<string, string[]>; links: Map<string, string[]>; found: Map<string, Found> };

/** Links whose two ends share a group. */
function sharedLinks(links: readonly Link[], devices: ReadonlyMap<string, string[]>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const l of links) {
    const a = devices.get(l.sourceId);
    const b = devices.get(l.targetId);
    if (a && b) out.set(l.id, a.filter((k) => b.includes(k)));
  }
  return out;
}

function byVlan(input: ColourInput): Membership {
  const { devices, links, vlans, subnets, rackCables = [] } = input;
  const known = new Set(vlans.map((v) => v.vlanId).filter(isVlanId));
  const byId = new Map(devices.map((d) => [d.id, d]));
  const linksOf = new Map<string, Link[]>();
  const cablesOf = new Map<string, RackCable[]>();
  const add = <T>(m: Map<string, T[]>, k: string, v: T) => void (m.get(k) ?? m.set(k, []).get(k)!).push(v);
  for (const l of links) {
    add(linksOf, l.sourceId, l);
    if (l.targetId !== l.sourceId) add(linksOf, l.targetId, l);
  }
  for (const c of rackCables) {
    add(cablesOf, c.aEnd.deviceId, c);
    if (c.bEnd.deviceId !== c.aEnd.deviceId) add(cablesOf, c.bEnd.deviceId, c);
  }
  const listed = new Map(
    links.map((l) => [l.id, [...parseVlanList(l.vlan, known), ...parseVlanList(l.nativeVlan, known)]]),
  );
  const subnetsOf = subnetFinder(subnets);

  const deviceIds = new Map<string, Set<number>>();
  for (const d of devices) {
    const ids = new Set<number>();
    for (const i of d.interfaces ?? []) if (isVlanId(i.vlan)) ids.add(i.vlan);
    for (const s of subnetsOf(d)) if (isVlanId(s.vlanId)) ids.add(s.vlanId);
    const mine = linksOf.get(d.id) ?? [];
    const cables = cablesOf.get(d.id) ?? [];
    for (const l of mine) for (const v of listed.get(l.id)!) ids.add(v);
    // Only its neighbours matter, which keeps the whole pass linear in links.
    const near = [d];
    for (const l of mine) near.push(byId.get(l.sourceId) ?? d, byId.get(l.targetId) ?? d);
    for (const c of cables) near.push(byId.get(c.aEnd.deviceId) ?? d, byId.get(c.bEnd.deviceId) ?? d);
    for (const p of portVlans(d.id, near, mine, cables)) if (isVlanId(p.vlan)) ids.add(p.vlan);
    deviceIds.set(d.id, ids);
  }

  const linkIds = new Map<string, number[]>();
  for (const l of links) {
    const ids = new Set(listed.get(l.id));
    const trunk = l.mode === 'trunk';
    if (!trunk) {
      for (const [dev, iface] of [[l.sourceId, l.sourceIfaceId], [l.targetId, l.targetIfaceId]] as const) {
        const v = iface ? byId.get(dev)?.interfaces?.find((i) => i.id === iface)?.vlan : undefined;
        if (isVlanId(v)) ids.add(v);
      }
    }
    if (ids.size === 0 && !trunk) {
      const a = deviceIds.get(l.sourceId);
      const b = deviceIds.get(l.targetId);
      const [only, other] = a?.size === 1 ? [a, b] : [b, a];
      if (only?.size === 1) for (const v of only) if (other?.has(v)) ids.add(v);
    }
    linkIds.set(l.id, [...ids]);
  }

  const names = new Map(vlans.map((v) => [v.vlanId, text(v.name)]));
  const found = new Map<string, Found>();
  const keys = (ids: Iterable<number>) =>
    [...ids].sort((a, b) => a - b).map((v) => {
      const key = `vlan:${v}`;
      if (!found.has(key))
        found.set(key, {
          key,
          label: `VLAN ${v}`,
          detail: names.get(v) || undefined,
          text: `VLAN ${v}`,
          short: String(v),
          order: v,
        });
      return key;
    });
  return {
    devices: new Map([...deviceIds].map(([id, ids]) => [id, keys(ids)])),
    links: new Map([...linkIds].map(([id, ids]) => [id, keys(ids)])),
    found,
  };
}

/** The other views: each device's groups, then links by what both ends share. */
function byDevice(input: ColourInput, groupsOf: (d: Device) => Found[]): Membership {
  const found = new Map<string, Found>();
  const devices = new Map<string, string[]>();
  for (const d of input.devices) {
    const groups = groupsOf(d);
    for (const g of groups) if (!found.has(g.key)) found.set(g.key, g);
    devices.set(d.id, groups.map((g) => g.key));
  }
  return { devices, links: sharedLinks(input.links, devices), found };
}

/** Which place of a chain (root first) a device is counted under. */
export type PlacePick = 'top' | 'own' | ((chain: readonly Location[]) => Location | undefined);

export function placeFinder(input: Pick<ColourInput, 'locations' | 'racks'>, pick: PlacePick): (d: Device) => Found[] {
  const top = pick === 'top';
  const byId = indexLocations(input.locations);
  const racks = new Map(input.racks.map((r) => [r.id, r]));
  // Older free-text labels join the tree's group of the same name when there is exactly one.
  const byName = new Map<string, Location | null>();
  for (const l of input.locations) {
    if (top && l.parentId != null && byId.has(l.parentId)) continue;
    const k = text(l.name).toLowerCase();
    byName.set(k, byName.has(k) ? null : l);
  }
  const ofNode = (l: Location): Found => {
    const path = locationPath(input.locations, l.id, byId);
    const label = text(l.name) || path || 'Unnamed';
    return {
      key: `loc:${l.id}`,
      label,
      detail: path && path !== label ? path : undefined,
      text: label,
      order: 0,
    };
  };
  const ofText = (raw: unknown): Found | null => {
    const label = text(raw);
    if (!label) return null;
    const node = byName.get(label.toLowerCase());
    // A colour of its own for the place named; the one it is counted under for anything else.
    if (node) return typeof pick === 'function' ? ofId(node.id) : ofNode(node);
    return { key: `text:${label.toLowerCase()}`, label, text: label, order: 0 };
  };
  const cache = new Map<string, Found | null>();
  const ofId = (id: string | undefined): Found | null => {
    if (!id) return null;
    if (!cache.has(id)) {
      const { chain } = locationChain(input.locations, id, byId);
      const node = top ? chain[0] : pick === 'own' ? chain[chain.length - 1] : pick(chain);
      cache.set(id, node ? ofNode(node) : null);
    }
    return cache.get(id)!;
  };
  return (d) => {
    const rack = d.rackId ? racks.get(d.rackId) : undefined;
    const g = ofId(d.locationId) ?? ofId(rack?.locationId) ?? ofText(d.location) ?? ofText(rack?.site);
    return g ? [g] : [];
  };
}

/** What each connection is made of, going by the ports it names. Devices are in no group. */
function byCable(input: ColourInput): Membership {
  const deviceById = new Map(input.devices.map((d) => [d.id, d]));
  const found = new Map<string, Found>();
  const links = new Map<string, string[]>();
  for (const l of input.links) {
    const ends = linkPorts((id) => deviceById.get(id), l);
    const kind = parseCableKind(l.linkType ?? '') ?? (ends ? kindBetween(...ends) : undefined);
    if (!kind) continue;
    const key = `cable:${kind}`;
    const label = kindName(kind);
    if (!found.has(key)) found.set(key, { key, label, text: label, order: CABLE_KINDS.indexOf(kind) });
    links.set(l.id, [key]);
  }
  return { found, devices: new Map(), links };
}

function membership(input: ColourInput, by: ColourBy): Membership {
  switch (by) {
    case 'cable':
      return byCable(input);
    case 'vlan':
      return byVlan(input);
    case 'subnet': {
      const subnetsOf = subnetFinder(input.subnets);
      return byDevice(input, (d) =>
        subnetsOf(d).map((s) => ({
          key: `subnet:${s.id}`,
          label: s.cidr,
          detail: text(s.name) || undefined,
          text: s.cidr,
          order: parseCidr(s.cidr)?.network ?? 0,
        })),
      );
    }
    case 'site':
    case 'location':
      return byDevice(input, placeFinder(input, by === 'site' ? 'top' : 'own'));
    case 'status':
      return byDevice(input, (d) => {
        const s = STATUS.find((x) => x.key === d.status) ?? STATUS[1];
        return [
          { key: `status:${s.key}`, label: s.label, text: s.label, order: STATUS.indexOf(s), style: { hue: s.hue, line: 0 } },
        ];
      });
    case 'vendor':
      return byDevice(input, (d) => {
        const v = text(d.vendor);
        return v ? [{ key: `vendor:${v.toLowerCase()}`, label: v, text: v, order: 0 }] : [];
      });
  }
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * Give each group a style. Its key picks a preferred hue, so removing one group leaves the
 * others alone; a taken hue moves on to the next free one, and once all are used the next
 * line style starts. Anything styled before keeps its style.
 */
export function assignStyles(
  keys: readonly string[],
  before: ReadonlyMap<string, GroupStyle> = new Map(),
): Map<string, GroupStyle> {
  const out = new Map<string, GroupStyle>();
  const used = new Array<number>(HUES * LINES).fill(0);
  for (const k of keys) {
    const s = before.get(k);
    if (!s) continue;
    out.set(k, s);
    used[s.line * HUES + s.hue]!++;
  }
  for (const k of keys) {
    if (out.has(k)) continue;
    const least = Math.min(...used);
    const start = hash(k) % HUES;
    for (let line = 0; line < LINES; line++) {
      const step = Array.from({ length: HUES }, (_, i) => (start + i) % HUES).find(
        (hue) => used[line * HUES + hue] === least,
      );
      if (step === undefined) continue;
      used[line * HUES + step]!++;
      out.set(k, { hue: step, line });
      break;
    }
  }
  return out;
}

const sameMap = <V>(a: ReadonlyMap<string, V>, b: ReadonlyMap<string, V>) => {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) if (b.get(k) !== v) return false;
  return true;
};

/**
 * Work out a view. Pass the previous one to keep its colors and, wherever nothing
 * changed, its very objects — the canvas is memoized on them.
 */
export function computeColourView(input: ColourInput, by: ColourBy, prev?: ColourView | null): ColourView {
  const last = prev?.by === by ? prev : null;
  const m = membership(input, by);
  const before = new Map<string, GroupStyle>(last?.groups.map((g) => [g.key, { hue: g.hue, line: g.line }]));
  for (const f of m.found.values()) if (f.style) before.set(f.key, f.style);
  const styles = assignStyles([...m.found.keys()], before);

  const deviceCount = new Map<string, number>();
  const linkCount = new Map<string, number>();
  const tags = new Map<string, GroupTag>();
  if (last) for (const t of [...last.devices.values(), ...last.links.values()]) tags.set(t.id, t);
  const tagAll = (members: ReadonlyMap<string, string[]>, count: Map<string, number>) => {
    const out = new Map<string, GroupTag>();
    for (const [id, keys] of members) {
      if (keys.length === 0) continue;
      for (const k of keys) count.set(k, (count.get(k) ?? 0) + 1);
      const marks = keys.map((k): GroupMark => {
        const f = m.found.get(k)!;
        return { key: k, ...styles.get(k)!, text: keys.length === 1 ? clip(f.text, 18) : clip(f.short ?? f.text, 14) };
      });
      const names = keys
        .map((k) => m.found.get(k)!)
        .map((f) => (f.detail && by !== 'location' ? `${f.label} ${f.detail}` : f.label))
        .join(', ');
      const tagId = JSON.stringify([names, marks.map((k) => [k.key, k.hue, k.line, k.text])]);
      let tag = tags.get(tagId);
      if (!tag) tags.set(tagId, (tag = { id: tagId, marks, names }));
      out.set(id, tag);
    }
    return out;
  };
  const devices = tagAll(m.devices, deviceCount);
  const links = tagAll(m.links, linkCount);
  const groups = [...m.found.values()]
    .sort((a, b) => a.order - b.order || collator.compare(a.label, b.label) || (a.key < b.key ? -1 : 1))
    .map(
      (f): ColourGroup => ({
        key: f.key,
        label: f.label,
        ...(f.detail ? { detail: f.detail } : {}),
        ...styles.get(f.key)!,
        devices: deviceCount.get(f.key) ?? 0,
        links: linkCount.get(f.key) ?? 0,
      }),
    );
  const view: ColourView = {
    by,
    groups,
    devices: last && sameMap(last.devices, devices) ? last.devices : devices,
    links: last && sameMap(last.links, links) ? last.links : links,
    ungroupedDevices: input.devices.length - devices.size,
    multiDevices: [...devices.values()].filter((t) => t.marks.length > 1).length,
  };
  return last &&
    last.devices === view.devices &&
    last.links === view.links &&
    last.ungroupedDevices === view.ungroupedDevices &&
    JSON.stringify(last.groups) === JSON.stringify(view.groups)
    ? last
    : view;
}

/** The devices and links in any of `keys` (NO_GROUP = the ungrouped). */
export function membersOf(
  view: ColourView,
  keys: ReadonlySet<string>,
  deviceIds: Iterable<string>,
  linkIds: Iterable<string>,
): { devices: Set<string>; links: Set<string> } {
  const pick = (ids: Iterable<string>, tags: ReadonlyMap<string, GroupTag>) => {
    const out = new Set<string>();
    for (const id of ids) {
      const t = tags.get(id);
      if (t ? t.marks.some((mk) => keys.has(mk.key)) : keys.has(NO_GROUP)) out.add(id);
    }
    return out;
  };
  return { devices: pick(deviceIds, view.devices), links: pick(linkIds, view.links) };
}

/** The same view cut down to the devices and links being exported, with their counts. */
export function scopeColourView(
  view: ColourView,
  devices: readonly Pick<Device, 'id'>[],
  links: readonly Pick<Link, 'id'>[],
): ColourView {
  const cut = (ids: readonly { id: string }[], tags: ReadonlyMap<string, GroupTag>) => {
    const out = new Map<string, GroupTag>();
    for (const { id } of ids) {
      const t = tags.get(id);
      if (t) out.set(id, t);
    }
    return out;
  };
  const d = cut(devices, view.devices);
  const l = cut(links, view.links);
  const tally = (tags: Map<string, GroupTag>) => {
    const n = new Map<string, number>();
    for (const t of tags.values()) for (const mk of t.marks) n.set(mk.key, (n.get(mk.key) ?? 0) + 1);
    return n;
  };
  const dn = tally(d);
  const ln = tally(l);
  return {
    by: view.by,
    groups: view.groups
      .map((g) => ({ ...g, devices: dn.get(g.key) ?? 0, links: ln.get(g.key) ?? 0 }))
      .filter((g) => g.devices + g.links > 0),
    devices: d,
    links: l,
    ungroupedDevices: devices.length - d.size,
    multiDevices: [...d.values()].filter((t) => t.marks.length > 1).length,
  };
}
