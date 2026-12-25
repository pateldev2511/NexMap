/**
 * A copy of a design that is safe to show an outsider: the same shape, none of the identity.
 *
 * Built by ALLOW-list. The result is assembled from fields known to be harmless; anything else
 * in the document — a field added next year, free text, `extra` — is simply never copied. Ids
 * are replaced too, so the copy can't be matched to the original.
 *
 * Addresses stay consistent: whatever shared a subnet still does, gateways still match, and
 * duplicates are still duplicates, so the copy validates like the original. Each address bit
 * after the class prefix is flipped or not at random per distinct prefix (the Crypto-PAn idea,
 * with real randomness instead of a key), so nothing in the copy leads back.
 */
import { canonicalIp, parseIpv4, parseIpv6 } from '@/lib/ipcidr';
import { familyOf } from './cableKind';
import { findModule } from './modules';
import { PART_LABEL } from './parts';
import { createEmptyDocument, defaultDeviceName } from './schema';
import type { CanvasObject, Device, DevicePart, Interface, Link, NexMapDocument, Rack } from './types';

export interface RedactOptions {
  /** Makers and models. They say what the gear is, but also which bugs it has. */
  hideHardware: boolean;
}

export interface Redaction {
  doc: NexMapDocument;
  /** New device names by old id, for showing what became what. */
  names: Map<string, string>;
  /** Pictures and notes left out. */
  dropped: { notes: number; images: number; rules: number };
}

type Bits = () => number;
const randomBits: Bits = () => crypto.getRandomValues(new Uint8Array(1))[0]! & 1;

/** Consistent replacement of addresses that keeps every "is inside" relation. */
export function addressMapper(random: Bits = randomBits) {
  const flips = new Map<string, number>();
  const flip = (prefix: string) => flips.get(prefix) ?? (flips.set(prefix, random()), flips.get(prefix)!);

  const v4 = (ip: number, keepBits: number): number => {
    let out = 0;
    let prefix = '4:';
    for (let i = 0; i < 32; i++) {
      const bit = (ip >>> (31 - i)) & 1;
      // The last octet stays: ".1" is worth reading, and says nothing on its own.
      const mapped = i < keepBits || i >= 24 ? bit : bit ^ flip(prefix);
      out = ((out << 1) | mapped) >>> 0;
      prefix += bit;
    }
    return out;
  };
  const kept4 = (ip: number): number => {
    const [a, b] = [ip >>> 24, (ip >>> 16) & 255];
    if (a === 10) return 8;
    if (a === 172 && b >= 16 && b < 32) return 12;
    if ((a === 192 && b === 168) || (a === 169 && b === 254)) return 16;
    if (a === 100 && b >= 64 && b < 128) return 10;
    if (a === 0 || a === 127 || a >= 224) return 32; // special: means the same everywhere
    return 0;
  };
  /** Public first octets get a new one each, never a special range. */
  const octets = new Map<number, number>();
  const publicOctet = (a: number): number => {
    if (!octets.has(a)) {
      const free = Array.from({ length: 223 }, (_, i) => i + 1).filter(
        (o) => ![10, 100, 127, 169, 172, 192].includes(o) && ![...octets.values()].includes(o),
      );
      let n = 0;
      for (let i = 0; i < 16; i++) n = n * 2 + random();
      octets.set(a, free.length ? free[n % free.length]! : a);
    }
    return octets.get(a)!;
  };
  const text4 = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
  const map4 = (ip: number): number => {
    const keep = kept4(ip);
    if (keep) return v4(ip, keep);
    return ((publicOctet(ip >>> 24) << 24) | (v4(ip, 8) & 0xffffff)) >>> 0;
  };
  const map6 = (h: number[]): number[] => {
    if ((h[0]! & 0xffc0) === 0xfe80 || h.every((x) => x === 0) || (h.slice(0, 7).every((x) => x === 0) && h[7] === 1)) {
      if (h[4] === 0 && h[5] === 0 && h[6] === 0) return h; // fe80::1 and friends
    }
    const local = (h[0]! & 0xfe00) === 0xfc00 || (h[0]! & 0xffc0) === 0xfe80;
    const from = local ? 16 : 0;
    // A hardware address hides in the lower half (EUI-64); a short hand-set one doesn't.
    const until = h[4] === 0 && h[5] === 0 && h[6] === 0 ? 64 : 128;
    const out = [...h];
    let prefix = '6:';
    for (let i = 0; i < 128; i++) {
      const at = i >> 4;
      const bit = (h[at]! >> (15 - (i & 15))) & 1;
      if (i >= from && i < until && flip(prefix)) out[at]! ^= 1 << (15 - (i & 15));
      prefix += bit;
    }
    if (!local) {
      out[0] = 0x2001; // the documentation range, 2001:db8::/32
      out[1] = 0x0db8;
    }
    return out;
  };

  /** An address, address/prefix or CIDR. Null when it is none of them. */
  return (raw: unknown): string | null => {
    if (typeof raw !== 'string') return null;
    const [ip = '', len, more] = raw.trim().split('/');
    if (more !== undefined || (len !== undefined && !/^\d{1,3}$/.test(len))) return null;
    const suffix = len === undefined ? '' : `/${len}`;
    const n4 = parseIpv4(ip);
    if (n4 !== null) {
      const bits = len === undefined ? 32 : Number(len);
      if (bits > 32) return null;
      if (bits < 8 && len !== undefined) return ip === '0.0.0.0' ? `0.0.0.0${suffix}` : `10.0.0.0${suffix}`;
      const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
      const isNetwork = len !== undefined && (n4 & ~mask) >>> 0 === 0;
      const mapped = map4(n4);
      return text4(isNetwork ? (mapped & mask) >>> 0 : mapped) + suffix;
    }
    const n6 = parseIpv6(ip);
    if (n6) {
      const bits = len === undefined ? 128 : Number(len);
      if (bits > 128) return null;
      const zeroFrom = (h: number[]) => h.map((x, i) => (i * 16 >= bits ? 0 : (i + 1) * 16 <= bits ? x : x & (0xffff << (16 - (bits - i * 16))) & 0xffff));
      const isNetwork = len !== undefined && zeroFrom(n6).every((x, i) => x === n6[i]);
      const mapped = map6(n6);
      return canonicalIp((isNetwork ? zeroFrom(mapped) : mapped).map((x) => x.toString(16)).join(':')) + suffix;
    }
    return null;
  };
}

/** Port names that describe hardware ("Gi1/0/24"), not a place or a customer. */
const PORT_NAME =
  /^(?:gi|ge|gigabitethernet|te|xe|tengigabitethernet|tengige|twe|twentyfivegige|fo|fortygigabitethernet|hu|hundredgige|et|eth|ethernet|en|ens|eno|enp|enp\d+s|em|fa|fastethernet|fe|sfp|sfp\+|sfpplus|qsfp|combo|port|p|lan|wan|mgmt|management|ma|console|con|aux|usb|lo|loopback|vlan|po|port-channel|ae|bond|bridge|ether|outlet|psu|in|out|front|rear|f|r)?[-\s]?\d{0,4}(?:[/.:]\d{1,4}){0,4}$/i;
const portName = (name: unknown, i: number): string =>
  typeof name === 'string' && name.trim() && PORT_NAME.test(name.trim()) ? name.trim() : `port ${i + 1}`;

const SPEED = /^\d{1,4}(?:\.\d)?\s?(?:x\s?\d{1,4}\s?)?[KMGT](?:b|bps|bit\/s|bE|BASE-\w{1,5}|E)?$/i;
const MEDIA = /^(?:ethernet|copper|fib(?:er|re)|wi-?fi|wireless|dac|aoc|rj-?45|cat ?\d\w?|sfp\+?|sfp28|qsfp\+?|qsfp28|lc|sc|om[1-5]|os[12]|smf|mmf|serial|vpn|tunnel|power|console|usb|coax|dsl|lte|5g|satellite)$/i;
const VLANS = /^[\d\s,;-]{1,200}$/;
const CHANNEL = /^(?:po|port-channel|ae|bond|lag|eth-trunk)?\s?-?\d{1,4}$/i;
const COLOR = /^#[0-9a-f]{3,8}$/i;

const match = (v: unknown, re: RegExp): string | undefined => (typeof v === 'string' && re.test(v.trim()) ? v.trim() : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const bool = (v: unknown): true | undefined => (v === true ? true : undefined);
const oneOf = <const T extends string | number>(v: unknown, all: readonly T[]): T | undefined => all.find((x) => x === v);
const words = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 80) : undefined);

/** Leave out what is undefined, so the copy has no empty fields either. */
function clean<T extends object>(o: T): T {
  for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k];
  return o;
}

export function redactDocument(doc: NexMapDocument, options: RedactOptions, now: string, random?: Bits): Redaction {
  const address = addressMapper(random);
  const ids = new Map<string, string>();
  const newId = (id: string, kind: string) => ids.get(id) ?? (ids.set(id, `${kind}${ids.size + 1}`), ids.get(id)!);
  const known = (id: unknown): string | undefined => (typeof id === 'string' ? ids.get(id) : undefined);
  const out = createEmptyDocument(now);
  out.project.name = 'Network design';

  out.layers = doc.layers.map((l, i) => ({
    id: newId(l.id, 'layer'),
    name: `Layer ${i + 1}`,
    visible: l.visible !== false,
    locked: l.locked === true,
    order: num(l.order) ?? i,
  }));
  const layerOf = (id: unknown) => known(id) ?? out.layers[0]!.id;
  for (const r of doc.racks) newId(r.id, 'rack');
  for (const l of doc.locations) newId(l.id, 'place');
  for (const d of doc.devices) {
    newId(d.id, 'dev');
    for (const i of d.interfaces ?? []) newId(i.id, 'if');
  }

  const counts = new Map<string, number>();
  const nth = (word: string) => {
    counts.set(word, (counts.get(word) ?? 0) + 1);
    return `${word} ${counts.get(word)}`;
  };
  const kinds = { site: 'Site', building: 'Building', floor: 'Floor', room: 'Room', row: 'Row' } as const;
  out.locations = doc.locations.map((l) => {
    const kind = oneOf(l.kind, ['site', 'building', 'floor', 'room', 'row']) ?? 'room';
    return clean({ id: known(l.id)!, name: nth(kinds[kind]), kind, parentId: known(l.parentId) });
  });
  out.racks = doc.racks.map((r): Rack =>
    clean({
      id: known(r.id)!,
      name: nth('Rack'),
      ruHeight: num(r.ruHeight) ?? 42,
      locationId: known(r.locationId),
      postType: oneOf(r.postType, ['two-post', 'four-post', 'wall']),
      // It says how the rack is built (an open frame, a bracket). Only an id of NexMap's own goes along.
      presetId: match(r.presetId, /^(std|open|wide|wall|wall-open|bracket)-\d{1,4}u(-deep)?$/),
      portsFace: oneOf(r.portsFace, ['down', 'left', 'right']),
      widthIn: oneOf(r.widthIn, [19, 23]),
      maxWatts: num(r.maxWatts),
      maxWeightKg: num(r.maxWeightKg),
      depthMm: num(r.depthMm),
      order: num(r.order),
      hideFaceplateText: bool(r.hideFaceplateText),
    }),
  );

  const names = new Map<string, string>();
  const groups = new Map<string, string>();
  const groupOf = (g: unknown) =>
    typeof g === 'string' && g ? (groups.get(g) ?? (groups.set(g, `group${groups.size + 1}`), groups.get(g)!)) : undefined;
  out.devices = doc.devices.map((d): Device => {
    const label: unknown = defaultDeviceName(d.type); // a type from a file may be anything
    const name = nth(typeof label === 'string' ? label : 'Device');
    names.set(d.id, name);
    const partIds = new Map((d.parts ?? []).map((p, n) => [p.id, `part-${n + 1}`]));
    return clean({
      id: known(d.id)!,
      kind: 'device' as const,
      type: typeof label === 'string' ? d.type : ('generic' as const),
      name,
      x: num(d.x) ?? 0,
      y: num(d.y) ?? 0,
      width: num(d.width) ?? 56,
      height: num(d.height) ?? 40,
      layerId: layerOf(d.layerId),
      vendor: options.hideHardware ? undefined : words(d.vendor),
      model: options.hideHardware ? undefined : words(d.model),
      managementIp: address(d.managementIp) ?? undefined,
      locationId: known(d.locationId),
      iconScale: num(d.iconScale),
      labelHeight: num(d.labelHeight),
      rackId: known(d.rackId),
      ru: num(d.ru),
      ruSpan: num(d.ruSpan),
      mount: oneOf(d.mount, ['rack', 'rail']),
      side: oneOf(d.side, ['front', 'rear']),
      bay: oneOf(d.bay, ['full', 'left', 'right']),
      watts: num(d.watts),
      weightKg: num(d.weightKg),
      depthMm: num(d.depthMm),
      rackAccessory: oneOf(d.rackAccessory, ['cable-manager', 'none']),
      topologyRole: oneOf(d.topologyRole, ['logical', 'physical-only', 'both']),
      airflow: oneOf(d.airflow, ['front-to-rear', 'rear-to-front', 'side']),
      powerFeed: oneOf(d.powerFeed, ['A', 'B', 'AB']),
      ratedAmps: num(d.ratedAmps),
      ratedVolts: num(d.ratedVolts),
      ratedPhases: oneOf(d.ratedPhases, [1, 3]),
      ratedWatts: num(d.ratedWatts),
      status: oneOf(d.status, ['planned', 'active', 'maintenance', 'decommissioned']),
      z: num(d.z),
      groupId: groupOf(d.groupId),
      redundancy: oneOf(d.redundancy, ['none', 'n+1', 'n+n']),
      parts: d.parts?.map((p, n): DevicePart =>
        clean({
          id: partIds.get(p.id)!,
          kind: p.kind in PART_LABEL ? p.kind : 'ports',
          name: `${PART_LABEL[p.kind] ?? 'Part'} ${n + 1}`,
          side: oneOf(p.side, ['front', 'rear']),
          x: num(p.x),
          y: num(p.y),
          rows: num(p.rows),
          watts: num(p.watts),
          feed: oneOf(p.feed, ['A', 'B']),
          hotSwap: bool(p.hotSwap),
        }),
      ),
      interfaces: (d.interfaces ?? []).map((i, n): Interface =>
        clean({
          id: known(i.id)!,
          name: portName(i.name, n),
          kind: match(i.kind, MEDIA),
          speed: match(i.speed, SPEED),
          vlan: num(i.vlan),
          side: oneOf(i.side, ['front', 'rear']),
          throughTo: known(i.throughTo),
          module: findModule(i.module)?.key,
          partId: i.partId && partIds.get(i.partId),
          ip: address(i.ip) ?? undefined,
        }),
      ),
    });
  });

  const portLabel = (label: unknown) => (typeof label === 'string' && label.trim() ? portName(label, 0) : undefined);
  out.links = doc.links
    .filter((l) => known(l.sourceId) && known(l.targetId))
    .map((l): Link =>
      clean({
        id: newId(l.id, 'link'),
        kind: 'link' as const,
        sourceId: known(l.sourceId)!,
        targetId: known(l.targetId)!,
        sourceIfaceId: known(l.sourceIfaceId),
        targetIfaceId: known(l.targetIfaceId),
        sourceInterface: portLabel(l.sourceInterface),
        targetInterface: portLabel(l.targetInterface),
        linkType: match(l.linkType, MEDIA),
        bandwidth: match(l.bandwidth, SPEED),
        mode: oneOf(l.mode, ['access', 'trunk']),
        inferred: bool(l.inferred),
        layerId: layerOf(l.layerId),
        waypoints: l.waypoints?.map((p) => ({ x: num(p.x) ?? 0, y: num(p.y) ?? 0 })),
        arrow: oneOf(l.arrow, ['none', 'end', 'both']),
        style: oneOf(l.style, ['solid', 'dashed']),
        color: match(l.color, COLOR),
        width: num(l.width),
        routing: oneOf(l.routing, ['straight', 'orthogonal', 'curved']),
        splitVlans: bool(l.splitVlans),
        labelAt: num(l.labelAt),
        vlan: match(l.vlan, VLANS),
        nativeVlan: match(l.nativeVlan, VLANS),
        lacp: match(l.lacp, CHANNEL),
        asIs: bool(l.asIs),
      }),
    );

  out.vlans = doc.vlans.map((v) => clean({ id: newId(v.id, 'vlan'), vlanId: num(v.vlanId) ?? 0, name: '', color: match(v.color, COLOR) }));
  out.subnets = doc.subnets.flatMap((s) => {
    const cidr = address(s.cidr);
    return cidr ? [clean({ id: newId(s.id, 'net'), cidr, gateway: address(s.gateway) ?? undefined, vlanId: num(s.vlanId) })] : [];
  });
  out.rackCables = doc.rackCables.flatMap((c) => {
    const end = (e: { deviceId: string; ifaceId: string }) => {
      const [deviceId, ifaceId] = [known(e.deviceId), known(e.ifaceId)];
      return deviceId && ifaceId ? { deviceId, ifaceId } : null;
    };
    const [aEnd, bEnd] = [end(c.aEnd), end(c.bEnd)];
    return aEnd && bEnd ? [clean({ id: newId(c.id, 'cable'), aEnd, bEnd, color: match(c.color, COLOR) ?? '#64748b', lengthFt: num(c.lengthFt), kind: familyOf(c.kind) === 'unknown' ? undefined : c.kind, asIs: bool(c.asIs) })] : [];
  });
  out.views = doc.views.map((v, i) => clean({
    id: newId(v.id, 'view'),
    name: `View ${i + 1}`,
    hiddenLayers: v.hiddenLayers.flatMap((l) => known(l) ?? []),
    projection: oneOf(v.projection, ['flat', 'iso', 'blueprint']),
    hideRackOnly: bool(v.hideRackOnly),
  }));

  const dropped = { notes: 0, images: 0, rules: doc.invariants.length + doc.customRules.length };
  out.objects = doc.objects.flatMap((o): CanvasObject[] => {
    if (o.kind === 'text') dropped.notes++;
    else if (o.kind === 'image') dropped.images++;
    if (o.kind !== 'shape') return [];
    return [
      clean({
        id: newId(o.id, 'zone'),
        kind: 'shape' as const,
        shape: oneOf(o.shape, ['rect', 'ellipse']) ?? 'rect',
        x: num(o.x) ?? 0,
        y: num(o.y) ?? 0,
        width: num(o.width) ?? 100,
        height: num(o.height) ?? 100,
        layerId: layerOf(o.layerId),
        z: num(o.z),
        groupId: groupOf(o.groupId),
        label: o.label ? nth('Zone') : undefined,
        fill: match(o.fill, COLOR),
        stroke: match(o.stroke, COLOR),
      }),
    ];
  });
  return { doc: out, names, dropped };
}
