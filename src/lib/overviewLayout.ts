/**
 * Where the cards of the sites overview are: what most others hang on in the middle, the rest
 * in columns on both sides, so that every line can be followed. Pure; the window and the PDF
 * draw from the same plan.
 */
export const CARD_W = 236;
export const CARD_H = 104;
const GAP_Y = 28;
/** Room for the lines, beside the middle column. */
const LANE = 150;
const GAP_X = 44;
const MAX_ROWS = 8;

export interface OverviewCard {
  key: string;
  links: readonly { key: string; count: number }[];
}

export interface Overview {
  at: Map<string, { x: number; y: number }>;
  /** Each pair of linked cards once, with the number of links between them. */
  edges: { a: string; b: string; count: number; d: string; mid: { x: number; y: number } }[];
  width: number;
  height: number;
}

/** `cards` in reading order. */
export function overviewLayout(cards: readonly OverviewCard[]): Overview {
  const at = new Map<string, { x: number; y: number }>();
  if (cards.length === 0) return { at, edges: [], width: 0, height: 0 };
  const degree = cards.map((c) => c.links.length);
  const sorted = [...degree].sort((a, b) => a - b);
  const usual = sorted[Math.floor((sorted.length - 1) / 2)]!;
  let hubs = cards.filter((c) => c.links.length >= Math.max(3, usual * 1.6)).slice(0, MAX_ROWS);
  if (hubs.length === 0) hubs = cards.filter((c) => c.links.length === Math.max(...degree) && c.links.length > 0).slice(0, 1);
  hubs = [...hubs].sort((a, b) => b.links.length - a.links.length);
  const rest = cards.filter((c) => !hubs.includes(c));

  const rows = Math.min(MAX_ROWS, Math.max(hubs.length, Math.ceil(rest.length / 2), 1));
  const columns: { cards: readonly OverviewCard[]; x: number }[] = [];
  if (hubs.length === 0) {
    // Nothing is linked: a plain grid.
    const per = Math.ceil(Math.sqrt(cards.length * 1.6));
    cards.forEach((c, i) => at.set(c.key, { x: (i % per) * (CARD_W + GAP_X), y: Math.floor(i / per) * (CARD_H + GAP_Y) }));
  } else {
    columns.push({ cards: hubs, x: 0 });
    // Left, right, further left, further right…
    for (let i = 0, k = 0; i < rest.length; i += rows, k++) {
      const out = Math.floor(k / 2);
      const x = (CARD_W + LANE + out * (CARD_W + GAP_X)) * (k % 2 === 0 ? -1 : 1);
      columns.push({ cards: rest.slice(i, i + rows), x });
    }
    const tall = Math.max(...columns.map((c) => c.cards.length));
    for (const col of columns) {
      // The middle spreads over the whole height, so that its lines fan out.
      const step = col === columns[0] && hubs.length > 1 ? Math.max(CARD_H + GAP_Y, ((tall - 1) * (CARD_H + GAP_Y)) / Math.max(1, hubs.length)) : CARD_H + GAP_Y;
      const top = ((tall - 1) * (CARD_H + GAP_Y) - (col.cards.length - 1) * step) / 2;
      col.cards.forEach((c, i) => at.set(c.key, { x: col.x, y: top + i * step }));
    }
  }
  const [x0, y0] = [Math.min(...[...at.values()].map((p) => p.x)), Math.min(...[...at.values()].map((p) => p.y))];
  for (const [k, p] of at) at.set(k, { x: p.x - x0, y: p.y - y0 });

  const edges: Overview['edges'] = [];
  const order = new Map(cards.map((c, i) => [c.key, i]));
  for (const c of cards)
    for (const l of c.links) {
      if (!at.has(l.key) || order.get(l.key)! <= order.get(c.key)!) continue;
      edges.push({ a: c.key, b: l.key, count: l.count, ...line(at.get(c.key)!, at.get(l.key)!) });
    }
  return {
    at,
    edges,
    width: Math.max(...[...at.values()].map((p) => p.x)) + CARD_W,
    height: Math.max(...[...at.values()].map((p) => p.y)) + CARD_H,
  };
}

function line(p: { x: number; y: number }, q: { x: number; y: number }): { d: string; mid: { x: number; y: number } } {
  const n = (v: number) => String(Math.round(v * 10) / 10);
  if (Math.abs(p.x - q.x) < 1) {
    const [a, b] = p.y < q.y ? [p, q] : [q, p];
    const x = a.x + CARD_W / 2;
    if (b.y - a.y < (CARD_H + GAP_Y) * 1.9) return { d: `M${n(x)} ${n(a.y + CARD_H)}L${n(x)} ${n(b.y)}`, mid: { x, y: (a.y + CARD_H + b.y) / 2 } };
    // Past the cards between them.
    const [r, y1, y2] = [a.x + CARD_W, a.y + CARD_H / 2, b.y + CARD_H / 2];
    return { d: `M${n(r)} ${n(y1)}C${n(r + 60)} ${n(y1)} ${n(r + 60)} ${n(y2)} ${n(r)} ${n(y2)}`, mid: { x: r + 45, y: (y1 + y2) / 2 } };
  }
  const [a, b] = p.x < q.x ? [p, q] : [q, p];
  const [x1, y1, x2, y2] = [a.x + CARD_W, a.y + CARD_H / 2, b.x, b.y + CARD_H / 2];
  const bow = Math.min(90, (x2 - x1) / 2);
  return { d: `M${n(x1)} ${n(y1)}C${n(x1 + bow)} ${n(y1)} ${n(x2 - bow)} ${n(y2)} ${n(x2)} ${n(y2)}`, mid: { x: (x1 + x2) / 2, y: (y1 + y2) / 2 } };
}

/** The card reached with an arrow key from `from`: the nearest that way, straight ahead first. */
export function neighbour(at: ReadonlyMap<string, { x: number; y: number }>, from: string, key: string): string | null {
  const way = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[key];
  const p = at.get(from);
  if (!way || !p) return null;
  let best: { k: string; cost: number } | null = null;
  for (const [k, q] of at) {
    const [dx, dy] = [q.x - p.x, q.y - p.y];
    const ahead = dx * way[0] + dy * way[1];
    if (k === from || ahead <= 1) continue;
    const cost = ahead + Math.abs(dx * way[1] + dy * way[0]) * 2;
    if (!best || cost < best.cost) best = { k, cost };
  }
  return best?.k ?? null;
}
