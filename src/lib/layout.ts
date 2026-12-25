/**
 * First positions for devices that have none yet (NexText adds them in bulk). It arranges
 * from scratch, so it is never for devices a user has already placed: that is lib/tidy.
 * Pure.
 *
 * Drawn the way networks are read: for each connected component, the way in goes on top
 * (internet, else firewall, else router, else the best-connected device), each hop away
 * from it is one row down, and rows are ordered so links cross as little as possible.
 * Disconnected components are shelf-packed into rows so the whole scene stays compact. Output is deterministic for a given input order.
 */
import type { DeviceType } from '@/model/types';

export interface LayoutNode {
  id: string;
  /** Decides what goes on top. Absent → by connections alone. */
  type?: DeviceType;
  /** "fw-01" and "fw-02" are a pair, and belong on one row. */
  name?: string;
  width: number;
  height: number;
}

export interface LayoutLink {
  sourceId: string;
  targetId: string;
}

export interface LayoutOptions {
  /** Horizontal gap between nodes in a layer. */
  hGap?: number;
  /** Vertical gap between layers. */
  vGap?: number;
  /** Gap between disconnected components. */
  compGap?: number;
  /** Wrap component packing to a new row past this width. */
  rowWidth?: number;
  /** A row wider than this goes on in the next one, set between the devices above it. */
  maxRow?: number;
  /** Grid size to snap final coordinates to. */
  grid?: number;
  /** Margin from the origin. */
  margin?: number;
}

export function autoLayoutPositions(
  nodes: LayoutNode[],
  links: LayoutLink[],
  opts: LayoutOptions = {},
): Map<string, { x: number; y: number }> {
  // Room for the names above devices and the labels on the cables between them.
  const hGap = opts.hGap ?? 104;
  const vGap = opts.vGap ?? 152;
  const compGap = opts.compGap ?? 128;
  const rowWidth = opts.rowWidth ?? 1400;
  const grid = opts.grid ?? 16;
  const margin = opts.margin ?? 40;
  const maxRow = opts.maxRow ?? Infinity;

  const pos = new Map<string, { x: number; y: number }>();
  if (nodes.length === 0) return pos;

  const byId = new Map(nodes.map((n) => [n.id, n]));
  const order = new Map(nodes.map((n, i) => [n.id, i]));

  // Undirected adjacency (layout ignores link direction).
  const adj = new Map<string, Set<string>>();
  for (const n of nodes) adj.set(n.id, new Set());
  for (const l of links) {
    if (!byId.has(l.sourceId) || !byId.has(l.targetId)) continue;
    if (l.sourceId === l.targetId) continue;
    adj.get(l.sourceId)!.add(l.targetId);
    adj.get(l.targetId)!.add(l.sourceId);
  }

  // Connected components (preserve input order for determinism).
  const seen = new Set<string>();
  const components: string[][] = [];
  for (const n of nodes) {
    if (seen.has(n.id)) continue;
    const comp: string[] = [];
    const stack = [n.id];
    seen.add(n.id);
    while (stack.length) {
      const id = stack.pop()!;
      comp.push(id);
      for (const m of adj.get(id)!) {
        if (!seen.has(m)) {
          seen.add(m);
          stack.push(m);
        }
      }
    }
    // Side by side in the order they were given: ids are random, and would shuffle them.
    comp.sort((a, b) => order.get(a)! - order.get(b)!);
    components.push(comp);
  }

  /** What the component hangs from: every internet node, or one edge device and its twins. */
  function topRow(comp: string[]): string[] {
    const typeOf = (id: string) => byId.get(id)!.type;
    const internet = comp.some((id) => TOP_TYPES.slice(0, 2).flat().includes(typeOf(id)!));
    // Routers that lead only to the firewalls stand outside them: the way out, undrawn.
    const outside = comp.filter(
      (id) =>
        typeOf(id) === 'router' &&
        [...adj.get(id)!].some((n) => typeOf(n) === 'firewall') &&
        [...adj.get(id)!].every((n) => typeOf(n) === 'firewall' || typeOf(n) === 'router'),
    );
    if (!internet && outside.length > 0) return outside;
    for (const types of TOP_TYPES) {
      const found = comp.filter((id) => types.includes(byId.get(id)!.type!));
      if (found.length === 0) continue;
      if (types === TOP_TYPES[0]) return found;
      const top = busiest(found);
      const others = (id: string, twin: string) => [...adj.get(id)!].filter((n) => n !== twin).sort().join();
      return found.filter((id) => id === top || others(id, top) === others(top, id) || paired(byId.get(id)!, byId.get(top)!));
    }
    return [busiest(comp)];
  }

  /** The best-connected of `ids`; the first given wins a tie. */
  function busiest(ids: string[]): string {
    return ids.reduce((best, id) => (adj.get(id)!.size > adj.get(best)!.size ? id : best));
  }

  function layoutComponent(comp: string[]): {
    local: Map<string, { x: number; y: number }>;
    w: number;
    h: number;
  } {
    const local = new Map<string, { x: number; y: number }>();
    if (comp.length === 1) {
      const n = byId.get(comp[0]!)!;
      local.set(comp[0]!, { x: 0, y: 0 });
      return { local, w: n.width, h: n.height };
    }

    const depth = new Map<string, number>(topRow(comp).map((id) => [id, 0]));
    const queue = [...depth.keys()];
    while (queue.length) {
      const id = queue.shift()!;
      for (const m of adj.get(id)!) {
        if (!depth.has(m)) {
          depth.set(m, depth.get(id)! + 1);
          queue.push(m);
        }
      }
    }

    const maxDepth = Math.max(...depth.values());
    const drawn: string[][] = Array.from({ length: maxDepth + 1 }, () => []);
    for (const id of comp) drawn[depth.get(id)!]!.push(id);
    const ordered = orderRows(drawn, adj);
    const parts = ordered.map((row) => wrapRow(row, (id) => byId.get(id)!.width + hGap, maxRow));
    const layers = parts.flat();
    // The rows after the first of a long one hang on the same devices, so they stay close.
    const continued = parts.flatMap((p) => p.map((_, i) => i < p.length - 1));

    const rowH = layers.map((layer) =>
      Math.max(...layer.map((id) => byId.get(id)!.height)),
    );
    // Neighbours cabled to each other stand further apart, for the label in between.
    const gapAfter = (layer: string[], i: number) =>
      i === layer.length - 1 ? 0 : adj.get(layer[i]!)!.has(layer[i + 1]!) ? hGap * 2 : hGap;
    const layerW = layers.map((layer) => layer.reduce((s, id, i) => s + byId.get(id)!.width + gapAfter(layer, i), 0));
    const compW = Math.max(...layerW);

    let y = 0;
    for (let d = 0; d < layers.length; d++) {
      // As long as the row above it goes on from: half a step aside, or its links run behind that one.
      const under = d > 0 && continued[d - 1] && layers[d]!.length % 2 === layers[d - 1]!.length % 2;
      let x = (compW - layerW[d]!) / 2 + (under ? (byId.get(layers[d]![0]!)!.width + hGap) / 2 : 0);
      for (const [i, id] of layers[d]!.entries()) {
        local.set(id, { x, y });
        x += byId.get(id)!.width + gapAfter(layers[d]!, i);
      }
      y += rowH[d]! + (continued[d] ? vGap * 0.6 : vGap);
    }
    return { local, w: compW, h: Math.max(0, y - vGap) };
  }

  const laid = components.map(layoutComponent);

  // Shelf-pack components into rows.
  let cursorX = 0;
  let cursorY = 0;
  let rowMaxH = 0;
  for (let i = 0; i < components.length; i++) {
    const { local, w, h } = laid[i]!;
    if (cursorX > 0 && cursorX + w > rowWidth) {
      cursorX = 0;
      cursorY += rowMaxH + compGap;
      rowMaxH = 0;
    }
    for (const [id, p] of local) pos.set(id, { x: cursorX + p.x, y: cursorY + p.y });
    cursorX += w + compGap;
    rowMaxH = Math.max(rowMaxH, h);
  }

  // Normalize to a margin and snap to grid.
  let minX = Infinity;
  let minY = Infinity;
  for (const p of pos.values()) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
  }
  for (const [id, p] of pos) {
    pos.set(id, {
      x: Math.round((p.x - minX + margin) / grid) * grid,
      y: Math.round((p.y - minY + margin) / grid) * grid,
    });
  }
  return pos;
}

/** A row in as many parts of about the same length as it takes to keep each this short. */
function wrapRow(row: string[], step: (id: string) => number, max: number): string[][] {
  const wide = row.reduce((s, id) => s + step(id), 0);
  const n = Math.min(row.length, Math.ceil(wide / max));
  if (!(n > 1)) return [row];
  const size = Math.ceil(row.length / n);
  return Array.from({ length: Math.ceil(row.length / size) }, (_, i) => row.slice(i * size, (i + 1) * size));
}

/** Named as one set: the same but for the number at the end. */
function paired(a: LayoutNode, b: LayoutNode): boolean {
  const stem = (s?: string) => /^(.*?)[\s_-]*\d+$/.exec(s?.trim().toLowerCase() ?? '')?.[1];
  return !!stem(a.name) && stem(a.name) === stem(b.name);
}

/** What belongs at the top of a drawing, best first. */
const TOP_TYPES: DeviceType[][] = [['isp', 'internet-gateway'], ['modem'], ['firewall'], ['router']];

type Adjacency = ReadonlyMap<string, ReadonlySet<string>>;

/** How hard rows are to read: links that cross, and links that run behind a device in their own row. */
function tangle(rows: string[][], adj: Adjacency): number {
  let cost = 0;
  rows.forEach((row, r) => {
    const at = new Map(row.map((id, i) => [id, i]));
    const below = new Map((rows[r + 1] ?? []).map((id, i) => [id, i]));
    const ends: number[] = []; // lower ends so far, sorted: each one further right is a crossing
    row.forEach((id, i) => {
      const lower: number[] = [];
      for (const n of adj.get(id)!) {
        const j = at.get(n);
        if (j !== undefined && j > i) cost += 2 * (j - i - 1);
        const k = below.get(n);
        if (k !== undefined) lower.push(k);
      }
      for (const k of lower) cost += ends.length - upperBound(ends, k);
      for (const k of lower) ends.splice(upperBound(ends, k), 0, k);
    });
  });
  return cost;
}

function upperBound(sorted: readonly number[], x: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid]! <= x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Same row, but devices linked to each other stand side by side. */
function chained(row: string[], adj: Adjacency): string[] {
  const left = new Set(row);
  const out: string[] = [];
  const take = (first: string) => {
    let next: string | undefined = first;
    while (next !== undefined) {
      const id: string = next;
      left.delete(id);
      out.push(id);
      next = row.find((n) => left.has(n) && adj.get(id)!.has(n));
    }
  };
  // Start a chain from one of its ends, so it doesn't have to double back.
  const peers = (id: string) => row.filter((n) => adj.get(id)!.has(n)).length;
  const ends = row.filter((id) => peers(id) === 1);
  for (const id of row) {
    if (!left.has(id)) continue;
    if (peers(id) > 1) {
      const end = ends.find((e) => left.has(e) && reaches(e, id, row, adj));
      if (end) take(end);
    }
    if (left.has(id)) take(id);
  }
  return out;
}

function reaches(from: string, to: string, row: string[], adj: Adjacency): boolean {
  const seen = new Set([from]);
  const queue = [from];
  for (const id of queue) {
    if (id === to) return true;
    for (const n of row) {
      if (!seen.has(n) && adj.get(id)!.has(n)) {
        seen.add(n);
        queue.push(n);
      }
    }
  }
  return false;
}

/** Order each row by where its neighbours stand (barycentre sweeps), keeping the least tangled. */
function orderRows(rows: string[][], adj: Adjacency): string[][] {
  let best = rows;
  let least = tangle(rows, adj);
  let current = rows;
  const consider = (candidate: string[][]) => {
    const cost = tangle(candidate, adj);
    if (cost < least) {
      best = candidate;
      least = cost;
    }
  };
  for (let sweep = 0; sweep < 6 && least > 0; sweep++) {
    const down = sweep % 2 === 0;
    const next = current.map((r) => [...r]);
    for (let k = 1; k < next.length; k++) {
      const r = down ? k : next.length - 1 - k;
      const beside = next[down ? r - 1 : r + 1]!;
      const at = new Map(beside.map((id, i) => [id, (i + 0.5) / beside.length]));
      const weight = new Map(
        next[r]!.map((id, i) => {
          const near = [...adj.get(id)!].flatMap((n) => at.get(n) ?? []);
          const mean = near.reduce((s, x) => s + x, 0) / near.length;
          return [id, near.length ? mean : (i + 0.5) / next[r]!.length];
        }),
      );
      next[r]!.sort((a, b) => weight.get(a)! - weight.get(b)!);
    }
    current = next;
    consider(next);
    consider(next.map((r) => chained(r, adj)));
  }
  return best;
}
