/**
 * Lines between sites that run round the sites, not through them. Pure.
 *
 * Each line leaves its own site by the nearest free side, follows the free space between the
 * others at right angles, and gets a track of its own where several share the way, so that two
 * uplinks of one site can be told apart.
 */
export interface Pt {
  x: number;
  y: number;
}
export interface Rect extends Pt {
  width: number;
  height: number;
}
export interface RouteEnd {
  /** Middle of the device. */
  at: Pt;
  /** The device as drawn, name included. */
  covers: Rect;
  /** The area it stands in; lines leave it across its edge. */
  area: Rect;
  /** Everything else in that area, as drawn. */
  others: readonly Rect[];
}
export interface RouteAsk {
  id: string;
  from: RouteEnd;
  to: RouteEnd;
}

/** Between an area and the lines that pass it. */
export const CLEARANCE = 30;
/** Between two lines on the same way. */
const TRACK = 10;
/** Between lines that leave one device. */
const FAN = 12;
const TURN = 70;
/** Beyond this much looking, the rest of the lines stay straight. */
const MAX_WORK = 40_000_000_000;

const right = (r: Rect) => r.x + r.width;
const bottom = (r: Rect) => r.y + r.height;
type Side = 'up' | 'down' | 'left' | 'right';
interface Exit {
  /** From the device to where the area ends. */
  path: Pt[];
  side: Side;
}

/** The way out of the area: straight if that is free, else round a neighbour. */
function wayOut(end: RouteEnd, side: Side, shift: number): Exit & { cost: number } {
  const { at, covers, area, others } = end;
  const upright = side === 'up' || side === 'down';
  const p: Pt = upright ? { x: at.x + shift, y: at.y } : { x: at.x, y: at.y + shift };
  const edge = { up: area.y, down: bottom(area), left: area.x, right: right(area) }[side];
  const free = (x0: number, y0: number, x1: number, y1: number) =>
    others.every((o) => Math.max(x0, x1) < o.x - 5 || Math.min(x0, x1) > right(o) + 5 || Math.max(y0, y1) < o.y - 5 || Math.min(y0, y1) > bottom(o) + 5);
  const blocked = (path: Pt[]) => path.slice(1).filter((q, i) => !free(path[i]!.x, path[i]!.y, q.x, q.y)).length;
  const long = (path: Pt[]) => path.slice(1).reduce((s, q, i) => s + Math.abs(q.x - path[i]!.x) + Math.abs(q.y - path[i]!.y), 0);
  const straight = [p, upright ? { x: p.x, y: edge } : { x: edge, y: p.y }];
  if (blocked(straight) === 0) return { path: straight, side, cost: long(straight) };
  // Just past the device, along to a gap, and on from there.
  const [ends, step] = upright
    ? [side === 'up' ? covers.y : bottom(covers), side === 'up' ? -12 : 12]
    : [side === 'left' ? covers.x : right(covers), side === 'left' ? -12 : 12];
  const gaps = others.flatMap((o) => (upright ? [o.x - 12, right(o) + 12] : [o.y - 12, bottom(o) + 12]));
  let best: (Exit & { cost: number }) | null = null;
  for (const g of gaps) {
    if (upright ? g < area.x + 6 || g > right(area) - 6 : g < area.y + 6 || g > bottom(area) - 6) continue;
    const path = upright
      ? [p, { x: p.x, y: ends + step }, { x: g, y: ends + step }, { x: g, y: edge }]
      : [p, { x: ends + step, y: p.y }, { x: ends + step, y: g }, { x: edge, y: g }];
    const cost = long(path) + TURN * 2 + blocked(path) * 5000;
    if (!best || cost < best.cost) best = { path, side, cost };
  }
  return best && best.cost < 5000 ? best : { path: straight, side, cost: long(straight) + 5000 };
}

/** A route as a line that turns at every step: horizontal, vertical, horizontal… */
interface Track {
  id: string;
  pts: Pt[];
}

const NODE = 1 << 16;

/** The cheapest right-angled way from `a` to `b` that stays out of every area. */
function along(a: Pt, b: Pt, startUpright: boolean, endUpright: boolean, xs0: readonly number[], ys0: readonly number[], areas: readonly Rect[]): Pt[] | null {
  const lines = (base: readonly number[], ...own: number[]) => [...new Set([...base, ...own])].sort((p, q) => p - q);
  const xs = lines(xs0, a.x, b.x);
  const ys = lines(ys0, a.y, b.y);
  const clear = (x0: number, y0: number, x1: number, y1: number) =>
    areas.every((r) => Math.max(x0, x1) <= r.x || Math.min(x0, x1) >= right(r) || Math.max(y0, y1) <= r.y || Math.min(y0, y1) >= bottom(r));
  const W = xs.length;
  // A state is a crossing and the way it was reached, so that turns can be counted.
  const goal = { i: xs.indexOf(b.x), j: ys.indexOf(b.y) };
  const first = { i: xs.indexOf(a.x), j: ys.indexOf(a.y) };
  const cost = new Map<number, number>();
  const came = new Map<number, number>();
  const heap: [number, number][] = [];
  const push = (f: number, s: number) => {
    heap.push([f, s]);
    let c = heap.length - 1;
    while (c > 0) {
      const p = (c - 1) >> 1;
      if (heap[p]![0] <= heap[c]![0]) break;
      [heap[p], heap[c]] = [heap[c]!, heap[p]!];
      c = p;
    }
  };
  const pop = () => {
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      for (let c = 0; ; ) {
        let s = c;
        for (const k of [2 * c + 1, 2 * c + 2]) if (k < heap.length && heap[k]![0] < heap[s]![0]) s = k;
        if (s === c) break;
        [heap[s], heap[c]] = [heap[c]!, heap[s]!];
        c = s;
      }
    }
    return top;
  };
  const key = (i: number, j: number, upright: number) => (j * W + i) * 2 + upright;
  const ahead = (i: number, j: number) => Math.abs(xs[i]! - b.x) + Math.abs(ys[j]! - b.y);
  const start = key(first.i, first.j, startUpright ? 1 : 0);
  cost.set(start, 0);
  push(ahead(first.i, first.j), start);
  let end = -1;
  while (heap.length > 0) {
    const [f, s] = pop();
    const upright = s % 2;
    const cell = (s - upright) / 2;
    const i = cell % W;
    const j = (cell - i) / W;
    const g = cost.get(s)!;
    if (f > g + ahead(i, j) + (TURN + 1) * 2) continue;
    if (i === goal.i && j === goal.j) {
      end = s;
      break;
    }
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const [ni, nj] = [i + di, j + dj];
      if (ni < 0 || nj < 0 || ni >= W || nj >= ys.length) continue;
      if (!clear(xs[i]!, ys[j]!, xs[ni]!, ys[nj]!)) continue;
      const up = dj !== 0 ? 1 : 0;
      const last = ni === goal.i && nj === goal.j && (up === 1) !== endUpright ? TURN : 0;
      const c = g + Math.abs(xs[ni]! - xs[i]!) + Math.abs(ys[nj]! - ys[j]!) + (up === upright ? 0 : TURN) + last;
      const n = key(ni, nj, up);
      if (c < (cost.get(n) ?? Infinity)) {
        cost.set(n, c);
        came.set(n, s);
        push(c + ahead(ni, nj), n);
      }
    }
  }
  if (end < 0) return null;
  const out: Pt[] = [];
  for (let s: number | undefined = end; s !== undefined; s = came.get(s)) {
    const cell = (s - (s % 2)) / 2;
    out.push({ x: xs[cell % W]!, y: ys[Math.floor(cell / W)]! });
  }
  return out.reverse();
}

/** Without the points a line passes straight through, or stands still on. */
export function straightened(pts: readonly Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) {
    const [a, b] = [out[out.length - 2], out[out.length - 1]];
    if (b && b.x === p.x && b.y === p.y) continue;
    if (a && b && ((a.x === b.x && b.x === p.x) || (a.y === b.y && b.y === p.y))) out.pop();
    out.push(p);
  }
  return out;
}

/** Lines that lie on one another, side by side. The first and last leg stay on their device. */
function sideBySide(tracks: Track[], room: number): void {
  interface Leg {
    t: Track;
    i: number;
    from: number;
    to: number;
  }
  const ways = new Map<string, Leg[]>();
  for (const t of tracks)
    for (let i = 1; i < t.pts.length - 2; i++) {
      const [p, q] = [t.pts[i]!, t.pts[i + 1]!];
      const flat = p.y === q.y;
      const way = flat ? `h${p.y}` : `v${p.x}`;
      const [from, to] = flat ? [Math.min(p.x, q.x), Math.max(p.x, q.x)] : [Math.min(p.y, q.y), Math.max(p.y, q.y)];
      (ways.get(way) ?? ways.set(way, []).get(way)!).push({ t, i, from, to });
    }
  const moves: { leg: Leg; flat: boolean; by: number }[] = [];
  for (const [way, legs] of ways) {
    legs.sort((a, b) => a.from - b.from || a.to - b.to);
    const ends: number[] = [];
    const lane = legs.map((l) => {
      let k = ends.findIndex((e) => e < l.from - TRACK);
      if (k < 0) k = ends.length;
      ends[k] = l.to;
      return k;
    });
    const step = Math.min(TRACK, (room * 2) / Math.max(1, ends.length - 1));
    legs.forEach((leg, n) => moves.push({ leg, flat: way.startsWith('h'), by: Math.round((lane[n]! - (ends.length - 1) / 2) * step) }));
  }
  for (const { leg, flat, by } of moves)
    for (const k of [leg.i, leg.i + 1]) leg.t.pts[k] = flat ? { ...leg.t.pts[k]!, y: leg.t.pts[k]!.y + by } : { ...leg.t.pts[k]!, x: leg.t.pts[k]!.x + by };
}

/** Bends for each line, by id. Lines there is no time or no way for are left out: they stay straight. */
export function routeBetween(asks: readonly RouteAsk[], areas: readonly Rect[]): Map<string, Pt[]> {
  const edges = (of: (r: Rect) => [number, number]) => [...new Set(areas.flatMap(of))].filter((v) => Number.isFinite(v));
  const xs = edges((r) => [r.x - CLEARANCE, right(r) + CLEARANCE]);
  const ys = edges((r) => [r.y - CLEARANCE, bottom(r) + CLEARANCE]);
  const out = new Map<string, Pt[]>();
  if (asks.length * xs.length * ys.length * areas.length > MAX_WORK || xs.length >= NODE) return out;

  const index = new Map(asks.map((a, i) => [a.id, i]));
  // Which side of a device each line leaves by, so that those on one side can fan out.
  const sides = asks.map(({ from, to }) => {
    const choose = (e: RouteEnd, o: RouteEnd): Side => {
      const [dx, dy] = [o.at.x - e.at.x, o.at.y - e.at.y];
      const against = { up: Math.max(0, dy), down: Math.max(0, -dy), left: Math.max(0, dx), right: Math.max(0, -dx) };
      const all = (['up', 'down', 'left', 'right'] as const).map((s) => wayOut(e, s, 0));
      return all.reduce((a, b) => (b.cost + against[b.side] * 0.6 < a.cost + against[a.side] * 0.6 ? b : a)).side;
    };
    return { from: choose(from, to), to: choose(to, from) };
  });
  const fan = new Map<string, { ask: number; end: 'from' | 'to'; toward: number }[]>();
  asks.forEach((a, i) => {
    for (const end of ['from', 'to'] as const) {
      const [e, o] = end === 'from' ? [a.from, a.to] : [a.to, a.from];
      const side = sides[i]![end];
      const k = `${e.at.x},${e.at.y},${side}`;
      (fan.get(k) ?? fan.set(k, []).get(k)!).push({ ask: i, end, toward: side === 'up' || side === 'down' ? o.at.x : o.at.y });
    }
  });
  const shift = asks.map(() => ({ from: 0, to: 0 }));
  for (const list of fan.values()) {
    list.sort((p, q) => p.toward - q.toward || p.ask - q.ask);
    list.forEach((l, k) => (shift[l.ask]![l.end] = Math.round((k - (list.length - 1) / 2) * FAN)));
  }

  const beyond = (e: Exit): Pt => {
    const p = e.path[e.path.length - 1]!;
    const d = CLEARANCE;
    return { up: { x: p.x, y: p.y - d }, down: { x: p.x, y: p.y + d }, left: { x: p.x - d, y: p.y }, right: { x: p.x + d, y: p.y } }[e.side];
  };
  const tracks: Track[] = [];
  asks.forEach((ask, i) => {
    const a = wayOut(ask.from, sides[i]!.from, shift[i]!.from);
    const b = wayOut(ask.to, sides[i]!.to, shift[i]!.to);
    const upright = (e: Exit) => e.side === 'up' || e.side === 'down';
    const way = along(beyond(a), beyond(b), upright(a), upright(b), xs, ys, areas);
    if (way) tracks.push({ id: ask.id, pts: straightened([...a.path, ...way, ...[...b.path].reverse()]) });
  });
  sideBySide(tracks, CLEARANCE - 8);
  for (const t of tracks) {
    const i = index.get(t.id)!;
    const pts = straightened(t.pts);
    // A line is drawn from the middle of its device. One that leaves beside that bends just outside it.
    const leaves = (end: 'from' | 'to', p: Pt): Pt[] => {
      if (shift[i]![end] === 0) return [];
      const c = asks[i]![end].covers;
      return [{ up: { x: p.x, y: c.y - 4 }, down: { x: p.x, y: bottom(c) + 4 }, left: { x: c.x - 4, y: p.y }, right: { x: right(c) + 4, y: p.y } }[sides[i]![end]]];
    };
    out.set(t.id, [...leaves('from', pts[0]!), ...pts.slice(1, -1), ...leaves('to', pts[pts.length - 1]!)].map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })));
  }
  return out;
}
