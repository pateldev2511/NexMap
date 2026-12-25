/**
 * Design diff — "Compare with another version".
 *
 * Pure and deterministic: given the other (older / colleague's) document as `before`
 * and the design currently open as `after`, report what MEANINGFULLY changed —
 * devices, links, subnets, VLANs, rooms and other places, racks, rack cables, notes and declared rules.
 * Pure presentation (coordinates, size, z, colours, waypoints, icon scale, layers,
 * `extra`) is never a change; a device that only moved is merely counted in `moved`.
 *
 * Matching: by id. When a collection shares NO ids at all between the two files
 * (one was rebuilt or imported separately) both sides are non-empty, we fall back
 * to natural keys, and only where the key is unambiguous (exactly one item on each
 * side carries it):
 *  - devices: case-insensitive trimmed name
 *  - links:   the matched endpoint pair + both port labels (order-insensitive)
 *  - subnets: cidr;  vlans: vlanId;  racks and places: name;  cables: matched endpoint pair + ports
 * Rules and interfaces (ports) always fall back for whatever the id pass left over,
 * since a rule's / port's id carries no meaning a person can see.
 *
 * Every value handed back is a plain display string, clamped to MAX_VALUE chars —
 * the UI renders it as text, never HTML.
 */
import { csvCell } from '@/io/export/csvExport';
import { calloutPlainText } from './callout';
import { kindName } from './cableKind';
import { moduleName } from './modules';
import { partsWords } from './parts';
import { customRuleLabel, getInvariant } from './invariants';
import { BELONGS_LABEL, chosen } from './topologyRole';
import type {
  CustomRuleSpec,
  Device,
  Interface,
  Link,
  Location,
  NexMapDocument,
  Rack,
  RackCable,
  Subnet,
  TextObject,
  Vlan,
} from './types';

export type DiffKind =
  | 'device'
  | 'link'
  | 'subnet'
  | 'vlan'
  | 'place'
  | 'rack'
  | 'cable'
  | 'note'
  | 'rule';

export interface FieldChange {
  field: string;
  label: string;
  before: string;
  after: string;
}

export interface DiffEntry {
  kind: DiffKind;
  id: string;
  name: string;
  change: 'added' | 'removed' | 'changed';
  fields: FieldChange[];
  /** Ids to select/focus on the canvas in the CURRENT doc (empty for removed things and non-canvas kinds). */
  objectIds: string[];
}

export interface DesignDiff {
  entries: DiffEntry[];
  counts: Record<DiffKind, { added: number; removed: number; changed: number }>;
  /** Devices whose only difference is their canvas position. */
  moved: number;
  identical: boolean;
  summary: string;
}

const KINDS: readonly DiffKind[] = [
  'device',
  'link',
  'subnet',
  'vlan',
  'place',
  'rack',
  'cable',
  'note',
  'rule',
];
const MAX_VALUE = 200;
const NOTES_VALUE = 120;
/** Positions closer than this (canvas px) are the same place — float noise from drags. */
const MOVE_EPSILON = 0.01;

// ---------- value helpers ----------

/** undefined / null / '' / whitespace are all "empty"; strings are trimmed. */
function str(v: unknown): string {
  if (v === undefined || v === null) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  return String(v).trim();
}

/** Like str, but a numeric string and a number compare equal ("10" vs 10, 1.0 vs 1). */
function num(v: unknown): string {
  const s = str(v);
  return /^[-+]?\d+(\.\d+)?$/.test(s) ? String(Number(s)) : s;
}

function clamp(s: string, max = MAX_VALUE): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

const lower = (v: unknown): string => str(v).toLowerCase();
const natural = (a: string, b: string): number =>
  a.localeCompare(b, undefined, { numeric: true });

// ---------- matching ----------

interface Matched<T> {
  pairs: [T, T][];
  added: T[];
  removed: T[];
}

/**
 * Pair items by id; then, if `key` is given, pair the leftovers by that natural key —
 * always when `always` is set, otherwise only when the id pass found NO overlap and
 * both sides are non-empty. A key only pairs when it is unique on both sides.
 */
function matchItems<T>(
  before: readonly T[],
  after: readonly T[],
  id: (t: T) => string,
  key: ((t: T) => string | null) | null,
  always: boolean,
): Matched<T> {
  const afterById = new Map<string, T>();
  for (const a of after) if (!afterById.has(id(a))) afterById.set(id(a), a);
  const usedAfter = new Set<T>();
  const pairs: [T, T][] = [];
  const leftB: T[] = [];
  for (const b of before) {
    const a = afterById.get(id(b));
    if (a !== undefined && !usedAfter.has(a)) {
      usedAfter.add(a);
      pairs.push([b, a]);
    } else leftB.push(b);
  }
  let leftA = after.filter((a) => !usedAfter.has(a));
  let removed = leftB;
  if (key && (always || (pairs.length === 0 && before.length > 0 && after.length > 0))) {
    const count = (items: readonly T[]): Map<string, { n: number; item: T }> => {
      const m = new Map<string, { n: number; item: T }>();
      for (const it of items) {
        const k = key(it);
        if (k === null) continue;
        const e = m.get(k);
        if (e) e.n += 1;
        else m.set(k, { n: 1, item: it });
      }
      return m;
    };
    const cb = count(leftB);
    const ca = count(leftA);
    const pairedB = new Set<T>();
    const pairedA = new Set<T>();
    for (const [k, eb] of cb) {
      const ea = ca.get(k);
      if (ea && eb.n === 1 && ea.n === 1) {
        pairs.push([eb.item, ea.item]);
        pairedB.add(eb.item);
        pairedA.add(ea.item);
      }
    }
    removed = leftB.filter((b) => !pairedB.has(b));
    leftA = leftA.filter((a) => !pairedA.has(a));
  }
  return { pairs, added: leftA, removed };
}

// ---------- per-document context ----------

interface DocCtx {
  deviceById: Map<string, Device>;
  rackById: Map<string, Rack>;
  /** Name of each place; two of one name can't be told apart here, and needn't be. */
  placeById: Map<string, string>;
  /** Before-side only: before id → matched after id, so ids compare in one id space. */
  devMap: Map<string, string> | null;
  rackMap: Map<string, string> | null;
}

function buildCtx(doc: NexMapDocument): DocCtx {
  return {
    deviceById: new Map(doc.devices.map((d) => [d.id, d])),
    rackById: new Map(doc.racks.map((r) => [r.id, r])),
    placeById: new Map((doc.locations ?? []).map((l) => [l.id, l.name])),
    devMap: null,
    rackMap: null,
  };
}

/** An unmatched before-id gets a prefix no real id has, so it can never equal an after id. */
const mapId = (map: Map<string, string> | null, id: string): string =>
  map ? (map.get(id) ?? `\u0000${id}`) : id;

const deviceName = (c: DocCtx, id: string): string =>
  str(c.deviceById.get(id)?.name) ||
  (c.deviceById.has(id) ? '(unnamed)' : '(missing device)');

// ---------- generic field comparison ----------

interface Def<T> {
  field: string;
  label: string;
  /** Display value (clamped by `limit`). */
  show: (x: T, c: DocCtx) => string;
  /** Comparison value when it differs from what is shown (e.g. ids instead of names). */
  cmp?: (x: T, c: DocCtx) => string;
  limit?: number;
}

function compareFields<T>(
  defs: readonly Def<T>[],
  b: T,
  a: T,
  bc: DocCtx,
  ac: DocCtx,
): FieldChange[] {
  const out: FieldChange[] = [];
  for (const d of defs) {
    const cb = d.cmp ? d.cmp(b, bc) : d.show(b, bc);
    const ca = d.cmp ? d.cmp(a, ac) : d.show(a, ac);
    if (cb === ca) continue;
    out.push({
      field: d.field,
      label: d.label,
      before: clamp(d.show(b, bc), d.limit),
      after: clamp(d.show(a, ac), d.limit),
    });
  }
  return out;
}

function simple<T>(
  field: string,
  label: string,
  get: (x: T) => unknown,
  numeric = false,
): Def<T> {
  return { field, label, show: (x) => (numeric ? num(get(x)) : str(get(x))) };
}

// ---------- devices ----------

function placementShown(d: Device, c: DocCtx): string {
  if (!d.rackId) return 'not racked';
  const rack = c.rackById.get(d.rackId);
  const parts = [str(rack?.name) || d.rackId];
  const span = d.ruSpan && d.ruSpan > 1 ? d.ruSpan : 1;
  if (d.mount === 'rail') parts.push('0U rail');
  else if (d.ru !== undefined)
    parts.push(span > 1 ? `U${d.ru}–${d.ru + span - 1}` : `U${d.ru}`);
  parts.push(d.side ?? 'front');
  if (d.bay === 'left' || d.bay === 'right') parts.push(`${d.bay} bay`);
  return parts.join(' · ');
}

function placementKey(d: Device, c: DocCtx): string {
  if (!d.rackId) return 'none';
  return [
    mapId(c.rackMap, d.rackId),
    num(d.ru),
    num(d.ruSpan ?? 1),
    d.side ?? 'front',
    d.bay ?? 'full',
    d.mount ?? 'rack',
  ].join('|');
}

const DEVICE_DEFS: readonly Def<Device>[] = [
  simple('name', 'Name', (d) => d.name),
  simple('type', 'Type', (d) => d.type),
  simple('vendor', 'Vendor', (d) => d.vendor),
  simple('model', 'Model', (d) => d.model),
  simple('role', 'Role', (d) => d.role),
  simple('location', 'Location', (d) => d.location),
  simple('managementIp', 'Management IP', (d) => d.managementIp),
  // Absent status / feed mean "active" / "A" by schema contract, so they compare equal to it.
  { field: 'status', label: 'Status', show: (d) => str(d.status) || 'active' },
  simple('serial', 'Serial', (d) => d.serial),
  simple('assetTag', 'Asset tag', (d) => d.assetTag),
  simple('owner', 'Owner', (d) => d.owner),
  simple('warrantyExpiry', 'Warranty expiry', (d) => d.warrantyExpiry),
  { field: 'notes', label: 'Notes', show: (d) => str(d.notes), limit: NOTES_VALUE },
  { field: 'placement', label: 'Rack position', show: placementShown, cmp: placementKey },
  simple('watts', 'Power draw (W)', (d) => d.watts, true),
  { field: 'powerFeed', label: 'Power feed', show: (d) => str(d.powerFeed) || 'A' },
  simple('weightKg', 'Weight (kg)', (d) => d.weightKg, true),
  simple('depthMm', 'Depth (mm)', (d) => d.depthMm, true),
  simple('priceUsd', 'Price (USD)', (d) => d.priceUsd, true),
  simple('airflow', 'Airflow', (d) => d.airflow),
  simple('topologyRole', 'Belongs', (d) => { const b = chosen(d); return b ? BELONGS_LABEL[b] : undefined; }),
  simple('ratedAmps', 'Rated amps', (d) => d.ratedAmps, true),
  simple('ratedVolts', 'Rated volts', (d) => d.ratedVolts, true),
  simple('ratedPhases', 'Rated phases', (d) => d.ratedPhases, true),
  simple('ratedWatts', 'Rated watts', (d) => d.ratedWatts, true),
  simple('parts', 'Parts', (d) => (d.parts?.length ? partsWords(d) : undefined)),
  simple('redundancy', 'Supplies backed up', (d) => d.redundancy),
];

const PORT_DEFS: readonly Def<Interface>[] = [
  // Port names match case-insensitively (see diffPorts), so "ETH0" vs "eth0" is no change.
  { field: 'name', label: 'Name', show: (i) => str(i.name), cmp: (i) => lower(i.name) },
  simple('kind', 'Type', (i) => i.kind),
  simple('speed', 'Speed', (i) => i.speed),
  simple('vlan', 'VLAN', (i) => i.vlan, true),
  simple('ip', 'IP', (i) => i.ip),
  simple('module', 'Module', (i) => moduleName(i) || undefined),
];

/** Ports: added / removed as one change each; per-port ip / vlan / speed / type as sub-changes. */
function diffPorts(b: Device, a: Device, bc: DocCtx, ac: DocCtx): FieldChange[] {
  const m = matchItems(
    b.interfaces ?? [],
    a.interfaces ?? [],
    (i) => i.id,
    (i) => lower(i.name) || null,
    true,
  );
  const rows: { name: string; change: FieldChange }[] = [];
  for (const i of m.added) {
    const n = str(i.name) || '(unnamed)';
    rows.push({
      name: n,
      change: { field: `port:${n}`, label: `Port ${n}`, before: '', after: 'added' },
    });
  }
  for (const i of m.removed) {
    const n = str(i.name) || '(unnamed)';
    rows.push({
      name: n,
      change: {
        field: `port:${n}`,
        label: `Port ${n}`,
        before: 'present',
        after: 'removed',
      },
    });
  }
  for (const [pb, pa] of m.pairs) {
    const n = str(pa.name) || '(unnamed)';
    for (const f of compareFields(PORT_DEFS, pb, pa, bc, ac)) {
      rows.push({
        name: n,
        change: { ...f, field: `port:${n}:${f.field}`, label: `Port ${n} · ${f.label}` },
      });
    }
  }
  rows.sort((x, y) => natural(x.name, y.name) || natural(x.change.field, y.change.field));
  return rows.map((r) => r.change);
}

// ---------- links ----------

interface End {
  id: string;
  port: string;
}

function portLabel(
  c: DocCtx,
  devId: string,
  ifaceId: string | undefined,
  label: string | undefined,
): string {
  const l = str(label);
  if (l) return l;
  if (!ifaceId) return '';
  return str(c.deviceById.get(devId)?.interfaces?.find((i) => i.id === ifaceId)?.name);
}

/** Both ends in a canonical order, so a source/target swap is not a change. */
function linkEnds(l: Link, c: DocCtx): [End, End] {
  const s: End = {
    id: mapId(c.devMap, l.sourceId),
    port: portLabel(c, l.sourceId, l.sourceIfaceId, l.sourceInterface),
  };
  const t: End = {
    id: mapId(c.devMap, l.targetId),
    port: portLabel(c, l.targetId, l.targetIfaceId, l.targetInterface),
  };
  return s.id < t.id || (s.id === t.id && s.port <= t.port) ? [s, t] : [t, s];
}

const linkTitle = (l: Link, c: DocCtx): string =>
  `${deviceName(c, l.sourceId)} ↔ ${deviceName(c, l.targetId)}`;

function linkFallbackKey(l: Link, c: DocCtx): string | null {
  // The after side is already in its own id space; a before link needs both devices matched.
  if (c.devMap && (!c.devMap.has(l.sourceId) || !c.devMap.has(l.targetId))) return null;
  const [x, y] = linkEnds(l, c);
  return `${x.id}\u0001${x.port.toLowerCase()}\u0002${y.id}\u0001${y.port.toLowerCase()}`;
}

const LINK_DEFS: readonly Def<Link>[] = [
  {
    field: 'endpoints',
    label: 'Endpoints',
    show: (l, c) => linkTitle(l, c),
    cmp: (l, c) => {
      const [x, y] = linkEnds(l, c);
      return `${x.id}\u0001${y.id}`;
    },
  },
  {
    field: 'ports',
    label: 'Ports',
    show: (l, c) => {
      const [x, y] = linkEnds(l, c);
      return x.port || y.port ? `${x.port || '?'} ↔ ${y.port || '?'}` : '';
    },
  },
  simple('bandwidth', 'Bandwidth', (l) => l.bandwidth),
  simple('linkType', 'Link type', (l) => l.linkType),
  simple('mode', 'Mode', (l) => l.mode),
  simple('vlan', 'VLAN', (l) => l.vlan),
  simple('nativeVlan', 'Native VLAN', (l) => l.nativeVlan),
  simple('lacp', 'LACP', (l) => l.lacp),
  simple('circuitId', 'Circuit ID', (l) => l.circuitId),
  simple('name', 'Name', (l) => l.name),
];

// ---------- subnets / vlans / racks / cables ----------

const SUBNET_DEFS: readonly Def<Subnet>[] = [
  simple('name', 'Name', (s) => s.name),
  simple('cidr', 'CIDR', (s) => s.cidr),
  simple('gateway', 'Gateway', (s) => s.gateway),
  simple('vlanId', 'VLAN', (s) => s.vlanId, true),
  simple('zone', 'Zone', (s) => s.zone),
  { field: 'notes', label: 'Notes', show: (s) => str(s.notes), limit: NOTES_VALUE },
];

const VLAN_DEFS: readonly Def<Vlan>[] = [
  simple('vlanId', 'VLAN ID', (v) => v.vlanId, true),
  simple('name', 'Name', (v) => v.name),
  simple('zone', 'Zone', (v) => v.zone),
  { field: 'notes', label: 'Notes', show: (v) => str(v.notes), limit: NOTES_VALUE },
];

const PLACE_DEFS: readonly Def<Location>[] = [
  simple('name', 'Name', (l) => l.name),
  simple('kind', 'Kind', (l) => l.kind),
  simple('code', 'Short code', (l) => l.code),
  { field: 'parentId', label: 'Inside', show: (l, c) => str(c.placeById.get(l.parentId ?? '')) },
  { field: 'notes', label: 'Notes', show: (l) => str(l.notes), limit: NOTES_VALUE },
];

const RACK_DEFS: readonly Def<Rack>[] = [
  simple('name', 'Name', (r) => r.name),
  simple('ruHeight', 'Height (U)', (r) => r.ruHeight, true),
  simple('depthMm', 'Depth (mm)', (r) => r.depthMm, true),
  simple('maxWatts', 'Max power (W)', (r) => r.maxWatts, true),
  simple('maxWeightKg', 'Max weight (kg)', (r) => r.maxWeightKg, true),
  simple('presetId', 'Preset', (r) => r.presetId),
  simple('postType', 'Post type', (r) => r.postType),
  simple('portsFace', 'Ports face', (r) => r.portsFace),
  { field: 'locationId', label: 'Place', show: (r, c) => str(c.placeById.get(r.locationId ?? '')) },
  simple('widthIn', 'Width (in)', (r) => r.widthIn, true),
  simple('site', 'Site', (r) => r.site),
  { field: 'notes', label: 'Notes', show: (r) => str(r.notes), limit: NOTES_VALUE },
];

function cableEndName(c: DocCtx, deviceId: string, ifaceId: string): string {
  const port =
    str(c.deviceById.get(deviceId)?.interfaces?.find((i) => i.id === ifaceId)?.name) ||
    ifaceId;
  return `${deviceName(c, deviceId)}:${port}`;
}

const cableTitle = (k: RackCable, c: DocCtx): string =>
  `${cableEndName(c, k.aEnd.deviceId, k.aEnd.ifaceId)} ↔ ${cableEndName(c, k.bEnd.deviceId, k.bEnd.ifaceId)}`;

/** Order-insensitive, in one id space; the port is its NAME so regenerated iface ids don't matter. */
function cableKey(k: RackCable, c: DocCtx): string {
  const end = (e: RackCable['aEnd']): string => {
    const port =
      str(
        c.deviceById.get(e.deviceId)?.interfaces?.find((i) => i.id === e.ifaceId)?.name,
      ) || e.ifaceId;
    return `${mapId(c.devMap, e.deviceId)}\u0001${port.toLowerCase()}`;
  };
  return [end(k.aEnd), end(k.bEnd)].sort().join('\u0002');
}

const CABLE_DEFS: readonly Def<RackCable>[] = [
  { field: 'endpoints', label: 'Endpoints', show: cableTitle, cmp: cableKey },
  simple('label', 'Label', (k) => k.label),
  simple('lengthFt', 'Length (ft)', (k) => k.lengthFt, true),
  { field: 'color', label: 'Color', show: (k) => lower(k.color) },
  simple('kind', 'Kind', (k) => (k.kind ? kindName(k.kind) : undefined)),
  simple('asIs', 'Joined as it is', (k) => (k.asIs ? 'yes' : undefined)),
];

// ---------- notes ----------

const noteText = (o: TextObject): string => calloutPlainText(o.blocks).trim();

function noteTitle(o: TextObject): string {
  const first = noteText(o)
    .split(/\r?\n/)
    .find((l) => l.trim() !== '');
  return first ? clamp(first.trim(), 40) : '(empty note)';
}

// ---------- rules ----------

function ruleKey(r: CustomRuleSpec): string {
  return [
    r.kind,
    lower(r.fromRole),
    lower(r.toRole),
    lower(r.subnet),
    lower(r.pattern),
  ].join('|');
}

const RULE_DEFS: readonly Def<CustomRuleSpec>[] = [
  simple('kind', 'Kind', (r) => r.kind),
  simple('fromRole', 'Applies to', (r) => r.fromRole),
  simple('toRole', 'Target', (r) => r.toRole),
  simple('min', 'Minimum', (r) => r.min, true),
  simple('subnet', 'Subnet', (r) => r.subnet),
  simple('pattern', 'Name pattern', (r) => r.pattern),
];

// ---------- the diff ----------

type Counts = DesignDiff['counts'];

function emptyCounts(): Counts {
  const c = {} as Counts;
  for (const k of KINDS) c[k] = { added: 0, removed: 0, changed: 0 };
  return c;
}

const CANVAS_KINDS: ReadonlySet<DiffKind> = new Set<DiffKind>(['device', 'link', 'note']);

export function diffDocuments(before: NexMapDocument, after: NexMapDocument): DesignDiff {
  const entries: DiffEntry[] = [];
  const bc = buildCtx(before);
  const ac = buildCtx(after);

  const push = (
    kind: DiffKind,
    id: string,
    name: string,
    change: DiffEntry['change'],
    fields: FieldChange[] = [],
  ): void => {
    entries.push({
      kind,
      id,
      name: clamp(name),
      change,
      fields,
      objectIds: change !== 'removed' && CANVAS_KINDS.has(kind) ? [id] : [],
    });
  };

  const places = matchItems(
    before.locations ?? [],
    after.locations ?? [],
    (l) => l.id,
    (l) => lower(l.name) || null,
    false,
  );
  const placeTitle = (l: Location): string => str(l.name) || '(unnamed place)';
  for (const l of places.removed) push('place', l.id, placeTitle(l), 'removed');
  for (const l of places.added) push('place', l.id, placeTitle(l), 'added');
  for (const [b, a] of places.pairs) {
    const f = compareFields(PLACE_DEFS, b, a, bc, ac);
    if (f.length) push('place', a.id, placeTitle(a), 'changed', f);
  }

  // Racks first: device placement compares racks in the after id space.
  const racks = matchItems(
    before.racks,
    after.racks,
    (r) => r.id,
    (r) => lower(r.name) || null,
    false,
  );
  bc.rackMap = new Map(racks.pairs.map(([b, a]) => [b.id, a.id]));
  for (const r of racks.removed)
    push('rack', r.id, str(r.name) || '(unnamed rack)', 'removed');
  for (const r of racks.added)
    push('rack', r.id, str(r.name) || '(unnamed rack)', 'added');
  for (const [b, a] of racks.pairs) {
    const f = compareFields(RACK_DEFS, b, a, bc, ac);
    if (f.length) push('rack', a.id, str(a.name) || '(unnamed rack)', 'changed', f);
  }

  // Devices.
  const devices = matchItems(
    before.devices,
    after.devices,
    (d) => d.id,
    (d) => lower(d.name) || null,
    false,
  );
  bc.devMap = new Map(devices.pairs.map(([b, a]) => [b.id, a.id]));
  let moved = 0;
  for (const d of devices.removed)
    push('device', d.id, str(d.name) || '(unnamed)', 'removed');
  for (const d of devices.added)
    push('device', d.id, str(d.name) || '(unnamed)', 'added');
  for (const [b, a] of devices.pairs) {
    const f = compareFields(DEVICE_DEFS, b, a, bc, ac);
    if (b.interfaces?.length || a.interfaces?.length) f.push(...diffPorts(b, a, bc, ac));
    if (f.length) push('device', a.id, str(a.name) || '(unnamed)', 'changed', f);
    else if (Math.abs(b.x - a.x) > MOVE_EPSILON || Math.abs(b.y - a.y) > MOVE_EPSILON)
      moved += 1;
  }

  // Links.
  const links = matchItems(
    before.links,
    after.links,
    (l) => l.id,
    // The key needs each side's own context; the before side is the only one with a devMap.
    null,
    false,
  );
  let linkMatch = links;
  if (links.pairs.length === 0 && before.links.length > 0 && after.links.length > 0) {
    // Zero shared ids: pair by matched endpoints + ports. Keys are built per side with that side's ctx.
    const keyOf = new Map<Link, string | null>();
    for (const l of before.links) keyOf.set(l, linkFallbackKey(l, bc));
    for (const l of after.links) keyOf.set(l, linkFallbackKey(l, ac));
    linkMatch = matchItems(
      before.links,
      after.links,
      (l) => l.id,
      (l) => keyOf.get(l) ?? null,
      false,
    );
  }
  for (const l of linkMatch.removed) push('link', l.id, linkTitle(l, bc), 'removed');
  for (const l of linkMatch.added) push('link', l.id, linkTitle(l, ac), 'added');
  for (const [b, a] of linkMatch.pairs) {
    const f = compareFields(LINK_DEFS, b, a, bc, ac);
    if (f.length) push('link', a.id, linkTitle(a, ac), 'changed', f);
  }

  // Subnets and VLANs.
  const subnets = matchItems(
    before.subnets,
    after.subnets,
    (s) => s.id,
    (s) => lower(s.cidr) || null,
    false,
  );
  const subnetTitle = (s: Subnet): string =>
    str(s.name) ? `${str(s.name)} (${str(s.cidr)})` : str(s.cidr) || '(no CIDR)';
  for (const s of subnets.removed) push('subnet', s.id, subnetTitle(s), 'removed');
  for (const s of subnets.added) push('subnet', s.id, subnetTitle(s), 'added');
  for (const [b, a] of subnets.pairs) {
    const f = compareFields(SUBNET_DEFS, b, a, bc, ac);
    if (f.length) push('subnet', a.id, subnetTitle(a), 'changed', f);
  }

  const vlans = matchItems(
    before.vlans,
    after.vlans,
    (v) => v.id,
    (v) => num(v.vlanId) || null,
    false,
  );
  const vlanTitle = (v: Vlan): string =>
    `VLAN ${num(v.vlanId)}${str(v.name) ? ` ${str(v.name)}` : ''}`;
  for (const v of vlans.removed) push('vlan', v.id, vlanTitle(v), 'removed');
  for (const v of vlans.added) push('vlan', v.id, vlanTitle(v), 'added');
  for (const [b, a] of vlans.pairs) {
    const f = compareFields(VLAN_DEFS, b, a, bc, ac);
    if (f.length) push('vlan', a.id, vlanTitle(a), 'changed', f);
  }

  // Rack cables.
  const cables = matchItems(
    before.rackCables,
    after.rackCables,
    (k) => k.id,
    null,
    false,
  );
  let cableMatch = cables;
  if (
    cables.pairs.length === 0 &&
    before.rackCables.length > 0 &&
    after.rackCables.length > 0
  ) {
    const keyOf = new Map<RackCable, string>();
    for (const k of before.rackCables) keyOf.set(k, cableKey(k, bc));
    for (const k of after.rackCables) keyOf.set(k, cableKey(k, ac));
    cableMatch = matchItems(
      before.rackCables,
      after.rackCables,
      (k) => k.id,
      (k) => keyOf.get(k) ?? null,
      false,
    );
  }
  for (const k of cableMatch.removed) push('cable', k.id, cableTitle(k, bc), 'removed');
  for (const k of cableMatch.added) push('cable', k.id, cableTitle(k, ac), 'added');
  for (const [b, a] of cableMatch.pairs) {
    const f = compareFields(CABLE_DEFS, b, a, bc, ac);
    if (f.length) push('cable', a.id, cableTitle(a, ac), 'changed', f);
  }

  // Notes: text objects only, by id, compared by their plain text.
  const notes = matchItems(
    before.objects.filter((o): o is TextObject => o.kind === 'text'),
    after.objects.filter((o): o is TextObject => o.kind === 'text'),
    (o) => o.id,
    null,
    false,
  );
  for (const o of notes.removed) push('note', o.id, noteTitle(o), 'removed');
  for (const o of notes.added) push('note', o.id, noteTitle(o), 'added');
  for (const [b, a] of notes.pairs) {
    if (noteText(b) !== noteText(a)) {
      push('note', a.id, noteTitle(a), 'changed', [
        {
          field: 'text',
          label: 'Text',
          before: clamp(noteText(b)),
          after: clamp(noteText(a)),
        },
      ]);
    }
  }

  diffRules(before, after, push);

  // Deterministic order: kind, then removed → added → changed, then name.
  const changeRank = { removed: 0, added: 1, changed: 2 } as const;
  entries.sort(
    (x, y) =>
      KINDS.indexOf(x.kind) - KINDS.indexOf(y.kind) ||
      changeRank[x.change] - changeRank[y.change] ||
      natural(x.name, y.name) ||
      natural(x.id, y.id),
  );

  const counts = emptyCounts();
  for (const e of entries) counts[e.kind][e.change] += 1;
  return {
    entries,
    counts,
    moved,
    identical: entries.length === 0 && moved === 0,
    summary: summarize(counts, moved),
  };
}

type Push = (
  kind: DiffKind,
  id: string,
  name: string,
  change: DiffEntry['change'],
  fields?: FieldChange[],
) => void;

function diffRules(before: NexMapDocument, after: NexMapDocument, push: Push): void {
  const bEnf = new Set(before.enforcedRules ?? []);
  const aEnf = new Set(after.enforcedRules ?? []);
  const enforcedField = (id: string, idAfter: string): FieldChange[] =>
    bEnf.has(id) === aEnf.has(idAfter)
      ? []
      : [
          {
            field: 'enforced',
            label: 'Enforced',
            before: bEnf.has(id) ? 'yes' : 'no',
            after: aEnf.has(idAfter) ? 'yes' : 'no',
          },
        ];

  // Built-in invariants are declared by id.
  const bi = new Set(before.invariants);
  const ai = new Set(after.invariants);
  const label = (id: string): string => getInvariant(id)?.label ?? id;
  for (const id of bi) if (!ai.has(id)) push('rule', id, label(id), 'removed');
  for (const id of ai) if (!bi.has(id)) push('rule', id, label(id), 'added');
  for (const id of ai) {
    if (!bi.has(id)) continue;
    const f = enforcedField(id, id);
    if (f.length) push('rule', id, label(id), 'changed', f);
  }

  // Authored rules: by id, then by what the rule says.
  const m = matchItems(before.customRules, after.customRules, (r) => r.id, ruleKey, true);
  for (const r of m.removed) push('rule', r.id, customRuleLabel(r), 'removed');
  for (const r of m.added) push('rule', r.id, customRuleLabel(r), 'added');
  const ctx = buildCtx(before); // RULE_DEFS never read the context
  for (const [b, a] of m.pairs) {
    const f = [...compareFields(RULE_DEFS, b, a, ctx, ctx), ...enforcedField(b.id, a.id)];
    if (f.length) push('rule', a.id, customRuleLabel(a), 'changed', f);
  }
}

// ---------- summary ----------

const NOUN: Record<DiffKind, [string, string]> = {
  device: ['device', 'devices'],
  link: ['link', 'links'],
  subnet: ['subnet', 'subnets'],
  vlan: ['VLAN', 'VLANs'],
  place: ['place', 'places'],
  rack: ['rack', 'racks'],
  cable: ['cable', 'cables'],
  note: ['note', 'notes'],
  rule: ['rule', 'rules'],
};

const noun = (kind: DiffKind, n: number): string => NOUN[kind][n === 1 ? 0 : 1];

function summarize(counts: Counts, moved: number): string {
  const groups: string[] = [];
  for (const kind of KINDS) {
    const c = counts[kind];
    const parts: string[] = [];
    for (const status of ['added', 'removed', 'changed'] as const) {
      const n = c[status];
      if (n === 0) continue;
      // The first part carries the noun ("3 devices added, 1 removed").
      parts.push(
        parts.length === 0 ? `${n} ${noun(kind, n)} ${status}` : `${n} ${status}`,
      );
    }
    if (parts.length) groups.push(parts.join(', '));
  }
  if (moved > 0) groups.push(`${moved} ${noun('device', moved)} moved`);
  return groups.length ? groups.join(' · ') : 'No differences — the two designs match.';
}

// ---------- renderers ----------

const HEADINGS: Record<DiffKind, string> = {
  device: 'Devices',
  link: 'Links',
  subnet: 'Subnets',
  vlan: 'VLANs',
  place: 'Rooms and places',
  rack: 'Racks',
  cable: 'Rack cables',
  note: 'Notes',
  rule: 'Rules',
};

/** Backslash-escape Markdown syntax so a device named "*core*" can't restyle the ticket. */
function mdEscape(s: string): string {
  return s.replace(/[\\`*_[\]<>|#]/g, '\\$&').replace(/\r?\n/g, ' ');
}

const mdValue = (v: string): string =>
  v === '' ? '_(none)_' : `\`${v.replace(/`/g, "'").replace(/\r?\n/g, ' ')}\``;

/** A change log a person can paste into a ticket. */
export function diffToMarkdown(
  diff: DesignDiff,
  names?: { before: string; after: string },
): string {
  const lines: string[] = ['# Design changes', ''];
  if (names)
    lines.push(
      `Comparing **${mdEscape(names.before)}** → **${mdEscape(names.after)}**`,
      '',
    );
  lines.push(diff.summary, '');
  for (const kind of KINDS) {
    const group = diff.entries.filter((e) => e.kind === kind);
    if (group.length === 0) continue;
    lines.push(`## ${HEADINGS[kind]}`, '');
    for (const change of ['added', 'removed', 'changed'] as const) {
      const items = group.filter((e) => e.change === change);
      if (items.length === 0) continue;
      lines.push(`### ${change[0]?.toUpperCase()}${change.slice(1)}`, '');
      for (const e of items) {
        lines.push(`- **${mdEscape(e.name)}**`);
        for (const f of e.fields)
          lines.push(
            `  - ${mdEscape(f.label)}: ${mdValue(f.before)} → ${mdValue(f.after)}`,
          );
      }
      lines.push('');
    }
  }
  return lines.join('\n').replace(/\n+$/, '\n');
}

/** kind,change,name,field,before,after — one row per changed field (one bare row if none). */
export function diffToCsv(diff: DesignDiff): string {
  const rows: string[][] = [['kind', 'change', 'name', 'field', 'before', 'after']];
  for (const e of diff.entries) {
    if (e.fields.length === 0) rows.push([e.kind, e.change, e.name, '', '', '']);
    else
      for (const f of e.fields)
        rows.push([e.kind, e.change, e.name, f.label, f.before, f.after]);
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
}
