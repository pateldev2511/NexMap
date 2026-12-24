/**
 * Everything drawn for the connections between two devices: lanes, plugs, arrowheads and
 * labels. Pure, and shared by the canvas and every export, so what you see is what prints.
 *
 * It works in OUTPUT space (`project` maps the flat model to it), so a cable is as thick and
 * its label as upright on the isometric floor as on the flat canvas.
 *
 * The unit is a bundle: all connections between one pair of devices, side by side in lanes.
 * A connection with `splitVlans` takes a lane per VLAN. Labels stay readable by one rule:
 * where the lanes are stacked, each label sits on its own lane; where they stand upright
 * there is no room for that, so labels form a column beside the bundle, each tied to its
 * lane by a line ending in a dot. Neither relies on colour, so both survive a mono printer.
 */
import { parseVlanList } from '@/model/colourBy';
import { safeColor } from '@/model/schema';
import type { Device, Link } from '@/model/types';
import type { VlanLook } from '@/model/vlanLook';
import { DEFAULT_LINK_WIDTH, MAX_LINK_WIDTH, MIN_LINK_WIDTH, center, pairKey, routePoints, type Pt } from './connector';
import { placeDevice, type SpriteView } from './sprites';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LinkArtOptions {
  view: SpriteView;
  /** Flat model point → output point. */
  project: (p: Pt) => Pt;
  /** The device's name, wherever this surface draws it: cables stop at it, labels avoid it. */
  nameBox: (d: Device, art: Rect) => Rect | null;
  vlans: ReadonlyMap<number, VlanLook>;
  /** Names, speeds and VLANs. */
  labels: boolean;
  /** Port names at the ends. */
  interfaces: boolean;
}

/** One drawn line. `d` runs source → target. */
export interface Strand {
  d: string;
  pts: Pt[];
  width: number;
  /** Set when this line is one VLAN of a split connection. */
  vlan?: VlanLook;
  /** The same line a little lower: its shadow on the isometric floor. */
  shade?: string;
  /** Filled arrowheads, tip on the device. */
  heads: string;
  /** Plugs, at the ends without an arrowhead. */
  plugs: { x: number; y: number; r: number }[];
}

export interface LinkArt {
  strands: Strand[];
  /** The colour of the one VLAN it carries: what it takes when nothing else colours it. */
  color?: string;
  /** All its lines as one path, for hit testing and colour bands. */
  d: string;
  /** The middle line: where handles and overlays attach. */
  pts: Pt[];
}

export interface Run {
  x: number;
  text: string;
  bold?: boolean;
  muted?: boolean;
  mono?: boolean;
  /** A colour swatch before the text. */
  chip?: string;
}

export interface LabelBox extends Rect {
  linkId: string;
  kind: 'label' | 'port';
  /** Colour of the lane it names, when that lane has one of its own. */
  color?: string;
  rows: { y: number; runs: Run[] }[];
  /** Ties a label beside the bundle to its lane. */
  leader?: { d: string; dot: Pt };
}

export interface BundleArt {
  key: string;
  links: Map<string, LinkArt>;
  /** Port names; they never move. */
  ports: LabelBox[];
  /** Label positions worth trying, best first. Computed on demand and kept. */
  choices: number;
  labels: (choice: number) => LabelBox[];
}

/** Room for one line of label. */
const PITCH = 18;
const LABEL_H = 16;
const ROW_H = 15;
const FONT = 11;
export const LABEL_FONT = FONT;
export const PORT_FONT = 9;
/** Text baseline below a row's middle. */
const BASE = 3.9;
const CORNER = 11;
/** Lanes past this many share the same total width. */
const FULL_LANES = 8;
/** More VLANs than this and the rest share a line: "+5 more". */
export const MAX_SPLIT = 8;
const MAX_CARD_VLANS = 12;

// ── Text ────────────────────────────────────────────────────────────────────

/** Width of a line of Inter/Arial-like text. Near enough to size a box; no font needed. */
export function textWidth(text: string, size: number, bold = false, mono = false): number {
  if (mono) return text.length * size * 0.602;
  let w = 0;
  for (const c of text) {
    const code = c.codePointAt(0)!;
    w +=
      code > 0x2e7f ? 1
      : 'iljtfrI.,:;|!\'()[]·- '.includes(c) ? 0.33
      : 'mwMW@%→'.includes(c) ? 0.9
      : c >= 'A' && c <= 'Z' ? 0.69
      : 0.57;
  }
  return w * size * (bold ? 1.06 : 1);
}

const text = (v: unknown, max: number): string => {
  const s = v == null ? '' : String(v).trim().replace(/\s+/g, ' ');
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
};

type Part = Omit<Run, 'x'>;
const CHIP_W = 12;
const GAP = 7;

const partWidth = (p: Part) =>
  (p.chip ? CHIP_W : 0) + textWidth(p.text, p.mono ? PORT_FONT + 0.5 : FONT, p.bold, p.mono);
const rowWidth = (parts: Part[]) =>
  parts.reduce((s, p) => s + partWidth(p), 0) + GAP * Math.max(0, parts.length - 1);

/** The VLANs a connection lists, and whether that says it all ("1-4094" does not). */
export function carriedVlans(link: Pick<Link, 'vlan'>, looks: ReadonlyMap<number, VlanLook>): {
  ids: number[];
  exact: boolean;
} {
  const raw = text(link.vlan, 500);
  if (!raw) return { ids: [], exact: true };
  const listed = parseVlanList(raw);
  const ids = parseVlanList(raw, new Set(looks.keys()));
  const words = raw.replace(/\s*[-–]\s*/g, '-').split(/[,;/\s]+/).filter((w) => w && !/^vlans?$/i.test(w));
  const exact = ids.length > 0 && ids.length === listed.length && words.every((w) => /^(?:vlans?)?\d+(?:-\d+)?$/i.test(w));
  return { ids, exact };
}

const look = (id: number, looks: ReadonlyMap<number, VlanLook>): VlanLook =>
  looks.get(id) ?? { id, color: '#64748b' };

/** "10 Users" on a card that says VLAN already, "VLAN 10 Users" on its own. */
const vlanPart = (v: VlanLook, alone: boolean, chip = true): Part => ({
  text: `${alone ? 'VLAN ' : ''}${v.id}${v.name ? ` ${text(v.name, 24)}` : ''}`,
  ...(chip ? { chip: v.color } : {}),
  bold: alone,
});

function portsPart(l: Link): Part | null {
  const a = text(l.sourceInterface, 22);
  const b = text(l.targetInterface, 22);
  return a || b ? { text: a && b ? `${a} → ${b}` : a ? `${a} →` : `→ ${b}`, mono: true, muted: true } : null;
}

/** Everything about a connection except its VLANs. */
function factParts(l: Link): { name: Part[]; rest: Part[] } {
  const name = text(l.name, 40);
  const speed = text(l.bandwidth, 16);
  const rest: Part[] = [];
  const native = text(l.nativeVlan, 12);
  if (native) rest.push({ text: `native ${native}`, muted: true });
  if (text(l.lacp, 1)) rest.push({ text: `LACP ${text(l.lacp, 16)}`, muted: true });
  if (text(l.circuitId, 1)) rest.push({ text: `circuit ${text(l.circuitId, 24)}`, muted: true });
  return {
    name: [
      ...(name ? [{ text: name, bold: true }] : []),
      ...(speed ? [{ text: speed, ...(name ? { muted: true } : { bold: true }) }] : []),
    ],
    rest,
  };
}

/** One line for a lane that shares its bundle with others. */
function laneRow(l: Link, looks: ReadonlyMap<number, VlanLook>, ports: boolean): Part[] {
  const { name, rest } = factParts(l);
  const row = [...name];
  const { ids, exact } = carriedVlans(l, looks);
  if (ids.length && exact) {
    ids.slice(0, ids.length > 4 ? 3 : 4).forEach((id, i) => row.push(vlanPart(look(id, looks), i === 0)));
    if (ids.length > 4) row.push({ text: `+${ids.length - 3}`, muted: true });
  } else if (text(l.vlan, 1)) row.push({ text: `VLAN ${text(l.vlan, 28)}` });
  const p = ports ? portsPart(l) : null;
  return [...row, ...rest, ...(p ? [p] : [])];
}

/** A card for a connection that has the run to itself. */
function cardRows(l: Link, looks: ReadonlyMap<number, VlanLook>, ports: boolean): Part[][] {
  const { name, rest } = factParts(l);
  const rows: Part[][] = [];
  if (name.length) rows.push(name);
  const { ids, exact } = carriedVlans(l, looks);
  if (ids.length === 1 && exact) rows.push([vlanPart(look(ids[0]!, looks), true)]);
  else if (ids.length && exact) {
    const shown = ids.slice(0, ids.length > MAX_CARD_VLANS ? MAX_CARD_VLANS - 1 : MAX_CARD_VLANS);
    const parts: Part[] = shown.map((id) => vlanPart(look(id, looks), false));
    if (shown.length < ids.length) parts.push({ text: `+${ids.length - shown.length} more`, muted: true });
    let row: Part[] = [{ text: 'VLANs', muted: true }];
    for (const p of parts) {
      if (row.length > 1 && rowWidth([...row, p]) > 170) {
        rows.push(row);
        row = [];
      }
      row.push(p);
    }
    rows.push(row);
  } else if (text(l.vlan, 1)) rows.push([{ text: `VLAN ${text(l.vlan, 36)}` }]);
  if (rest.length) rows.push(rest);
  const p = ports ? portsPart(l) : null;
  if (p) rows.push([p]);
  return rows;
}

// ── Geometry ────────────────────────────────────────────────────────────────

const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const move = (p: Pt, u: Pt, by: number): Pt => ({ x: p.x + u.x * by, y: p.y + u.y * by });
const dist = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y);
const unit = (v: Pt): Pt => {
  const len = Math.hypot(v.x, v.y);
  return len ? { x: v.x / len, y: v.y / len } : { x: 1, y: 0 };
};
const normal = (u: Pt): Pt => ({ x: -u.y, y: u.x });
const f = (n: number) => String(Math.round(n * 100) / 100);
const P = (p: Pt) => `${f(p.x)} ${f(p.y)}`;

export const overlaps = (a: Rect, b: Rect, gap = 0): boolean =>
  a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

/** The same line `by` to one side, corners kept square. */
export function offsetLine(pts: readonly Pt[], by: number): Pt[] {
  if (!by) return [...pts];
  return pts.map((p, i) => {
    const a = i > 0 ? unit(sub(p, pts[i - 1]!)) : null;
    const b = i < pts.length - 1 ? unit(sub(pts[i + 1]!, p)) : null;
    if (!a || !b) return move(p, normal((a ?? b)!), by);
    const n = unit({ x: a.x + b.x, y: a.y + b.y });
    const m = normal(n);
    const along = m.x * normal(a).x + m.y * normal(a).y;
    return move(p, m, by / Math.max(0.35, Math.abs(along)));
  });
}

/** Path data with its corners rounded. */
export function roundedPath(pts: readonly Pt[], radius = CORNER): string {
  if (pts.length === 0) return '';
  let d = `M${P(pts[0]!)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [a, v, b] = [pts[i - 1]!, pts[i]!, pts[i + 1]!];
    const u = unit(sub(v, a));
    const w = unit(sub(b, v));
    // A fine polyline is already smooth.
    if (u.x * w.x + u.y * w.y > 0.94) {
      d += `L${P(v)}`;
      continue;
    }
    const r = Math.min(radius, dist(a, v) / 2, dist(v, b) / 2);
    d += `L${P(move(v, u, -r))}Q${P(v)} ${P(move(v, w, r))}`;
  }
  return pts.length > 1 ? `${d}L${P(pts[pts.length - 1]!)}` : d;
}

interface Body {
  art: Rect;
  name: Rect | null;
}

/** How far a ray from inside a device travels before it is clear of its artwork and name. */
function exitDistance(from: Pt, u: Pt, body: Body): number {
  const { art, name } = body;
  const rx = art.w / 2 + 4;
  const ry = art.h / 2 + 4;
  const ox = from.x - (art.x + art.w / 2);
  const oy = from.y - (art.y + art.h / 2);
  const a = (u.x / rx) ** 2 + (u.y / ry) ** 2;
  const b = (ox * u.x) / rx ** 2 + (oy * u.y) / ry ** 2;
  const c = (ox / rx) ** 2 + (oy / ry) ** 2 - 1;
  const q = b * b - a * c;
  let t = q > 0 ? Math.max(0, (-b + Math.sqrt(q)) / a) : 0;
  if (name) {
    let near = 0;
    let far = Infinity;
    for (const [o, v, lo, hi] of [
      [from.x, u.x, name.x - 3, name.x + name.w + 3],
      [from.y, u.y, name.y - 3, name.y + name.h + 3],
    ] as const) {
      if (Math.abs(v) < 1e-9) {
        if (o < lo || o > hi) far = -1;
        continue;
      }
      near = Math.max(near, Math.min((lo - o) / v, (hi - o) / v));
      far = Math.min(far, Math.max((lo - o) / v, (hi - o) / v));
    }
    if (far > near) t = Math.max(t, far);
  }
  return t;
}

/** How far to the side a lane may start and still come out of the device itself. */
function reach(from: Pt, n: Pt, body: Body): number {
  const plain = { art: body.art, name: null };
  return 0.62 * Math.min(exitDistance(from, n, plain), exitDistance(from, { x: -n.x, y: -n.y }, plain));
}

const lineLength = (pts: readonly Pt[]) => pts.reduce((s, p, i) => (i ? s + dist(pts[i - 1]!, p) : 0), 0);

/** The point `at` of the way along, and the direction there. */
export function alongLine(pts: readonly Pt[], at: number): { p: Pt; u: Pt } {
  let left = lineLength(pts) * Math.min(1, Math.max(0, at));
  for (let i = 1; i < pts.length; i++) {
    const len = dist(pts[i - 1]!, pts[i]!);
    if (len > 0 && (left <= len || i === pts.length - 1)) {
      const u = unit(sub(pts[i]!, pts[i - 1]!));
      return { p: move(pts[i - 1]!, u, Math.min(left, len)), u };
    }
    left -= len;
  }
  return { p: pts[0] ?? { x: 0, y: 0 }, u: { x: 1, y: 0 } };
}

/** One lane from device to device, `off` beside `base` (centre to centre). */
function lane(base: readonly Pt[], off: number, widest: number, a: Body, b: Body): Pt[] {
  const line = offsetLine(base, off);
  const end = (fromStart: boolean, body: Body): Pt[] => {
    const [c, next] = fromStart ? [base[0]!, base[1]!] : [base[base.length - 1]!, base[base.length - 2]!];
    const u = unit(sub(next, c));
    // `off` is measured to the left of a → b; seen from b that is the other side.
    const n = normal(fromStart ? u : { x: -u.x, y: -u.y });
    const room = reach(c, n, body);
    const k = widest > room ? room / widest : 1;
    const from = move(c, n, off * k);
    const out = exitDistance(from, u, body);
    const p = move(from, u, out);
    if (k === 1) return [p];
    const fan = Math.min(dist(c, next) * 0.22, 8 + widest * (1 - k) * 1.1);
    return [p, move(move(c, n, off), u, out + fan)];
  };
  const s = end(true, a);
  const t = end(false, b);
  const first = unit(sub(base[1]!, base[0]!));
  const last = unit(sub(base[base.length - 2]!, base[base.length - 1]!));
  const straight = base.length === 2;
  const used = (p: Pt, c: Pt, u: Pt) => (p.x - c.x) * u.x + (p.y - c.y) * u.y;
  // Devices all but touching: a plain line, tucked under them.
  if (straight && used(s[s.length - 1]!, base[0]!, first) + used(t[t.length - 1]!, base[1]!, last) >= dist(base[0]!, base[1]!) - 6)
    return used(s[0]!, base[0]!, first) + used(t[0]!, base[1]!, last) < dist(base[0]!, base[1]!) - 6
      ? [s[0]!, t[0]!]
      : [line[0]!, line[line.length - 1]!];
  // Bends hidden behind a device or its name are dropped with the part of the line there.
  const inner = line.slice(1, -1);
  while (inner.length > 1 && used(inner[0]!, base[0]!, first) < used(s[s.length - 1]!, base[0]!, first)) inner.shift();
  while (inner.length > 1 && used(inner[inner.length - 1]!, base[base.length - 1]!, last) < used(t[t.length - 1]!, base[base.length - 1]!, last)) inner.pop();
  return [...s, ...inner, ...t.reverse()];
}

/** Draw one lane: cut back for its arrowheads, plugs on the plain ends. */
function strand(pts: Pt[], arrow: Link['arrow'], width: number, floor: boolean, vlan?: VlanLook): Strand {
  const line = [...pts];
  const size = Math.min(7.5 + width * 1.5, Math.max(4, lineLength(pts) * 0.4));
  const side = size * 0.46;
  let heads = '';
  const plugs: Strand['plugs'] = [];
  const cap = (i: number, inward: number, head: boolean) => {
    const tip = pts[i]!;
    if (!head) {
      plugs.push({ x: tip.x, y: tip.y, r: 2 + width * 0.45 });
      return;
    }
    const u = unit(sub(tip, pts[i + inward]!));
    const n = normal(u);
    const back = move(tip, u, -size);
    heads += `M${P(tip)}L${P(move(back, n, side))}L${P(move(tip, u, -size * 0.72))}L${P(move(back, n, -side))}Z`;
    line[i] = move(tip, u, -Math.min(size * 0.7, dist(tip, pts[i + inward]!) * 0.9));
  };
  if (pts.length > 1) {
    cap(0, 1, arrow === 'both');
    cap(pts.length - 1, -1, arrow !== 'none');
  }
  // In the path itself: a transform per cable is one more thing to update on every frame.
  const shade = floor ? roundedPath(line.map((p) => ({ x: p.x, y: p.y + 3 }))) : undefined;
  return { d: roundedPath(line), pts, width, heads, plugs, ...(shade ? { shade } : {}), ...(vlan ? { vlan } : {}) };
}

/** Connections between each pair of devices, in lane order. */
export function bundles(links: readonly Link[]): Map<string, Link[]> {
  const out = new Map<string, Link[]>();
  for (const l of links) {
    if (l.sourceId === l.targetId) continue;
    const k = pairKey(l);
    (out.get(k) ?? out.set(k, []).get(k)!).push(l);
  }
  return out;
}

/** A lane's line along with what its label says. */
interface Lane {
  link: Link;
  pts: Pt[];
  color?: string;
  row: Part[];
}

export function bundleArt(key: string, links: readonly Link[], devA: Device, devB: Device, o: LinkArtOptions): BundleArt {
  // One direction for the whole bundle, or lanes drawn the other way would land on each other.
  const [a, b] = devA.id < devB.id ? [devA, devB] : [devB, devA];
  const body = (d: Device): Body => {
    const c = o.project(center(d));
    const { box: art } = placeDevice(d, o.view, c.x, c.y);
    return { art, name: o.nameBox(d, art) };
  };
  const bodyA = body(a);
  const bodyB = body(b);

  const splits = new Map<string, { vlan?: VlanLook; more?: number }[]>();
  for (const l of links) {
    if (!l.splitVlans) continue;
    const { ids } = carriedVlans(l, o.vlans);
    if (ids.length < 2) continue;
    const shown = ids.slice(0, ids.length > MAX_SPLIT ? MAX_SPLIT - 1 : MAX_SPLIT);
    const parts: { vlan?: VlanLook; more?: number }[] = shown.map((id) => ({ vlan: look(id, o.vlans) }));
    if (shown.length < ids.length) parts.push({ more: ids.length - shown.length });
    splits.set(l.id, parts);
  }

  const art = new Map<string, LinkArt>();
  const groups: Lane[][] = [];
  const headers: { link: Link; row: Part[] }[] = [];
  const free = links.filter((l) => (l.waypoints?.length ?? 0) === 0);
  const wired = links.filter((l) => (l.waypoints?.length ?? 0) > 0);
  // A connection routed by hand keeps to its own path; the rest run side by side.
  for (const set of [free, ...wired.map((l) => [l])]) {
    if (set.length === 0) continue;
    const count = set.reduce((n, l) => n + (splits.get(l.id)?.length ?? 1), 0);
    const spoken = set.some((l) => splits.has(l.id) || (o.labels && laneRow(l, o.vlans, false).length > 0) || (o.interfaces && portsPart(l)));
    const gap = Math.min(spoken ? PITCH : 11, (PITCH * (FULL_LANES - 1)) / Math.max(1, count - 1));
    const widest = ((count - 1) / 2) * gap;
    const lanes: Lane[] = [];
    // First lane on top, or on the left: the order people read in, and their labels follow.
    const along = unit(sub(o.project(center(b)), o.project(center(a))));
    const turn = (Math.abs(along.y) < 0.4 ? along.x : -along.y) < 0 ? -1 : 1;
    let i = 0;
    for (const l of set) {
      const parts = splits.get(l.id) ?? [{}];
      const width = Math.min(MAX_LINK_WIDTH, Math.max(MIN_LINK_WIDTH, Number.isFinite(l.width) ? l.width! : DEFAULT_LINK_WIDTH));
      const { ids, exact } = carriedVlans(l, o.vlans);
      const only = ids.length === 1 && exact ? look(ids[0]!, o.vlans).color : undefined;
      const own = safeColor(l.color, '') || only;
      const strands = parts.map((part): Strand => {
        const [from, to] = l.sourceId === a.id ? [a, b] : [b, a];
        const route = routePoints(l, from, to).map(o.project);
        const base = l.sourceId === a.id ? route : route.reverse();
        const pts = lane(base, turn * (i++ - (count - 1) / 2) * gap, widest, bodyA, bodyB);
        lanes.push({
          link: l,
          pts,
          color: part.vlan?.color ?? own,
          row: part.vlan
            ? [vlanPart(part.vlan, true)]
            : part.more
              ? [{ text: `+${part.more} more VLANs`, muted: true }]
              : [],
        });
        return strand(l.sourceId === a.id ? pts : [...pts].reverse(), l.arrow, width, o.view === 'iso', part.vlan);
      });
      art.set(l.id, {
        strands,
        ...(only ? { color: only } : {}),
        d: strands.map((s) => roundedPath(s.pts)).join(''),
        pts: strands[Math.floor((strands.length - 1) / 2)]!.pts,
      });
      if (splits.has(l.id)) {
        const { name, rest } = factParts(l);
        const ports = o.interfaces ? portsPart(l) : null;
        const row = o.labels ? [...name, ...rest, ...(ports ? [ports] : [])] : ports ? [ports] : [];
        if (row.length) headers.push({ link: l, row });
      }
    }
    groups.push(lanes);
  }

  const ports: LabelBox[] = [];
  const makers: ((at: number, right: boolean) => LabelBox[])[] = [];
  for (const lanes of groups) {
    const upright = lanes.length > 1 && !stacked(lanes, 0.5);
    for (const ln of lanes) {
      const l = ln.link;
      const split = splits.has(l.id);
      if (split) {
        if (!o.labels) ln.row = [];
        continue;
      }
      // Port names go at the ends when they fit there, and into the label when they don't.
      const ends = o.interfaces && !upright ? portBoxes(l, art.get(l.id)!.pts) : null;
      if (ends) ports.push(...ends);
      const inline = o.interfaces && !ends;
      ln.row = o.labels ? laneRow(l, o.vlans, inline) : inline ? [portsPart(l)].filter((p): p is Part => !!p) : [];
    }
    const mine = headers.filter((h) => lanes.some((ln) => ln.link.id === h.link.id));
    const only = lanes.length === 1 ? lanes[0]! : null;
    if (only) {
      const inline = only.row.some((p) => p.mono);
      const rows = o.labels ? cardRows(only.link, o.vlans, inline) : only.row.length ? [only.row] : [];
      if (rows.length) makers.push((at, right) => cardLabels(only, rows, at, right));
    } else if (mine.length || lanes.some((ln) => ln.row.length)) {
      makers.push((at, right) => laneLabels(lanes, mine, at, right));
    }
  }

  const fixed = links.find((l) => typeof l.labelAt === 'number' && Number.isFinite(l.labelAt))?.labelAt;
  // `labelAt` runs source → target; lanes run a → b.
  const pinned = fixed === undefined ? null : links.find((l) => l.labelAt === fixed)!.sourceId === a.id ? fixed : 1 - fixed;
  const spots = pinned === null ? [0.5, 0.4, 0.6, 0.3, 0.7, 0.22, 0.78] : [pinned];
  const kept = new Map<number, LabelBox[]>();
  return {
    key,
    links: art,
    ports,
    choices: makers.length ? spots.length * 2 : 0,
    labels(choice) {
      let boxes = kept.get(choice);
      if (!boxes) {
        const at = spots[Math.floor(choice / 2) % spots.length]!;
        kept.set(choice, (boxes = makers.flatMap((make) => make(at, choice % 2 === 0))));
      }
      return boxes;
    },
  };
}

// ── Labels ──────────────────────────────────────────────────────────────────

const PAD = 7;

function labelBox(linkId: string, rows: Part[][], cx: number, cy: number, color?: string, left?: number): LabelBox {
  const w = Math.max(...rows.map(rowWidth)) + PAD * 2;
  const h = rows.length === 1 ? LABEL_H : rows.length * ROW_H + 6;
  const x = left ?? cx - w / 2;
  const y = cy - h / 2;
  return {
    linkId,
    kind: 'label',
    x,
    y,
    w,
    h,
    ...(color ? { color } : {}),
    rows: rows.map((parts, r) => {
      let at = x + PAD;
      return {
        y: y + (rows.length === 1 ? h / 2 : 3 + ROW_H * (r + 0.5)) + BASE,
        runs: parts.map((p) => {
          const run = { ...p, x: at };
          at += partWidth(p) + GAP;
          return run;
        }),
      };
    }),
  };
}

/** Is there a label's height between neighbouring lanes here? */
function stacked(lanes: readonly Lane[], at: number): boolean {
  const ys = lanes.map((l) => alongLine(l.pts, at).p.y).sort((p, q) => p - q);
  return ys.every((y, i) => i === 0 || y - ys[i - 1]! >= LABEL_H - 0.5) && Math.abs(alongLine(lanes[0]!.pts, at).u.y) < 0.4;
}

/** Where a line crosses the height `y`, nearest to `near`. */
function crossing(pts: readonly Pt[], y: number, near: Pt): Pt | null {
  let best: Pt | null = null;
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1]!, pts[i]!];
    if (a.y === b.y || y < Math.min(a.y, b.y) || y > Math.max(a.y, b.y)) continue;
    const p = { x: a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y), y };
    if (!best || dist(p, near) < dist(best, near)) best = p;
  }
  return best;
}

function laneLabels(lanes: readonly Lane[], headers: { link: Link; row: Part[] }[], at: number, right: boolean): LabelBox[] {
  const out: LabelBox[] = [];
  if (stacked(lanes, at)) {
    const spots = lanes.map((ln) => ({ ln, p: alongLine(ln.pts, at).p }));
    const cx = spots.reduce((s, e) => s + e.p.x, 0) / spots.length;
    for (const { ln } of spots) {
      if (!ln.row.length) continue;
      // One column, each label still centred on its own lane.
      const { p, u } = alongLine(ln.pts, at);
      const y = Math.abs(u.x) > 0.3 ? p.y + ((cx - p.x) * u.y) / u.x : p.y;
      out.push(labelBox(ln.link.id, [ln.row], cx, y, ln.color));
    }
    const top = Math.min(...spots.map((e) => e.p.y));
    headers.forEach((h, i) => out.push(labelBox(h.link.id, [h.row], cx, top - PITCH * (headers.length - i))));
    return out;
  }
  // Upright: a column beside the bundle, in the order the lanes stand.
  const rows: { linkId: string; row: Part[]; ln?: Lane }[] = headers.map((h) => ({ linkId: h.link.id, row: h.row }));
  const near = (ln: Lane) => alongLine(ln.pts, at).p;
  const order = lanes.filter((ln) => ln.row.length);
  rows.push(...order.map((ln) => ({ linkId: ln.link.id, row: ln.row, ln })));
  const mid = lanes.map(near).reduce((s, p) => ({ x: s.x + p.x / lanes.length, y: s.y + p.y / lanes.length }), { x: 0, y: 0 });
  const y0 = mid.y - ((rows.length - 1) / 2) * PITCH;
  const tied = rows.map((r, i) => {
    const y = y0 + i * PITCH;
    return { ...r, y, dot: r.ln ? (crossing(r.ln.pts, y, near(r.ln)) ?? near(r.ln)) : null };
  });
  // Clear of every lane over the height of the column, so no label covers one.
  let edge = right ? -Infinity : Infinity;
  for (const ln of lanes)
    for (const y of [y0 - LABEL_H / 2, ...tied.map((r) => r.y), y0 + (rows.length - 1) * PITCH + LABEL_H / 2]) {
      const x = (crossing(ln.pts, y, near(ln)) ?? near(ln)).x;
      edge = right ? Math.max(edge, x) : Math.min(edge, x);
    }
  const side = edge + (right ? 14 : -14);
  for (const r of tied) {
    const w = rowWidth(r.row) + PAD * 2;
    const box = labelBox(r.linkId, [r.row], 0, r.y, r.ln?.color, right ? side : side - w);
    if (r.dot) box.leader = { d: `M${P(r.dot)}L${f(side)} ${f(r.y)}`, dot: r.dot };
    out.push(box);
  }
  return out;
}

function cardLabels(ln: Lane, rows: Part[][], at: number, right: boolean): LabelBox[] {
  const { p, u } = alongLine(ln.pts, at);
  const box = labelBox(ln.link.id, rows, p.x, p.y, ln.color);
  const cover = Math.min(box.w / Math.max(1e-6, Math.abs(u.x)), box.h / Math.max(1e-6, Math.abs(u.y)));
  if (cover + 28 <= lineLength(ln.pts)) return [box];
  // It would hide the whole cable: beside it instead, or above a level one.
  if (Math.abs(u.y) < 0.4) {
    const y = p.y + (right ? -1 : 1) * (box.h / 2 + 9);
    const moved = labelBox(ln.link.id, rows, p.x, y, ln.color);
    return [{ ...moved, leader: { d: `M${P(p)}L${f(p.x)} ${f(right ? moved.y + moved.h : moved.y)}`, dot: p } }];
  }
  const slope = (Math.abs(u.x / u.y) * box.h) / 2;
  const x = p.x + (right ? 1 : -1) * (14 + slope);
  const moved = labelBox(ln.link.id, rows, 0, p.y, ln.color, right ? x : x - box.w);
  return [{ ...moved, leader: { d: `M${P(p)}L${f(x)} ${f(p.y)}`, dot: p } }];
}

const PORT_H = 13;

/** Port names just outside each device, or null when the run is too short for them. */
function portBoxes(l: Link, pts: Pt[]): LabelBox[] | null {
  const total = lineLength(pts);
  let used = 0;
  const boxes: LabelBox[] = [];
  for (const [raw, line] of [
    [l.sourceInterface, pts],
    [l.targetInterface, [...pts].reverse()],
  ] as const) {
    const t = text(raw, 22);
    if (!t || total === 0) continue;
    const w = textWidth(t, PORT_FONT, false, true) + 8;
    const { u } = alongLine(line, 0);
    const half = Math.min(w / 2 / Math.max(1e-6, Math.abs(u.x)), PORT_H / 2 / Math.max(1e-6, Math.abs(u.y)));
    const { p } = alongLine(line, (half + 13) / total);
    used += half * 2 + 18;
    boxes.push({
      linkId: l.id,
      kind: 'port',
      x: p.x - w / 2,
      y: p.y - PORT_H / 2,
      w,
      h: PORT_H,
      rows: [{ y: p.y + 3.1, runs: [{ x: p.x - w / 2 + 4, text: t, mono: true, muted: true }] }],
    });
  }
  return used > total ? null : boxes;
}

/** What labels keep clear of: each device's artwork and name. */
export function solidBoxes(devices: readonly Device[], o: LinkArtOptions): Rect[] {
  return devices.flatMap((d) => {
    const c = o.project(center(d));
    const { box } = placeDevice(d, o.view, c.x, c.y);
    const name = o.nameBox(d, box);
    return name ? [box, name] : [box];
  });
}

type Mark = Rect & { of?: string };

const CELL = 96;
/** Grid cells are numbered modulo this; far-apart cells sharing a number only cost a compare. */
const WRAP = 4096;

/** Boxes by area, to find what a label would cover without looking at everything. */
class Taken {
  private readonly cells = new Map<number, Mark[]>();
  private each(r: Rect, visit: (key: number) => void): void {
    const x0 = Math.floor(r.x / CELL);
    const y0 = Math.floor(r.y / CELL);
    // A box from a damaged file could span any distance; what it covers past this is moot.
    const x1 = Math.min(x0 + 40, Math.floor((r.x + r.w) / CELL));
    const y1 = Math.min(y0 + 40, Math.floor((r.y + r.h) / CELL));
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) visit((x & (WRAP - 1)) * WRAP + (y & (WRAP - 1)));
  }
  add(r: Mark): void {
    this.each(r, (k) => {
      const cell = this.cells.get(k);
      if (cell) cell.push(r);
      else this.cells.set(k, [r]);
    });
  }
  /** Area covered, near enough to compare two places. */
  cost(r: Rect, own: string): number {
    let sum = 0;
    this.each(r, (k) => {
      const cell = this.cells.get(k);
      if (cell)
        for (const t of cell) {
          const w = Math.min(r.x + r.w, t.x + t.w) - Math.max(r.x, t.x) + 3;
          const h = Math.min(r.y + r.h, t.y + t.h) - Math.max(r.y, t.y) + 3;
          if (w > 1 && h > 1 && t.of !== own) sum += w * h;
        }
    });
    return sum;
  }
}

const MARK_STEP = 40;
const marks = new WeakMap<BundleArt, Mark[]>();

/** Small boxes strung along the middle of each connection. */
function cableMarks(b: BundleArt): Mark[] {
  let out = marks.get(b);
  if (out) return out;
  marks.set(b, (out = []));
  for (const { pts } of b.links.values()) {
    const total = lineLength(pts);
    const step = Math.max(MARK_STEP, total / 40);
    let next = step;
    let before = 0;
    for (let i = 1; i < pts.length; i++) {
      const len = dist(pts[i - 1]!, pts[i]!);
      const u = unit(sub(pts[i]!, pts[i - 1]!));
      for (; next < before + len; next += step) {
        const p = move(pts[i - 1]!, u, next - before);
        out.push({ x: p.x - 2, y: p.y - 2, w: 4, h: 4, of: b.key });
      }
      before += len;
    }
  }
  return out;
}

/**
 * Give every bundle the first label position that covers nothing, else the least bad one.
 * Those in `keep` stay as they are and the rest work around them.
 */
export function placeLabels(all: readonly BundleArt[], solid: () => readonly Rect[] = () => [], keep?: ReadonlyMap<string, LabelBox[]>): Map<string, LabelBox[]> {
  const out = new Map<string, LabelBox[]>();
  if (!all.some((b) => b.choices)) return out;
  const taken = new Taken();
  for (const r of solid()) taken.add(r);
  for (const b of all) for (const r of b.ports) taken.add(r);
  // Other cables weigh little: crossing one beats covering a name, but clear ground beats both.
  for (const b of all) for (const r of cableMarks(b)) taken.add(r);
  if (keep) for (const boxes of keep.values()) for (const r of boxes) taken.add(r);
  for (const b of all) {
    const as = keep?.get(b.key);
    if (as) {
      out.set(b.key, as);
      continue;
    }
    let best: LabelBox[] | null = null;
    let least = Infinity;
    for (let i = 0; i < b.choices && least > 0; i++) {
      const boxes = b.labels(i);
      const cost = boxes.reduce((s, r) => s + taken.cost(r, b.key), 0);
      if (cost < least) [best, least] = [boxes, cost];
    }
    if (!best) continue;
    for (const r of best) taken.add(r);
    out.set(b.key, best);
  }
  return out;
}
