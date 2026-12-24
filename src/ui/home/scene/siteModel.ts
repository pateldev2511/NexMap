/**
 * The small site drawn on the home screen: what is in the room, how it is cabled, and
 * what stops working when a cable is cut. Pure data and graph logic; the canvas
 * renderer and the component read from here.
 *
 * Coordinates are floor positions in "metres": x runs right, y runs towards the front
 * of the room. Sizes are width (x), depth (y), height (z).
 *
 * The topology, top to bottom:
 *
 *   INTERNET -- FW-1 -- RTR-1 ............ (RACK-1 stands at the back)
 *                         |  \
 *                         |   \ backup uplink
 *                      CORE-1 -+------ SRV-1
 *                      /      \ \
 *                  ACC-A       ACC-B
 *               AP-1 PC-1..3   AP-2 PC-4..6
 *
 * ACC-A has two ways up (CORE-1, and a backup straight to RTR-1), so cutting either
 * one harms nobody. ACC-B has one. Cutting it strands the switch and everything on it,
 * which makes it the link the "test" chapter fails by default.
 */

export type NodeKind =
  | 'internet'
  | 'firewall'
  | 'router'
  | 'switch'
  | 'server'
  | 'ap'
  | 'client';

/** Which side of a device its name is written on in plan view. */
export type LabelSide = 'n' | 's' | 'e' | 'w';

export type SiteNode = {
  id: string;
  name: string;
  kind: NodeKind;
  /** Centre of the footprint on the floor. */
  pos: readonly [x: number, y: number];
  size: readonly [w: number, d: number, h: number];
  labelSide: LabelSide;
  /** Address shown in the "document" chapter. */
  ip?: string;
};

export type LinkLabel = {
  /** Short name, shown once the scene has become a diagram. */
  text: string;
  /** Longer form with the port, shown in the "document" chapter. */
  detail: string;
  /** Where on the floor the label is anchored, and which side of the cable it sits. */
  at: readonly [x: number, y: number];
  side: 'above' | 'below' | 'right';
};

export type SiteLink = {
  id: string;
  /** The end nearer the Internet. */
  a: string;
  b: string;
  /** Orthogonal route along the floor, from `a` to `b`. */
  route: readonly (readonly [x: number, y: number])[];
  label?: LinkLabel;
};

export const INTERNET_ID = 'inet';

// A 1U faceplate is 480 x 88, so a front that is W wide is W * 88 / 480 tall.
const U = 88 / 480;

export const NODES: readonly SiteNode[] = [
  {
    id: 'inet',
    name: 'INTERNET',
    kind: 'internet',
    pos: [-5.6, -5.2],
    size: [1.6, 1.0, 0],
    labelSide: 's',
  },
  {
    id: 'fw',
    name: 'FW-1',
    kind: 'firewall',
    pos: [-2.8, -5.2],
    size: [2.0, 1.1, 2.0 * U],
    labelSide: 's',
    ip: '10.0.0.1',
  },
  {
    id: 'rtr',
    name: 'RTR-1',
    kind: 'router',
    pos: [0, -5.2],
    size: [2.0, 1.1, 2.0 * U],
    labelSide: 'e',
    ip: '10.0.0.2',
  },
  {
    id: 'core',
    name: 'CORE-1',
    kind: 'switch',
    pos: [0, -1.8],
    size: [2.4, 1.1, 2.4 * U],
    labelSide: 'w',
    ip: '10.0.1.1',
  },
  {
    id: 'srv',
    name: 'SRV-1',
    kind: 'server',
    pos: [3.4, -1.8],
    size: [2.0, 1.2, 4.0 * U],
    labelSide: 'n',
    ip: '10.0.1.10',
  },
  {
    id: 'accA',
    name: 'ACC-A',
    kind: 'switch',
    pos: [-3.2, 1],
    size: [2.4, 1.0, 2.4 * U],
    labelSide: 'e',
    ip: '10.0.10.2',
  },
  {
    id: 'accB',
    name: 'ACC-B',
    kind: 'switch',
    pos: [3.2, 1],
    size: [2.4, 1.0, 2.4 * U],
    labelSide: 'w',
    ip: '10.0.20.2',
  },
  {
    id: 'ap1',
    name: 'AP-1',
    kind: 'ap',
    pos: [-5.5, -1.2],
    size: [0.84, 0.84, 1.0],
    labelSide: 'n',
  },
  {
    id: 'ap2',
    name: 'AP-2',
    kind: 'ap',
    pos: [5.5, -1.2],
    size: [0.84, 0.84, 1.0],
    labelSide: 'n',
  },
  {
    id: 'pc1',
    name: 'PC-1',
    kind: 'client',
    pos: [-4.9, 4.4],
    size: [1.1, 0.8, 0.7],
    labelSide: 's',
  },
  {
    id: 'pc2',
    name: 'PC-2',
    kind: 'client',
    pos: [-3.2, 4.4],
    size: [1.1, 0.8, 0.7],
    labelSide: 's',
  },
  {
    id: 'pc3',
    name: 'PC-3',
    kind: 'client',
    pos: [-1.5, 4.4],
    size: [1.1, 0.8, 0.7],
    labelSide: 's',
  },
  {
    id: 'pc4',
    name: 'PC-4',
    kind: 'client',
    pos: [1.5, 4.4],
    size: [1.1, 0.8, 0.7],
    labelSide: 's',
  },
  {
    id: 'pc5',
    name: 'PC-5',
    kind: 'client',
    pos: [3.2, 4.4],
    size: [1.1, 0.8, 0.7],
    labelSide: 's',
  },
  {
    id: 'pc6',
    name: 'PC-6',
    kind: 'client',
    pos: [4.9, 4.4],
    size: [1.1, 0.8, 0.7],
    labelSide: 's',
  },
];

export const LINKS: readonly SiteLink[] = [
  {
    id: 'inet-fw',
    a: 'inet',
    b: 'fw',
    route: [
      [-5.6, -5.2],
      [-2.8, -5.2],
    ],
    label: { text: 'WAN', detail: 'Gi0/0', at: [-4.3, -5.2], side: 'above' },
  },
  {
    id: 'fw-rtr',
    a: 'fw',
    b: 'rtr',
    route: [
      [-2.8, -5.2],
      [0, -5.2],
    ],
  },
  {
    id: 'rtr-core',
    a: 'rtr',
    b: 'core',
    route: [
      [0, -5.2],
      [0, -1.8],
    ],
    label: { text: '10G', detail: '10G Te1/1', at: [0, -2.88], side: 'right' },
  },
  {
    id: 'core-srv',
    a: 'core',
    b: 'srv',
    route: [
      [0, -1.8],
      [3.4, -1.8],
    ],
  },
  {
    id: 'core-accA',
    a: 'core',
    b: 'accA',
    route: [
      [-0.6, -1.8],
      [-0.6, -0.5],
      [-2.8, -0.5],
      [-2.8, 1],
    ],
    label: { text: 'trunk', detail: 'trunk Gi1/0/1', at: [-1.7, -0.5], side: 'above' },
  },
  {
    id: 'core-accB',
    a: 'core',
    b: 'accB',
    route: [
      [0.6, -1.8],
      [0.6, -0.5],
      [3.2, -0.5],
      [3.2, 1],
    ],
    label: { text: 'uplink', detail: 'uplink Gi1/0/2', at: [1.9, -0.5], side: 'above' },
  },
  {
    id: 'rtr-accA',
    a: 'rtr',
    b: 'accA',
    route: [
      [-0.6, -5.2],
      [-0.6, -3.4],
      [-3.7, -3.4],
      [-3.7, 1],
    ],
    label: { text: 'backup', detail: 'backup Gi0/2', at: [-2.15, -3.4], side: 'below' },
  },
  {
    id: 'accA-ap1',
    a: 'accA',
    b: 'ap1',
    route: [
      [-3.2, 1],
      [-5.5, 1],
      [-5.5, -1.2],
    ],
  },
  {
    id: 'accA-pc1',
    a: 'accA',
    b: 'pc1',
    route: [
      [-3.8, 1],
      [-3.8, 2.8],
      [-4.9, 2.8],
      [-4.9, 4.4],
    ],
  },
  {
    id: 'accA-pc2',
    a: 'accA',
    b: 'pc2',
    route: [
      [-3.2, 1],
      [-3.2, 4.4],
    ],
  },
  {
    id: 'accA-pc3',
    a: 'accA',
    b: 'pc3',
    route: [
      [-2.6, 1],
      [-2.6, 2.8],
      [-1.5, 2.8],
      [-1.5, 4.4],
    ],
  },
  {
    id: 'accB-ap2',
    a: 'accB',
    b: 'ap2',
    route: [
      [3.2, 1],
      [5.5, 1],
      [5.5, -1.2],
    ],
  },
  {
    id: 'accB-pc4',
    a: 'accB',
    b: 'pc4',
    route: [
      [2.6, 1],
      [2.6, 2.8],
      [1.5, 2.8],
      [1.5, 4.4],
    ],
  },
  {
    id: 'accB-pc5',
    a: 'accB',
    b: 'pc5',
    route: [
      [3.2, 1],
      [3.2, 4.4],
    ],
  },
  {
    id: 'accB-pc6',
    a: 'accB',
    b: 'pc6',
    route: [
      [3.8, 1],
      [3.8, 2.8],
      [4.9, 2.8],
      [4.9, 4.4],
    ],
  },
];

/** The uplink with no way round it: cut it and ACC-B and everything on it goes dark. */
export const DEFAULT_FAILED_LINK = 'core-accB';

/**
 * The order `failNext()` walks through: the instructive cuts first (the one with a
 * blast radius, then the two that the backup uplink absorbs), then the rest.
 */
export const LINK_ORDER: readonly string[] = [
  'core-accB',
  'core-accA',
  'rtr-accA',
  'rtr-core',
  'fw-rtr',
  'inet-fw',
  'core-srv',
  'accA-ap1',
  'accA-pc1',
  'accA-pc2',
  'accA-pc3',
  'accB-ap2',
  'accB-pc4',
  'accB-pc5',
  'accB-pc6',
];

export type RackUnit = 'patch' | 'switch' | 'router' | 'firewall' | 'server';

/**
 * The equipment rack at the back of the room. It is furniture, not a network node: the
 * firewall, router and core switch it would house are drawn out on the floor in front
 * of it so the cabling can be read. Units are listed top to bottom; a server is 2U.
 */
export const RACK = {
  name: 'RACK-1',
  pos: [4.7, -5.2] as readonly [number, number],
  size: [2.2, 1.5, 2.65] as readonly [number, number, number],
  units: [
    'patch',
    'switch',
    'switch',
    'router',
    'firewall',
    'server',
  ] as readonly RackUnit[],
} as const;

/** How many U a rack unit occupies. */
export function unitHeight(unit: RackUnit): number {
  return unit === 'server' ? 2 : 1;
}

/** The floor slab everything stands on; grid lines fall on whole numbers. */
export const FLOOR = { x0: -7, y0: -7, x1: 7, y1: 6 } as const;

const NODE_BY_ID = new Map(NODES.map((n) => [n.id, n]));
const LINK_BY_ID = new Map(LINKS.map((l) => [l.id, l]));

export function nodeById(id: string): SiteNode | undefined {
  return NODE_BY_ID.get(id);
}

export function linkById(id: string): SiteLink | undefined {
  return LINK_BY_ID.get(id);
}

/** "CORE-1 to ACC-B": how a link is named to a person. */
export function linkLabel(id: string): string | null {
  const link = LINK_BY_ID.get(id);
  if (!link) return null;
  return `${NODE_BY_ID.get(link.a)?.name ?? link.a} to ${NODE_BY_ID.get(link.b)?.name ?? link.b}`;
}

/** Every node id that can still be reached from `sourceId` when the given links are down. */
export function reachableFrom(
  sourceId: string,
  failedLinkIds: Iterable<string> = [],
): Set<string> {
  const failed = new Set(failedLinkIds);
  const seen = new Set<string>();
  if (!NODE_BY_ID.has(sourceId)) return seen;
  seen.add(sourceId);
  const queue = [sourceId];
  while (queue.length > 0) {
    const at = queue.pop()!;
    for (const link of LINKS) {
      if (failed.has(link.id)) continue;
      const next = link.a === at ? link.b : link.b === at ? link.a : null;
      if (next !== null && !seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen;
}

/**
 * The ids of the nodes that lose their way to the Internet when one link fails, in
 * `NODES` order. Empty when the link is unknown or something else carries the traffic.
 */
export function blastRadius(failedLinkId: string | null): string[] {
  if (failedLinkId === null || !LINK_BY_ID.has(failedLinkId)) return [];
  const alive = reachableFrom(INTERNET_ID, [failedLinkId]);
  return NODES.filter((n) => !alive.has(n.id)).map((n) => n.id);
}

/**
 * The links that carry nothing once `failedLinkId` is down: the failed link itself
 * and every link with an end that is cut off.
 */
export function deadLinks(failedLinkId: string | null): string[] {
  if (failedLinkId === null || !LINK_BY_ID.has(failedLinkId)) return [];
  const cut = new Set(blastRadius(failedLinkId));
  return LINKS.filter((l) => l.id === failedLinkId || cut.has(l.a) || cut.has(l.b)).map(
    (l) => l.id,
  );
}

/** The link after `current` in `LINK_ORDER`, wrapping; the first when nothing is failed. */
export function nextLink(current: string | null): string {
  const at = current === null ? -1 : LINK_ORDER.indexOf(current);
  return LINK_ORDER[(at + 1) % LINK_ORDER.length]!;
}

/** A cable route with its corners rounded, flattened to points, with running lengths. */
export type RoutePath = {
  /** x,y,x,y... along the floor. */
  pts: Float32Array;
  /** Distance from the start to each point. */
  cum: Float32Array;
  length: number;
};

export const CORNER_RADIUS = 0.32;
const CORNER_STEPS = 5;

/**
 * Round each corner of a route with a quarter turn of `radius` (less where a leg is too
 * short for it) and return the result as a polyline.
 */
export function roundedRoute(
  route: readonly (readonly [number, number])[],
  radius = CORNER_RADIUS,
  steps = CORNER_STEPS,
): RoutePath {
  const out: number[] = [];
  const push = (x: number, y: number) => {
    const n = out.length;
    if (n >= 2 && Math.abs(out[n - 2]! - x) < 1e-9 && Math.abs(out[n - 1]! - y) < 1e-9)
      return;
    out.push(x, y);
  };
  const last = route.length - 1;
  for (let i = 0; i <= last; i++) {
    const [px, py] = route[i]!;
    if (i === 0 || i === last) {
      push(px, py);
      continue;
    }
    const [ax, ay] = route[i - 1]!;
    const [bx, by] = route[i + 1]!;
    const inLen = Math.hypot(px - ax, py - ay);
    const outLen = Math.hypot(bx - px, by - py);
    const r = Math.min(radius, inLen / 2, outLen / 2);
    if (r <= 1e-6) {
      push(px, py);
      continue;
    }
    const sx = px + ((ax - px) / inLen) * r;
    const sy = py + ((ay - py) / inLen) * r;
    const ex = px + ((bx - px) / outLen) * r;
    const ey = py + ((by - py) / outLen) * r;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const u = 1 - t;
      // Quadratic curve through the corner: close enough to a quarter circle at this size.
      push(
        u * u * sx + 2 * u * t * px + t * t * ex,
        u * u * sy + 2 * u * t * py + t * t * ey,
      );
    }
  }
  const pts = Float32Array.from(out);
  const cum = new Float32Array(pts.length / 2);
  let total = 0;
  for (let k = 1; k < cum.length; k++) {
    total += Math.hypot(pts[k * 2]! - pts[k * 2 - 2]!, pts[k * 2 + 1]! - pts[k * 2 - 1]!);
    cum[k] = total;
  }
  return { pts, cum, length: total };
}

/** The drawn path of every link, in `LINKS` order. */
export const LINK_PATHS: readonly RoutePath[] = LINKS.map((l) => roundedRoute(l.route));

/**
 * The points that must stay in view (x,y,z triples): the corners of the floor and the
 * top of the rack, the only thing tall enough to poke out above the floor's far edge.
 */
export const FIT_POINTS: readonly number[] = (() => {
  const [rx, ry] = RACK.pos;
  const [rw, rd, rh] = RACK.size;
  return [
    FLOOR.x0,
    FLOOR.y0,
    0,
    FLOOR.x1,
    FLOOR.y0,
    0,
    FLOOR.x1,
    FLOOR.y1,
    0,
    FLOOR.x0,
    FLOOR.y1,
    0,
    rx - rw / 2,
    ry - rd / 2,
    rh,
    rx + rw / 2,
    ry - rd / 2,
    rh,
    rx + rw / 2,
    ry + rd / 2,
    rh,
    rx - rw / 2,
    ry + rd / 2,
    rh,
  ];
})();
