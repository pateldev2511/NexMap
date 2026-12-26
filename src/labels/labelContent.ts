/**
 * What each label says, from the design: one label per cable end, per device, or per
 * patch-panel port. Pure. Everything printed is something the model holds; a cable with no
 * label simply has no heading rather than an invented number.
 */
import { cableFacts, cableWords } from '@/model/cableKind';
import { locationPath } from '@/model/location';
import { safeColor } from '@/model/schema';
import type { Device, Interface, Location, Rack, RackCable, RackCableEnd } from '@/model/types';
import { cableColorName } from '@/rack/cableColors';
import { areaKey, farLabel, rackAreas, type AreaIndex } from '@/rack/areas';
import { slotOf } from '@/rack/rackModel';

export type LabelKind = 'cables' | 'devices' | 'ports';

/** Which part of the project to print. */
export type LabelScope = { kind: 'all' } | { kind: 'rack'; rackId: string } | { kind: 'area'; areaKey: string } | { kind: 'devices'; ids: ReadonlySet<string> };

export interface LabelLine {
  /** Kept in front whatever happens ("To "). */
  lead?: string;
  /** The part that is cut short when there is no room. */
  text: string;
  /** Kept behind whatever happens (the port: the part an installer can't guess). */
  tail?: string;
  /** The heading, set larger and bold. */
  head?: boolean;
}
export interface LabelItem {
  id: string;
  /** Most important first: a small label drops lines from the end. */
  lines: LabelLine[];
  /** The cable's colour, as `#rrggbb`. */
  color?: string;
  /** Plain text for the QR code. */
  qr?: string;
  /** A small picture in front of the text: `data:` address, and its width over its height. */
  logo?: { href: string; ratio: number };
}

export interface LabelFields {
  // Cables
  cableLabel: boolean;
  near: boolean;
  far: boolean;
  color: boolean;
  length: boolean;
  /** What the cable is: "OM4 fibre, LC to SC". */
  kind: boolean;
  // Devices
  model: boolean;
  assetTag: boolean;
  // Patch-panel ports
  panel: boolean;
  goesTo: boolean;
  unused: boolean;
  /** Rack and U, on every kind. */
  rackU: boolean;
  qr: boolean;
  logo: boolean;
}
export const DEFAULT_FIELDS: LabelFields = {
  cableLabel: true, near: true, far: true, color: true, length: true, kind: false,
  model: true, assetTag: true,
  panel: true, goesTo: true, unused: true,
  rackU: true, qr: false, logo: false,
};

/** The toggles each kind of label has, in the order they print. */
export const FIELD_CHOICES: Record<LabelKind, { key: keyof LabelFields; label: string }[]> = {
  cables: [
    { key: 'cableLabel', label: 'Cable label' },
    { key: 'near', label: 'This end' },
    { key: 'far', label: 'Far end' },
    { key: 'color', label: 'Color' },
    { key: 'length', label: 'Length' },
    { key: 'kind', label: 'Kind of cable' },
    { key: 'rackU', label: 'Rack and U' },
  ],
  devices: [
    { key: 'rackU', label: 'Rack and U' },
    { key: 'model', label: 'Model' },
    { key: 'assetTag', label: 'Asset tag' },
  ],
  ports: [
    { key: 'goesTo', label: 'Goes to' },
    { key: 'panel', label: 'Panel name' },
    { key: 'rackU', label: 'Rack and U' },
  ],
};

export interface LabelSource {
  racks: readonly Rack[];
  devices: readonly Device[];
  cables: readonly RackCable[];
  locations: readonly Location[];
}

/** Longest text a label considers; a file can hold far longer names. */
const MAX_TEXT = 200;
/** One line of plain text: no control or invisible characters, nothing XML can't carry. */
const clean = (s: string | undefined): string =>
  [...(s ?? '').slice(0, MAX_TEXT * 2).replace(/[\s\p{Cc}]+/gu, ' ').replace(/\p{C}/gu, '').trim()].slice(0, MAX_TEXT).join('').trim();

/** Rack-first, top-down order, plus the lookups every kind needs. Built once per change. */
export interface LabelIndex {
  src: LabelSource;
  device: Map<string, Device>;
  rack: Map<string, Rack>;
  /** The racks by the area they are in. */
  areas: AreaIndex;
  /** Devices in walking order: racks left to right, top U first, then unracked gear. */
  ordered: Device[];
  rank: Map<string, number>;
  /** A port's place in its device, for sorting and lookups. */
  port: (end: RackCableEnd) => { iface?: Interface; index: number };
  /** The port's address, e.g. "HQ/28/RK001/SW01/Gi1/0/13". */
  path: (d: Device, port?: string) => string;
}

export function labelIndex(src: LabelSource): LabelIndex {
  const device = new Map(src.devices.map((d) => [d.id, d]));
  const areas = rackAreas(src.racks, src.locations);
  const racks = areas.racks;
  const rack = new Map(racks.map((r) => [r.id, r]));
  const rackRank = new Map(racks.map((r, i) => [r.id, i]));
  const rankOf = (d: Device) => (d.rackId != null ? rackRank.get(d.rackId) : undefined) ?? racks.length;
  const ordered = [...src.devices].sort((a, b) => rankOf(a) - rankOf(b) || (b.ru ?? 0) - (a.ru ?? 0));
  const ports = new Map<string, Map<string, { iface: Interface; index: number }>>();
  const heads = new Map<string, string>();
  return {
    src,
    device,
    rack,
    areas,
    ordered,
    rank: new Map(ordered.map((d, i) => [d.id, i])),
    port(end) {
      let m = ports.get(end.deviceId);
      if (!m) {
        m = new Map((device.get(end.deviceId)?.interfaces ?? []).map((iface, index) => [iface.id, { iface, index }]));
        ports.set(end.deviceId, m);
      }
      return m.get(end.ifaceId) ?? { index: -1 };
    },
    path(d, port) {
      const r = d.rackId ? rack.get(d.rackId) : undefined;
      const loc = d.locationId ?? r?.locationId;
      let head = '';
      if (loc) {
        head = heads.get(loc) ?? locationPath(src.locations, loc);
        heads.set(loc, head);
      }
      return [head, r?.name, d.name, port].map(clean).filter(Boolean).join('/');
    },
  };
}

function uLabel(d: Device): string {
  if (d.ru == null) return '';
  const { ruSpan, mount } = slotOf(d);
  if (mount === 'rail') return '0U';
  return ruSpan > 1 ? `U${d.ru}-U${d.ru + ruSpan - 1}` : `U${d.ru}`;
}
const rackAndU = (ix: LabelIndex, d: Device): LabelLine | null => {
  const name = clean(d.rackId ? ix.rack.get(d.rackId)?.name : undefined);
  if (!name) return null;
  const u = uLabel(d);
  return { text: name, ...(u ? { tail: `  ${u}` } : {}) };
};

/** Devices a scope covers. "All" is racked gear: a cloud or a laptop has nothing to stick a label on. */
export function scopedDevices(ix: LabelIndex, scope: LabelScope): Device[] {
  if (scope.kind === 'devices') return ix.ordered.filter((d) => scope.ids.has(d.id));
  if (scope.kind === 'area') return ix.ordered.filter((d) => { const a = ix.areas.areaOf(d.rackId); return !!a && areaKey(a) === scope.areaKey; });
  if (scope.kind === 'rack') return ix.ordered.filter((d) => d.rackId === scope.rackId);
  return ix.ordered.filter((d) => d.rackId != null && ix.rack.has(d.rackId));
}

const trimLength = (ft: number) => `${Math.round(ft * 10) / 10} ft`;

function cableItems(ix: LabelIndex, scope: LabelScope, f: LabelFields, ends: 'both' | 'scope'): LabelItem[] {
  const inScope = new Set(scopedDevices(ix, scope).map((d) => d.id));
  const runs: { c: RackCable; near: RackCableEnd; far: RackCableEnd; key: [number, number] }[] = [];
  for (const c of ix.src.cables) {
    if (!ix.device.has(c.aEnd.deviceId) || !ix.device.has(c.bEnd.deviceId)) continue;
    const a = inScope.has(c.aEnd.deviceId);
    const b = inScope.has(c.bEnd.deviceId);
    if (scope.kind !== 'all' && !a && !b) continue;
    // The end in the rack you're standing at comes first.
    const [near, far] = b && !a ? [c.bEnd, c.aEnd] : [c.aEnd, c.bEnd];
    runs.push({ c, near, far, key: [ix.rank.get(near.deviceId) ?? 0, ix.port(near).index] });
  }
  runs.sort((x, y) => x.key[0] - y.key[0] || x.key[1] - y.key[1]);

  const kindOf = (c: RackCable) => {
    const facts = cableFacts(c, (id) => ix.device.get(id));
    return facts.kind ? cableWords(facts) : '';
  };
  const items: LabelItem[] = [];
  for (const { c, near, far } of runs) {
    const color = safeColor(c.color, '#6b7280');
    const facts = [
      f.color ? cableColorName(color).replace(/^./, (ch) => ch.toUpperCase()) : '',
      f.length && c.lengthFt != null && Number.isFinite(c.lengthFt) ? trimLength(c.lengthFt) : '',
      f.kind ? clean(kindOf(c)) : '',
    ].filter(Boolean);
    const label = clean(c.label);
    const end = (from: RackCableEnd, to: RackCableEnd, id: string) => {
      const d = ix.device.get(from.deviceId)!;
      const e = ix.device.get(to.deviceId)!;
      const dPort = clean(ix.port(from).iface?.name);
      const ePort = clean(ix.port(to).iface?.name);
      // In another area the rack's name alone doesn't say where to go.
      const there = e.rackId && e.rackId !== d.rackId ? ix.rack.get(e.rackId) : undefined;
      const farRack = clean(there && ix.areas.apart(d.rackId, there.id) ? farLabel({ farRack: there, farArea: ix.areas.areaOf(there.id)! }) : there?.name);
      const here = rackAndU(ix, d);
      const eU = uLabel(e);
      const lines: LabelLine[] = [];
      if (f.cableLabel && label) lines.push({ text: label, head: true });
      if (f.near) lines.push({ text: clean(d.name), ...(dPort ? { tail: `  ${dPort}` } : {}) });
      if (f.far) lines.push({ lead: 'To ', text: clean(e.name), ...(ePort ? { tail: `  ${ePort}` } : {}) });
      if (facts.length) lines.push({ text: facts.join('  ') });
      // Where each end is racked, in the order the ends are listed above.
      if (f.rackU && f.near && here) lines.push(here);
      if (f.rackU && f.far && (farRack || eU)) lines.push({ lead: 'To ', text: farRack, ...(eU ? { tail: `${farRack ? '  ' : ''}${eU}` } : {}) });
      items.push({
        id: `${c.id}:${id}`,
        lines,
        ...(f.color ? { color } : {}),
        ...(f.qr ? { qr: ix.path(d, dPort) } : {}),
      });
    };
    end(near, far, 'a');
    if (ends === 'both' || inScope.has(far.deviceId)) end(far, near, 'b');
  }
  return items;
}

function deviceItems(ix: LabelIndex, scope: LabelScope, f: LabelFields): LabelItem[] {
  return scopedDevices(ix, scope).map((d) => {
    const lines: LabelLine[] = [{ text: clean(d.name), head: true }];
    const at = f.rackU ? rackAndU(ix, d) : null;
    if (at) lines.push(at);
    const model = clean([d.vendor, d.model].filter(Boolean).join(' '));
    if (f.model && model) lines.push({ text: model });
    const tag = clean(d.assetTag);
    if (f.assetTag && tag) lines.push({ lead: 'Asset ', text: tag });
    return { id: d.id, lines, ...(f.qr ? { qr: ix.path(d) } : {}) };
  });
}

function portItems(ix: LabelIndex, scope: LabelScope, f: LabelFields): LabelItem[] {
  const farOf = new Map<string, RackCableEnd>();
  for (const c of ix.src.cables) {
    farOf.set(`${c.aEnd.deviceId}|${c.aEnd.ifaceId}`, c.bEnd);
    farOf.set(`${c.bEnd.deviceId}|${c.bEnd.ifaceId}`, c.aEnd);
  }
  const items: LabelItem[] = [];
  for (const d of scopedDevices(ix, scope)) {
    if (d.type !== 'patch-panel') continue;
    for (const p of d.interfaces ?? []) {
      // The jack you patch into is the front one; its rear punchdown is the same circuit.
      if (p.side === 'rear') continue;
      // What a panel port is labelled with is where its fixed run goes: the cable on the
      // rear. A panel drawn without rear ports only has the cable on the jack itself.
      const rear = p.throughTo ? farOf.get(`${d.id}|${p.throughTo}`) : undefined;
      const far = rear ?? farOf.get(`${d.id}|${p.id}`);
      const e = far && ix.device.get(far.deviceId);
      if (!e && !f.unused) continue;
      const name = clean(p.name);
      const lines: LabelLine[] = [{ text: name, head: true }];
      if (f.goesTo && e) {
        const port = clean(ix.port(far).iface?.name);
        lines.push({ lead: 'To ', text: clean(e.name), ...(port ? { tail: `  ${port}` } : {}) });
      }
      if (f.panel) lines.push({ text: clean(d.name) });
      const at = f.rackU ? rackAndU(ix, d) : null;
      if (at) lines.push(at);
      items.push({ id: `${d.id}:${p.id}`, lines, ...(f.qr ? { qr: ix.path(d, name) } : {}) });
    }
  }
  return items;
}

export function buildLabels(
  ix: LabelIndex,
  kind: LabelKind,
  scope: LabelScope,
  fields: LabelFields,
  ends: 'both' | 'scope' = 'both',
): LabelItem[] {
  const items = kind === 'cables' ? cableItems(ix, scope, fields, ends) : kind === 'devices' ? deviceItems(ix, scope, fields) : portItems(ix, scope, fields);
  // A label with every field off would be a blank sticker.
  const used = items.filter((i) => i.qr || i.lines.length > 0);
  // Whatever comes first is the heading: a cable with no label leads with its own end.
  for (const i of used) if (i.lines[0]) i.lines[0] = { ...i.lines[0], head: true };
  return used;
}
