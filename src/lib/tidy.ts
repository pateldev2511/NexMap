/**
 * Tidy up: finish the arrangement the user already made. Pure.
 *
 * Devices that are almost in a row or column are put exactly in it, gaps that are almost
 * equal become equal, and devices or names lying on one another are moved just clear. Nothing
 * is rearranged: what was left of, or above, something else still is, nobody leaves the zone
 * they were put in, and a device that is where it should be is not touched. An arrangement
 * this can't improve comes back as it was, so it is always safe to press.
 */
export interface TidyItem {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Stays put (locked, or simply not part of this), but others line up with it. */
  fixed?: boolean;
  /** What it covers when drawn, artwork and name included. Defaults to its own box. */
  covers?: TidyBox;
}

export interface TidyBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Centres this close belong to one row or column. Well under half a device. */
export const LINE_TOLERANCE = 18;
/** Gaps this close to their average, and within this share of it, are meant to be equal. */
const GAP_TOLERANCE = 22;
const GAP_SHARE = 0.15;
/** The furthest anything is moved at a time to get clear of something else. */
export const MAX_PUSH = 90;
/** Space left between two devices that overlapped. */
const CLEAR = 12;

type Axis = 'x' | 'y';

interface Node {
  item: TidyItem;
  fixed: boolean;
  /** Centre, as it moves. */
  c: Record<Axis, number>;
  from: Record<Axis, number>;
  /** Drawn box relative to the centre. */
  covers: { l: number; r: number; t: number; b: number };
}

/** Consecutive runs of nodes whose centres span no more than the tolerance. */
function linesAlong(nodes: readonly Node[], axis: Axis): Node[][] {
  const sorted = [...nodes].sort((a, b) => a.c[axis] - b.c[axis]);
  const lines: Node[][] = [];
  for (const n of sorted) {
    const line = lines[lines.length - 1];
    if (line && n.c[axis] - line[0]!.c[axis] <= LINE_TOLERANCE) line.push(n);
    else lines.push([n]);
  }
  return lines;
}

/** Where a row or column belongs: on a device that can't move, else where most already are. */
function lineAt(line: readonly Node[], axis: Axis): number {
  const middle = line[Math.floor(line.length / 2)]!.c[axis]; // sorted along this axis
  const pinned = line.filter((n) => n.fixed).map((n) => n.c[axis]);
  if (pinned.length) return pinned.reduce((a, b) => (Math.abs(b - middle) < Math.abs(a - middle) ? b : a));
  const count = new Map<number, number>();
  for (const n of line) count.set(n.c[axis], (count.get(n.c[axis]) ?? 0) + 1);
  const [at, votes] = [...count].sort((a, b) => b[1] - a[1])[0]!;
  if (votes > 1) return at;
  return middle;
}

function alignLines(nodes: readonly Node[], axis: Axis): void {
  for (const line of linesAlong(nodes, axis)) {
    if (line.length < 2) continue;
    const at = lineAt(line, axis);
    for (const n of line) if (!n.fixed) n.c[axis] = at;
  }
}

/** Even out almost-even gaps along each row (`along` = x) or column (`along` = y). */
function evenGaps(nodes: readonly Node[], along: Axis): void {
  const across: Axis = along === 'x' ? 'y' : 'x';
  const shared = new Map<number, number>();
  for (const n of nodes) shared.set(n.c[along], (shared.get(n.c[along]) ?? 0) + 1);
  const lines = new Map<number, Node[]>();
  for (const n of nodes) (lines.get(n.c[across]) ?? lines.set(n.c[across], []).get(n.c[across])!).push(n);
  for (const line of lines.values()) {
    if (line.length < 3) continue;
    line.sort((a, b) => a.c[along] - b.c[along]);
    const first = line[0]!.c[along];
    const step = (line[line.length - 1]!.c[along] - first) / (line.length - 1);
    const even = line.every(
      (n, i) => i === 0 || Math.abs(n.c[along] - line[i - 1]!.c[along] - step) <= Math.min(GAP_TOLERANCE, step * GAP_SHARE),
    );
    // Not at the cost of a line the other way: those are kept.
    const free = line.slice(1, -1).every((n) => !n.fixed && shared.get(n.c[along]) === 1);
    if (even && free) line.forEach((n, i) => (n.c[along] = Math.round(first + step * i)));
  }
}

/** Move devices that lie on one another just clear, the shorter way, keeping their order. */
function separate(nodes: readonly Node[]): void {
  // Of two in each other's way, the one standing in line with others keeps its place.
  const inLine = { x: new Map<number, number>(), y: new Map<number, number>() };
  for (const n of nodes) for (const k of ['x', 'y'] as const) inLine[k].set(n.c[k], (inLine[k].get(n.c[k]) ?? 0) + 1);
  const holding = (n: Node, axis: Axis) => n.fixed || (inLine[axis].get(n.c[axis]) ?? 0) > 1;
  for (let pass = 0; pass < 12; pass++) {
    let moved = false;
    // Only near neighbours in x can overlap: sweep instead of comparing everyone.
    const sorted = [...nodes].sort((a, b) => a.c.x + a.covers.l - (b.c.x + b.covers.l));
    for (let i = 0; i < sorted.length; i++) {
      const a = sorted[i]!;
      for (let j = i + 1; j < sorted.length; j++) {
        const b = sorted[j]!;
        if (b.c.x + b.covers.l >= a.c.x + a.covers.r) break;
        if (a.fixed && b.fixed) continue;
        const overY = Math.min(a.c.y + a.covers.b, b.c.y + b.covers.b) - Math.max(a.c.y + a.covers.t, b.c.y + b.covers.t);
        if (overY <= 1) continue;
        const overX = Math.min(a.c.x + a.covers.r, b.c.x + b.covers.r) - Math.max(a.c.x + a.covers.l, b.c.x + b.covers.l);
        if (overX <= 1) continue;
        const axis: Axis = overX <= overY ? 'x' : 'y';
        const gap = Math.min(overX, overY) + CLEAR;
        const [lo, hi] = a.from[axis] < b.from[axis] || (a.from[axis] === b.from[axis] && a.item.id < b.item.id) ? [a, b] : [b, a];
        const [stayLo, stayHi] = [holding(lo, axis), holding(hi, axis)];
        const share = lo.fixed ? 0 : hi.fixed ? 1 : stayLo === stayHi ? 0.5 : stayLo ? 0 : 1;
        lo.c[axis] -= Math.round(gap * share);
        hi.c[axis] += Math.round(gap * (1 - share));
        moved = true;
      }
    }
    if (!moved) return;
  }
}

const holds = (z: TidyBox, x: number, y: number) => x >= z.x && x <= z.x + z.width && y >= z.y && y <= z.y + z.height;

/** How much of each device lies under or over others. */
function crowding(nodes: readonly Node[]): Map<Node, number> {
  const out = new Map<Node, number>(nodes.map((n) => [n, 0]));
  const sorted = [...nodes].sort((a, b) => a.c.x + a.covers.l - (b.c.x + b.covers.l));
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i]!;
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j]!;
      const w = Math.min(a.c.x + a.covers.r, b.c.x + b.covers.r) - (b.c.x + b.covers.l);
      if (w <= 0) {
        if (b.c.x + b.covers.l >= a.c.x + a.covers.r) break;
        continue;
      }
      const h = Math.min(a.c.y + a.covers.b, b.c.y + b.covers.b) - Math.max(a.c.y + a.covers.t, b.c.y + b.covers.t);
      if (h <= 0) continue;
      out.set(a, out.get(a)! + w * h);
      out.set(b, out.get(b)! + w * h);
    }
  }
  return out;
}

/** Has it changed places with a neighbour in its row or column? */
function jumped(n: Node, nodes: readonly Node[]): boolean {
  if (Math.abs(n.c.x - n.from.x) + Math.abs(n.c.y - n.from.y) <= LINE_TOLERANCE / 2) return false;
  return nodes.some((o) => {
    if (o === n) return false;
    const dx = n.from.x - o.from.x;
    const dy = n.from.y - o.from.y;
    const row = Math.abs(dy) <= LINE_TOLERANCE;
    if (row === Math.abs(dx) <= LINE_TOLERANCE) return false;
    return row ? dx * (n.c.x - o.c.x) <= 0 : dy * (n.c.y - o.c.y) <= 0;
  });
}

function arrange(nodes: readonly Node[]): void {
  alignLines(nodes, 'x');
  alignLines(nodes, 'y');
  evenGaps(nodes, 'x');
  evenGaps(nodes, 'y');
  separate(nodes);
}

/** New top-left corners for the devices that move; empty when it is tidy already. */
export function tidyPositions(
  items: readonly TidyItem[],
  zones: readonly TidyBox[] = [],
): Map<string, { x: number; y: number }> {
  let now = [...items];
  // In a crowded corner one device's move makes room for the next: go on until nothing moves,
  // so that pressing it again has nothing left to do.
  for (let i = 0; i < 12; i++) {
    const step = onePass(now, zones);
    if (step.size === 0) break;
    now = now.map((n) => {
      const to = step.get(n.id);
      if (!to) return n;
      const covers = n.covers && { ...n.covers, x: n.covers.x + to.x - n.x, y: n.covers.y + to.y - n.y };
      return { ...n, ...to, ...(covers ? { covers } : {}) };
    });
  }
  const out = new Map<string, { x: number; y: number }>();
  now.forEach((n, i) => {
    if (n.x !== items[i]!.x || n.y !== items[i]!.y) out.set(n.id, { x: n.x, y: n.y });
  });
  return out;
}

function onePass(items: readonly TidyItem[], zones: readonly TidyBox[]): Map<string, { x: number; y: number }> {
  const nodes = items.map((item): Node => {
    const c = { x: item.x + item.width / 2, y: item.y + item.height / 2 };
    const box = item.covers ?? item;
    return {
      item,
      fixed: !!item.fixed,
      c,
      from: { ...c },
      covers: { l: box.x - c.x, r: box.x + box.width - c.x, t: box.y - c.y, b: box.y + box.height - c.y },
    };
  });
  const crowded = crowding(nodes);
  /** Too far to be a tidy-up, into another zone, or further under something: leave it as it was. */
  const upsets = (n: Node, now: Map<Node, number>) =>
    now.get(n)! > crowded.get(n)! + 0.5 ||
    Math.max(Math.abs(n.c.x - n.from.x), Math.abs(n.c.y - n.from.y)) > MAX_PUSH ||
    zones.some((z) => holds(z, n.from.x, n.from.y) !== holds(z, n.c.x, n.c.y));

  // Whoever can't be moved without upsetting something stays put, and the rest is worked out
  // again around them.
  let done = false;
  for (let round = 0; round < 24 && !done; round++) {
    const before = nodes.map((n) => ({ ...n.c }));
    arrange(nodes);
    const now = crowding(nodes);
    const stuck = nodes.filter((n) => !n.fixed && (upsets(n, now) || jumped(n, nodes)));
    for (const n of stuck) n.fixed = true;
    if (stuck.length) for (const n of nodes) n.c = { ...n.from };
    else done = nodes.every((n, i) => n.c.x === before[i]!.x && n.c.y === before[i]!.y) || round >= 5;
  }
  if (!done) return new Map(); // hopelessly crowded: no change beats a bad one

  const out = new Map<string, { x: number; y: number }>();
  for (const n of nodes) {
    if (n.fixed) continue;
    const at = { x: Math.round(n.c.x - n.item.width / 2), y: Math.round(n.c.y - n.item.height / 2) };
    if (Math.abs(at.x - n.item.x) >= 1 || Math.abs(at.y - n.item.y) >= 1) out.set(n.item.id, at);
  }
  return out;
}

/**
 * Bends of a hand-routed connection after its ends were tidied. A bend that was in line with
 * an end stays in line with it, so a straight leg comes out exactly straight.
 */
export function followBends(
  bends: readonly { x: number; y: number }[],
  ends: readonly { from: { x: number; y: number }; to: { x: number; y: number } }[],
): { x: number; y: number }[] {
  const follow = (v: number, axis: Axis) => {
    const end = ends
      .filter((e) => Math.abs(v - e.from[axis]) <= LINE_TOLERANCE)
      .sort((a, b) => Math.abs(v - a.from[axis]) - Math.abs(v - b.from[axis]))[0];
    return end ? end.to[axis] : v;
  };
  return bends.map((p) => ({ x: follow(p.x, 'x'), y: follow(p.y, 'y') }));
}
