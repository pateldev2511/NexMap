/**
 * Arrange a design by site: the devices of a site together, sites side by side with room for
 * the lines between them, and those lines round the sites. Pure.
 *
 * What is locked stays exactly where it is, and its site is built round it. A site whose devices
 * already stand together keeps its own arrangement (unless `redo`), and once the sites stand
 * apart from each other they keep their places: a small edit moves only what it has to.
 */
import type { DeviceType } from '@/model/types';
import { autoLayoutPositions } from './layout';
import { routeBetween, type Pt, type Rect, type RouteAsk } from './siteRoutes';

export interface SiteNode {
  id: string;
  type: DeviceType;
  name: string;
  /** '' for a device without a site. */
  site: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** As drawn, name included. */
  covers: Rect;
  fixed?: boolean;
}

export interface SiteWire {
  id: string;
  sourceId: string;
  targetId: string;
  waypoints?: readonly Pt[];
  /** Its bends may not be changed. */
  fixed?: boolean;
}

export interface SiteLayoutOptions {
  /** Site keys in the order they are to be read. */
  order: readonly string[];
  /** Arrange the devices inside each site again, also where they stand together. */
  redo?: boolean;
  /** Notes and zones that nothing is put on. */
  keepClear?: readonly Rect[];
}

export interface SiteLayout {
  moves: Map<string, Pt>;
  /** The area of each site, for a frame round it. None for devices without a site. */
  frames: Map<string, Rect>;
  /** New bends; an empty list makes a line straight. */
  bends: Map<string, Pt[]>;
  /** Lines between sites that were left straight, because there are too many or no way round. */
  straight: number;
}

const GRID = 16;
const PAD = 32;
/** Above the devices, where the name of the site is. */
const PAD_TOP = 56;
const GAP_X = 128;
const MAX_ROW = 1100;
/** What stands outside every site, on top of the drawing. */
const OUTSIDE: ReadonlySet<DeviceType> = new Set<DeviceType>(['isp', 'cloud', 'internet-gateway', 'vpc']);

const snap = (v: number) => Math.round(v / GRID) * GRID;
const right = (r: Rect) => r.x + r.width;
const bottom = (r: Rect) => r.y + r.height;
const touching = (a: Rect, b: Rect, gx = 0, gy = gx) =>
  a.x < right(b) + gx && b.x < right(a) + gx && a.y < bottom(b) + gy && b.y < bottom(a) + gy;

function around(rects: readonly Rect[]): Rect {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const r of rects) {
    x0 = Math.min(x0, r.x);
    y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, right(r));
    y1 = Math.max(y1, bottom(r));
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

const grown = (r: Rect, framed: boolean): Rect =>
  framed
    ? { x: r.x - PAD, y: r.y - PAD_TOP, width: r.width + PAD * 2, height: r.height + PAD_TOP + PAD }
    : { x: r.x - 8, y: r.y - 8, width: r.width + 16, height: r.height + 16 };

interface Block {
  key: string;
  framed: boolean;
  nodes: SiteNode[];
  /** Where each device goes inside the block, before the block itself is placed. */
  at: Map<string, Pt>;
  /** The area at those places. */
  area: Rect;
  /** Holds something locked: it can't be moved as a whole. */
  fixed: boolean;
  /** Its devices stand together, with nothing of another site between them. */
  together: boolean;
}

const coversAt = (n: SiteNode, p: Pt): Rect => ({ ...n.covers, x: n.covers.x + p.x - n.x, y: n.covers.y + p.y - n.y });

/** Move boxes right or down, in the order given, until none lies on one before it. */
function settle(rects: Rect[], pinned: (i: number) => boolean, solid: readonly Rect[], gx: number, gy: number): void {
  const taken = [...solid];
  rects.forEach((r, i) => {
    if (pinned(i)) taken.push(r);
  });
  rects.forEach((r, i) => {
    if (pinned(i)) return;
    let now = r;
    // Each step clears one box for good, so this ends; the count only guards against rounding.
    for (let k = 0; k < taken.length + 1; k++) {
      const hits = taken.filter((t) => touching(now, t, gx, gy));
      if (hits.length === 0) break;
      const x = snap(Math.max(...hits.map(right)) + gx + GRID / 2);
      const y = snap(Math.max(...hits.map(bottom)) + gy + GRID / 2);
      now = x - now.x <= y - now.y ? { ...now, x } : { ...now, y };
    }
    rects[i] = now;
    taken.push(now);
  });
}

/** The devices of one site, arranged by what is connected to what, no row wider than `maxRow`. */
export function arrange(
  nodes: readonly Pick<SiteNode, 'id' | 'type' | 'name' | 'x' | 'y' | 'covers'>[],
  wires: readonly Pick<SiteWire, 'sourceId' | 'targetId'>[],
  maxRow = MAX_ROW,
  gaps = { hGap: 48, vGap: 100 },
): Map<string, Pt> {
  // Laid out as large as they are drawn, or long names would lie on each other.
  const pos = autoLayoutPositions(
    nodes.map((n) => ({ id: n.id, type: n.type, name: n.name, width: n.covers.width, height: n.covers.height })),
    [...wires],
    { ...gaps, compGap: 64, rowWidth: maxRow, maxRow, grid: 1, margin: 0 },
  );
  const at = new Map<string, Pt>();
  for (const n of nodes) {
    const p = pos.get(n.id)!;
    at.set(n.id, { x: p.x + (n.x - n.covers.x), y: p.y + (n.y - n.covers.y) });
  }
  return at;
}

function toBlock(key: string, framed: boolean, nodes: SiteNode[], all: readonly SiteNode[], wires: readonly SiteWire[], redo: boolean): Block {
  const now = around(nodes.map((n) => n.covers));
  const own = new Set(nodes.map((n) => n.id));
  const pinned = nodes.filter((n) => n.fixed);
  const crowded = nodes.some((a, i) => nodes.slice(i + 1).some((b) => touching(a.covers, b.covers, -4)));
  const together = !crowded && all.every((o) => own.has(o.id) || !touching(o.covers, now));
  let at = new Map(nodes.map((n): [string, Pt] => [n.id, { x: n.x, y: n.y }]));
  if ((redo || !together) && pinned.length < nodes.length) {
    at = arrange(nodes, wires.filter((w) => own.has(w.sourceId) && own.has(w.targetId)));
    // Built round what is locked: the first locked device decides where, the others stay as they are.
    const first = pinned[0];
    const to = first ? { x: first.x - at.get(first.id)!.x, y: first.y - at.get(first.id)!.y } : { x: 0, y: 0 };
    for (const n of nodes) at.set(n.id, n.fixed ? { x: n.x, y: n.y } : { x: at.get(n.id)!.x + to.x, y: at.get(n.id)!.y + to.y });
    if (pinned.length > 0) {
      const free = nodes.filter((n) => !n.fixed);
      const rects = free.map((n) => coversAt(n, at.get(n.id)!));
      settle(rects, () => false, pinned.map((n) => n.covers), 24, 24);
      free.forEach((n, i) => at.set(n.id, { x: rects[i]!.x + n.x - n.covers.x, y: rects[i]!.y + n.y - n.covers.y }));
    }
  }
  const area = grown(around(nodes.map((n) => coversAt(n, at.get(n.id)!))), framed);
  return { key, framed, nodes, at, area, fixed: pinned.length > 0, together };
}

/** Rows of blocks: what joins the others first, then the rest in reading order. */
function shelves(blocks: Block[], order: readonly string[], degree: ReadonlyMap<string, number>, origin: Pt, gapY: number): void {
  const place = new Map(order.map((k, i) => [k, i]));
  const outside = blocks.filter((b) => b.key === '' && b.nodes.every((n) => OUTSIDE.has(n.type)));
  const inner = blocks.filter((b) => !outside.includes(b));
  const links = inner.map((b) => degree.get(b.key) ?? 0).sort((a, b) => a - b);
  const usual = links[Math.floor((links.length - 1) / 2)] ?? 0;
  const hub = (b: Block) => b.key !== '' && inner.length > 3 && (degree.get(b.key) ?? 0) > Math.max(1, usual * 1.5);
  const rank = (b: Block) => (hub(b) ? 0 : b.key === '' ? 2 : 1);
  inner.sort((a, b) => rank(a) - rank(b) || (place.get(a.key) ?? 1e9) - (place.get(b.key) ?? 1e9));
  const total = inner.reduce((s, b) => s + (b.area.width + GAP_X) * (b.area.height + gapY), 0);
  const width = Math.max(1200, ...inner.map((b) => b.area.width), Math.sqrt(total * 1.6));
  const wide = (row: Block[]) => row.reduce((s, b) => s + b.area.width + GAP_X, -GAP_X);
  /** In as few rows as fit, about as many in each. */
  const rowsOf = (list: Block[]): Block[][] => {
    for (let n = Math.max(1, Math.ceil(wide(list) / width)); n < list.length; n++) {
      const size = Math.ceil(list.length / n);
      const made = Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
      if (made.every((r) => wide(r) <= width)) return made;
    }
    return list.map((b) => [b]);
  };
  const hubs = inner.filter(hub);
  const others = inner.filter((b) => !hub(b));
  const rows = others.length > 2 ? [...rowsOf(hubs), ...rowsOf(others)] : rowsOf(inner);
  if (outside.length > 0) rows.unshift(outside);
  const widest = Math.max(...rows.map(wide));
  let y = origin.y;
  for (const row of rows) {
    let at = origin.x + (row === outside ? (widest - wide(row)) / 2 : 0);
    for (const b of row) {
      b.area = { ...b.area, x: snap(at), y: snap(y) };
      at += b.area.width + GAP_X;
    }
    y += Math.max(...row.map((b) => b.area.height)) + gapY;
  }
}

export function layoutBySite(nodes: readonly SiteNode[], wires: readonly SiteWire[], opts: SiteLayoutOptions): SiteLayout {
  const none: SiteLayout = { moves: new Map(), frames: new Map(), bends: new Map(), straight: 0 };
  if (nodes.length === 0) return none;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const drawn = wires.filter((w) => byId.has(w.sourceId) && byId.has(w.targetId));
  const siteOf = (id: string) => byId.get(id)!.site;
  const between = drawn.filter((w) => siteOf(w.sourceId) !== siteOf(w.targetId));
  const degree = new Map<string, number>();
  for (const w of between) for (const id of [w.sourceId, w.targetId]) degree.set(siteOf(id), (degree.get(siteOf(id)) ?? 0) + 1);

  // Providers and clouds stand by themselves; anything else without a site is a group of its own.
  const groups = new Map<string, SiteNode[]>();
  for (const n of nodes) {
    const k = n.site === '' ? (OUTSIDE.has(n.type) ? ' out' : ' none') : n.site;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(n);
  }
  const inside = new Map<string, SiteWire[]>();
  for (const w of drawn) if (siteOf(w.sourceId) === siteOf(w.targetId)) (inside.get(siteOf(w.sourceId)) ?? inside.set(siteOf(w.sourceId), []).get(siteOf(w.sourceId))!).push(w);
  const blocks = [...groups].map(([k, own]) => {
    const key = own[0]!.site;
    return toBlock(key, !k.startsWith(' '), own, nodes, inside.get(key) ?? [], !!opts.redo);
  });
  const home = blocks.map((b) => b.area);

  // Room for every line between the rows, up to a point.
  const gapY = Math.min(280, 120 + 10 * Math.ceil(between.length / Math.max(1, Math.ceil(Math.sqrt(blocks.length)))));
  const stand = blocks.filter((b) => b.together && !b.fixed).length;
  const free = blocks.filter((b) => !b.fixed);
  const solid = [...(opts.keepClear ?? [])];
  if (stand * 2 < free.length || opts.redo) {
    const all = around(nodes.map((n) => n.covers));
    shelves(free, opts.order, degree, { x: snap(all.x), y: snap(all.y) }, gapY);
  } else {
    // Sites have their places. New ones go below, in the order they are read.
    const loose = free.filter((b) => !b.together);
    if (loose.length > 0) {
      const all = around(blocks.filter((b) => !loose.includes(b)).map((b) => b.area));
      shelves(loose, opts.order, degree, { x: snap(all.x), y: snap(bottom(all) + gapY) }, gapY);
    }
  }
  const sorted = [...blocks].sort((a, b) => Number(b.fixed) - Number(a.fixed) || a.area.y - b.area.y || a.area.x - b.area.x);
  const areas = sorted.map((b) => b.area);
  // Sites that were given their places by hand may stand closer than new ones are put.
  settle(areas, (i) => sorted[i]!.fixed, solid, 48, 48);
  sorted.forEach((b, i) => (b.area = areas[i]!));

  const to = new Map<string, Pt>();
  blocks.forEach((b, i) => {
    const by = { x: b.area.x - home[i]!.x, y: b.area.y - home[i]!.y };
    for (const n of b.nodes) {
      const p = b.at.get(n.id)!;
      to.set(n.id, n.fixed ? { x: n.x, y: n.y } : { x: Math.round(p.x + by.x), y: Math.round(p.y + by.y) });
    }
  });
  // Something locked in the middle of another site: what is free makes room for it.
  const pinned = nodes.filter((n) => n.fixed);
  for (const n of pinned.length > 0 ? nodes : []) {
    if (n.fixed) continue;
    const here = coversAt(n, to.get(n.id)!);
    if (!pinned.some((p) => p.site !== n.site && touching(here, p.covers))) continue;
    const rest = nodes.filter((o) => o !== n).map((o) => coversAt(o, to.get(o.id)!));
    const box = [here];
    settle(box, () => false, rest, 24, 24);
    to.set(n.id, { x: box[0]!.x + n.x - n.covers.x, y: box[0]!.y + n.y - n.covers.y });
  }

  const out: SiteLayout = { ...none, moves: new Map(), frames: new Map(), bends: new Map() };
  const covers = new Map(nodes.map((n) => [n.id, coversAt(n, to.get(n.id)!)]));
  for (const n of nodes) {
    const p = to.get(n.id)!;
    if (p.x !== n.x || p.y !== n.y) out.moves.set(n.id, p);
  }
  const areaOf = new Map<string, { area: Rect; block: Block }>();
  const allAreas = blocks.map((b) => {
    const area = grown(around(b.nodes.map((n) => covers.get(n.id)!)), b.framed);
    if (b.framed) out.frames.set(b.key, area);
    for (const n of b.nodes) areaOf.set(n.id, { area, block: b });
    return area;
  });

  // Lines inside a site move with it, or start afresh with a new arrangement.
  const moved = (id: string) => out.moves.has(id);
  const by = (id: string) => ({ x: to.get(id)!.x - byId.get(id)!.x, y: to.get(id)!.y - byId.get(id)!.y });
  for (const w of drawn) {
    if (w.fixed || !w.waypoints?.length || siteOf(w.sourceId) !== siteOf(w.targetId)) continue;
    if (!moved(w.sourceId) && !moved(w.targetId)) continue;
    const [a, b] = [by(w.sourceId), by(w.targetId)];
    out.bends.set(w.id, a.x === b.x && a.y === b.y ? w.waypoints.map((p) => ({ x: p.x + a.x, y: p.y + a.y })) : []);
  }

  // A line between sites goes a new way when either end moved, or when it now runs through a site.
  const mids = (w: SiteWire) => {
    const c = (id: string): Pt => ({ x: to.get(id)!.x + byId.get(id)!.width / 2, y: to.get(id)!.y + byId.get(id)!.height / 2 });
    return [c(w.sourceId), ...(w.waypoints ?? []), c(w.targetId)];
  };
  const through = (w: SiteWire) => {
    const [own, theirs] = [areaOf.get(w.sourceId)!.area, areaOf.get(w.targetId)!.area];
    const pts = mids(w);
    return allAreas.some((r) => r !== own && r !== theirs && pts.slice(1).some((q, i) => crosses(pts[i]!, q, r)));
  };
  const asked = between.filter((w) => !w.fixed && (moved(w.sourceId) || moved(w.targetId) || through(w)));
  const end = (id: string) => {
    const { area, block } = areaOf.get(id)!;
    const n = byId.get(id)!;
    return {
      at: { x: to.get(id)!.x + n.width / 2, y: to.get(id)!.y + n.height / 2 },
      covers: covers.get(id)!,
      area,
      others: block.nodes.filter((o) => o.id !== id).map((o) => covers.get(o.id)!),
    };
  };
  const asks = asked.map((w): RouteAsk => ({ id: w.id, from: end(w.sourceId), to: end(w.targetId) }));
  const ways = routeBetween(asks, allAreas);
  for (const w of asked) {
    const way = ways.get(w.id);
    if (!way) out.straight++;
    out.bends.set(w.id, way ?? []);
  }
  for (const w of drawn) {
    const b = out.bends.get(w.id);
    if (b && sameBends(b, w.waypoints ?? [])) out.bends.delete(w.id);
  }
  return out;
}

const sameBends = (a: readonly Pt[], b: readonly Pt[]) => a.length === b.length && a.every((p, i) => p.x === b[i]!.x && p.y === b[i]!.y);

/** Does a straight line cross an area? */
function crosses(a: Pt, b: Pt, r: Rect): boolean {
  let [t0, t1] = [0, 1];
  for (const [o, d, lo, hi] of [[a.x, b.x - a.x, r.x, right(r)], [a.y, b.y - a.y, r.y, bottom(r)]] as const) {
    if (d === 0) {
      if (o <= lo || o >= hi) return false;
      continue;
    }
    const [p, q] = [(lo - o) / d, (hi - o) / d];
    t0 = Math.max(t0, Math.min(p, q));
    t1 = Math.min(t1, Math.max(p, q));
  }
  return t0 < t1;
}

