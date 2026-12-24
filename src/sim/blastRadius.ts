/**
 * Blast-radius analysis — the brain behind Flow mode ("stress-test your design").
 *
 * Given a set of FAILED devices, it answers the question every network person feels
 * in their gut: *what loses its connection to the rest of the network if this dies?*
 *
 * The honest claim (see docs/archive/2026-10-reimagined.md): this is **reachability over the drawn
 * graph**, not routing and not a traffic model. A device is "isolated" when it could
 * reach the network's egress/core before the failure but cannot reach ANY surviving
 * egress after it. Measuring against the *set* of egress nodes (not a single anchor)
 * is what makes redundant uplinks read as resilient instead of a false total outage.
 * That set answers "can it still get out?"; a user-picked target (one ISP, gateway
 * or service) answers the narrower "can it still reach THIS?".
 *
 * Pure, canvas-free, O(V+E) — safe to run on every hover. Mirrors the undirected
 * adjacency build in lib/health.ts (the existing SPOF/bridge engine).
 */
import type { Device, DeviceType, Link } from '@/model/types';

export interface BlastOptions {
  /**
   * Measure reachability to these devices only — a chosen ISP, gateway or service —
   * instead of the whole egress set. Ids not in `devices` are ignored; if none
   * remain, the egress set is used as if no target were given.
   */
  targets?: readonly string[];
  /**
   * A `prepareBlastGraph(devices, links)` built earlier for these SAME arrays, so
   * repeated calls on one graph (every hover, the HUD and the scene) skip the
   * adjacency build and egress selection. Ignored unless both arrays are the exact
   * ones it was prepared from, so a stale graph can never change a result.
   */
  graph?: BlastGraph;
}

export interface BlastResult {
  /** The devices the user pulled (failed). */
  failed: Set<string>;
  /** Devices that lost all reachability to a surviving destination because of the failure. */
  isolated: Set<string>;
  /** Devices still reachable from a surviving destination (the survivors). */
  survived: Set<string>;
  /**
   * The destinations reachability is measured against: the chosen targets, else the
   * exits (`exitNodes`). Empty when the graph has no edges and no target.
   */
  destinations: string[];
  /**
   * Devices that could not reach any destination even before the failure — already
   * disconnected, so never counted as lost to it. Excludes failed devices.
   */
  alreadyCut: Set<string>;
  /** A representative destination for display, or null when there is none. */
  anchor: string | null;
  /** Link ids with at least one failed-or-isolated endpoint (the "dead" wave). */
  deadLinks: Set<string>;
  /**
   * Link ids that carry traffic toward egress ONLY after the failure — the backup
   * paths that "light up" as survivors find a detour. Computed as edges newly on a
   * shortest path to egress (BFS layers) that weren't before, excluding dead links.
   */
  rerouted: Set<string>;
}

/** Devices nearer the edge/egress make the most honest reference for "reachable". */
const EGRESS_RANK: Partial<Record<DeviceType, number>> = {
  isp: 6,
  // The customer-premises modem/ONT is the hand-off to the ISP: the edge when no ISP is drawn.
  modem: 5,
  'internet-gateway': 5,
  'nat-gateway': 4,
  'vpn-gateway': 3,
  router: 2,
  firewall: 1,
  // A load balancer is the ingress to an app tier — the entry point reachability
  // is measured against when no higher-ranked edge device is present (e.g. a
  // three-tier app with no router/firewall drawn). Ranked below the real edge so
  // an ISP/firewall still wins whenever one exists.
  'load-balancer': 1,
};

/** Whether a device type can stand as egress (see `egressNodes`). */
export function isEgressType(type: DeviceType): boolean {
  return (EGRESS_RANK[type] ?? 0) > 0;
}

/** Undirected adjacency: node id → neighbour ids. */
export type Adjacency = Map<string, Set<string>>;

const NONE: ReadonlySet<string> = new Set();

/** The full (nothing-failed) adjacency — build once and hand to `egressNodes` to skip a rebuild. */
export function baseAdjacency(devices: Device[], links: Link[]): Adjacency {
  return buildAdjacency(devices, links, NONE);
}

/** Undirected adjacency, skipping self-loops, dangling endpoints, and `exclude`d nodes. */
function buildAdjacency(
  devices: Device[],
  links: Link[],
  exclude: ReadonlySet<string>,
): Adjacency {
  const adj = new Map<string, Set<string>>();
  for (const d of devices) if (!exclude.has(d.id)) adj.set(d.id, new Set());
  for (const l of links) {
    if (l.sourceId === l.targetId) continue;
    if (exclude.has(l.sourceId) || exclude.has(l.targetId)) continue;
    const a = adj.get(l.sourceId);
    const b = adj.get(l.targetId);
    if (!a || !b) continue; // endpoint missing (validate.ts reports that separately)
    a.add(l.targetId);
    b.add(l.sourceId);
  }
  return adj;
}

/**
 * Multi-source BFS. Returns the hop distance (0 at the sources) of every reachable
 * node — `.has(id)` doubles as the reachable set, and the layers let us tell which
 * edges lie on a shortest path toward egress.
 */
function bfsLayers(
  adj: Map<string, Set<string>>,
  sources: Iterable<string>,
  /** Nodes treated as absent from `adj` (never a source, never entered). */
  blocked: ReadonlySet<string> = NONE,
): Map<string, number> {
  const dist = new Map<string, number>();
  let frontier: string[] = [];
  for (const s of sources) {
    if (adj.has(s) && !blocked.has(s) && !dist.has(s)) {
      dist.set(s, 0);
      frontier.push(s);
    }
  }
  let depth = 0;
  while (frontier.length) {
    depth++;
    const next: string[] = [];
    for (const u of frontier) {
      for (const v of adj.get(u) ?? []) {
        if (!dist.has(v) && !blocked.has(v)) {
          dist.set(v, depth);
          next.push(v);
        }
      }
    }
    frontier = next;
  }
  return dist;
}

/**
 * Link ids that lie on a shortest path toward egress given BFS layer distances:
 * both endpoints reachable and exactly one hop apart. These are the edges that
 * could carry traffic toward the egress set.
 */
function activeLinks(links: Link[], dist: Map<string, number>): Set<string> {
  const active = new Set<string>();
  for (const l of links) {
    if (l.sourceId === l.targetId) continue;
    const a = dist.get(l.sourceId);
    const b = dist.get(l.targetId);
    if (a === undefined || b === undefined) continue;
    if (Math.abs(a - b) === 1) active.add(l.id);
  }
  return active;
}

/**
 * The egress/core nodes reachability is measured against: every linked device with
 * an egress role (ISP / gateway / router / firewall / LB). When a diagram has no
 * such device, EVERY linked node tied at the maximum degree stands in as "the
 * core" — not just one. That matters for redundant fabrics with no edge device
 * drawn (dual top-of-rack switches, a dual-core pair): picking a single anchor
 * would make failing it read as a total outage even though its twin survives.
 * Order is resolved by id so the result is deterministic.
 */
export function egressNodes(
  devices: Device[],
  links: Link[],
  /** Optional prebuilt `baseAdjacency(devices, links)` — must describe the same graph. */
  adj: Adjacency = baseAdjacency(devices, links),
): string[] {
  const linked = devices.filter((d) => (adj.get(d.id)?.size ?? 0) > 0);
  const ranked = linked
    .filter((d) => (EGRESS_RANK[d.type] ?? 0) > 0)
    .sort((a, b) => (EGRESS_RANK[b.type]! - EGRESS_RANK[a.type]!) || (a.id < b.id ? -1 : 1));
  if (ranked.length) return ranked.map((d) => d.id);

  let maxDeg = 0;
  for (const d of linked) maxDeg = Math.max(maxDeg, adj.get(d.id)!.size);
  if (maxDeg === 0) return [];
  return linked
    .filter((d) => adj.get(d.id)!.size === maxDeg)
    .map((d) => d.id)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Where the network really ends: past these is the outside world. */
const OUTSIDE: ReadonlySet<DeviceType> = new Set<DeviceType>(['isp', 'modem', 'internet-gateway']);

/**
 * The exits a stress-test measures against by default. In a part of the design that draws
 * its way to the internet, only that counts: a firewall behind a dead ISP gets nobody out.
 * A modem or gateway handing off to a drawn ISP is on the way, not an exit of its own.
 * Parts with no internet drawn keep their egress nodes.
 */
export function exitNodes(
  devices: Device[],
  links: Link[],
  adj: Adjacency = baseAdjacency(devices, links),
): string[] {
  const egress = egressNodes(devices, links, adj);
  const typeOf = new Map(devices.map((d) => [d.id, d.type]));
  const outside = egress.filter(
    (id) =>
      OUTSIDE.has(typeOf.get(id)!) &&
      (typeOf.get(id) === 'isp' || ![...adj.get(id)!].some((n) => typeOf.get(n) === 'isp')),
  );
  if (outside.length === 0) return egress;
  const online = bfsLayers(adj, outside);
  const real = new Set(outside);
  return egress.filter((id) => real.has(id) || !online.has(id));
}

/** A single representative egress for display ("rerouted via core-b" etc.). */
export function networkAnchor(devices: Device[], links: Link[], graph?: BlastGraph): string | null {
  return graphFor(devices, links, graph).egress[0] ?? null;
}

/**
 * The parts of a blast computation that depend only on the drawn graph, not on what
 * failed: the intact adjacency and the default egress set. Build once per graph
 * (e.g. `useMemo` on the devices/links arrays) and pass as `opts.graph`. Treat it as
 * read-only; it is tied to the exact arrays it was built from.
 */
export interface BlastGraph {
  readonly devices: Device[];
  readonly links: Link[];
  readonly adj: Adjacency;
  readonly egress: readonly string[];
}

export function prepareBlastGraph(devices: Device[], links: Link[]): BlastGraph {
  const adj = baseAdjacency(devices, links);
  return { devices, links, adj, egress: exitNodes(devices, links, adj) };
}

/** The supplied graph when it was prepared from these exact arrays, else a fresh one. */
function graphFor(devices: Device[], links: Link[], graph?: BlastGraph): BlastGraph {
  return graph && graph.devices === devices && graph.links === links
    ? graph
    : prepareBlastGraph(devices, links);
}

/**
 * Compute what the failure of `failed` does to the rest of the network.
 * `failed` may be one device (a single click) or several (cascading what-ifs).
 * By default "reachable" means reaching ANY exit (`exitNodes`), so failing one of two ISPs
 * reads as holding; pass `targets` to ask about one destination ("can the client still
 * reach this ISP?").
 */
export function blastRadius(
  devices: Device[],
  links: Link[],
  failed: Iterable<string>,
  opts: BlastOptions = {},
): BlastResult {
  const failedSet = new Set(failed);
  const known = new Set(devices.map((d) => d.id));
  const chosen = (opts.targets ?? []).filter((id) => known.has(id));
  // At most one adjacency build per call, none with a prepared graph (#80). The
  // "after" graph is the intact one with the failed devices treated as absent
  // (`blocked`) rather than a second build: removing nodes keeps every surviving
  // neighbour set in the same order, so BFS and the detour walk see the same graph.
  const { adj, egress: baseEgress } = graphFor(devices, links, opts.graph);
  const egress = chosen.length ? [...new Set(chosen)] : [...baseEgress];
  const anchor = egress[0] ?? null;

  const distBefore = bfsLayers(adj, egress);
  const survivingEgress = egress.filter((id) => !failedSet.has(id));
  const distAfter = bfsLayers(adj, survivingEgress, failedSet);

  const isolated = new Set<string>();
  for (const id of distBefore.keys()) {
    if (!failedSet.has(id) && !distAfter.has(id)) isolated.add(id);
  }
  const survived = new Set(distAfter.keys());
  const alreadyCut = new Set<string>();
  for (const d of devices) {
    if (!failedSet.has(d.id) && !distBefore.has(d.id)) alreadyCut.add(d.id);
  }

  const deadLinks = new Set<string>();
  for (const l of links) {
    if (
      failedSet.has(l.sourceId) ||
      failedSet.has(l.targetId) ||
      isolated.has(l.sourceId) ||
      isolated.has(l.targetId)
    ) {
      deadLinks.add(l.id);
    }
  }

  // Backups that light up as traffic finds a detour: any edge newly on a shortest
  // path (equal-length alternates), PLUS the full new path every survivor whose
  // route got longer now takes — so you watch the whole detour, not one lone hop.
  const activeBefore = activeLinks(links, distBefore);
  const afterActive = activeLinks(links, distAfter);
  const rerouted = new Set<string>();
  for (const id of afterActive) {
    if (!activeBefore.has(id) && !deadLinks.has(id)) rerouted.add(id);
  }

  const pairLink = new Map<string, string>();
  for (const l of links) {
    if (l.sourceId === l.targetId || deadLinks.has(l.id)) continue;
    pairLink.set(`${l.sourceId}|${l.targetId}`, l.id);
    pairLink.set(`${l.targetId}|${l.sourceId}`, l.id);
  }
  for (const [id, dAfter] of distAfter) {
    const dBefore = distBefore.get(id);
    if (dBefore === undefined || dAfter <= dBefore) continue; // route didn't get longer
    let cur = id;
    for (let guard = 0; (distAfter.get(cur) ?? 0) > 0 && guard <= devices.length; guard++) {
      const dc = distAfter.get(cur)!;
      let stepped = false;
      for (const nb of adj.get(cur) ?? []) {
        // A failed neighbour has no distAfter, so it never matches: same as afterAdj.
        if (distAfter.get(nb) === dc - 1) {
          const lid = pairLink.get(`${cur}|${nb}`);
          if (lid) rerouted.add(lid);
          cur = nb;
          stepped = true;
          break;
        }
      }
      if (!stepped) break;
    }
  }

  return {
    failed: failedSet,
    isolated,
    survived,
    destinations: egress,
    alreadyCut,
    anchor,
    deadLinks,
    rerouted,
  };
}

export interface BlastVerdict {
  tone: 'idle' | 'safe' | 'danger';
  /** The one-line verdict, naming the destination it's about. */
  verdict: string;
  /** Failed, newly unreachable and already-disconnected counts ("" when there's nothing to count). */
  counts: string;
  /** What reachability is measured against: the chosen device, or "any exit: …". */
  destination: string;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * The Flow HUD's text verdict for a blast result, in words a screen reader can
 * announce as-is. `chosen` says whether the destination was picked by the user
 * (named outright) or is the default egress set ("the network").
 */
export function blastVerdict(
  r: BlastResult,
  nameOf: (id: string) => string,
  chosen: boolean,
): BlastVerdict {
  const names = r.destinations.map(nameOf);
  const destination = chosen
    ? (names[0] ?? '')
    : names.length === 0
      ? 'nothing yet — draw a link'
      : `any exit: ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` +${names.length - 3}` : ''}`;
  const dest = chosen ? (names[0] ?? 'the destination') : 'the network';
  const lost = r.isolated.size;
  const rr = r.rerouted.size;
  const already = r.alreadyCut.size;

  if (r.failed.size === 0) {
    return {
      tone: 'idle',
      verdict: 'Click any device to pull it — watch what loses its connection.',
      counts: already > 0 ? `${plural(already, 'device')} already disconnected from ${dest}` : '',
      destination,
    };
  }
  const counts = [
    `${r.failed.size} failed`,
    `${lost} newly unreachable`,
    ...(already > 0 ? [`${already} already disconnected`] : []),
  ].join(' · ');
  if (r.destinations.length > 0 && r.destinations.every((id) => r.failed.has(id))) {
    return {
      tone: 'danger',
      verdict: `${chosen ? dest : 'Every exit'} is down — ${plural(lost, 'device')} lost ${
        chosen ? 'their path to it' : 'their way out'
      }.`,
      counts,
      destination,
    };
  }
  if (lost === 0) {
    return {
      tone: 'safe',
      verdict:
        `Holding — nothing lost its path to ${dest}` +
        (rr > 0 ? `; traffic rerouted over ${plural(rr, 'backup link')}.` : '.'),
      counts,
      destination,
    };
  }
  return {
    tone: 'danger',
    verdict: `${plural(lost, 'device')} isolated — no path to ${dest}` + (rr > 0 ? `; ${rr} rerouted.` : '.'),
    counts,
    destination,
  };
}
