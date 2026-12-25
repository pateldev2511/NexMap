/**
 * "Can A reach B?" — a hop-by-hop path check between two devices.
 *
 * Paid tools (IP Fabric, Forward Networks, NetBrain) answer this from live routing and
 * firewall state. NexMap has neither: the model is an undirected link graph with
 * optional addresses, subnets and VLAN tags. So this is an honest DESIGN check, not a
 * routing simulation — it follows the links you drew, then asks whether the addresses
 * and VLANs on that path make sense together. The rule it lives by: never claim more
 * than the model knows. Anything it can't see (routing tables, firewall policy, the
 * real behaviour of a scanned link) is said out loud as a check, and keeps the verdict
 * at "likely" rather than "reachable" when it matters.
 *
 * Pure and canvas-free. One adjacency build per call and a handful of O(V+E) BFS walks,
 * plus the max-flow redundancy count from lib/health — comfortably fast on 2,000
 * devices / 4,000 links.
 */
import { edgeDisjointPaths } from '@/lib/health';
import { ipInCidr, parseCidr, parseIpv4, stripPrefix } from '@/lib/ipcidr';
import { chosen, expectsLogicalLinks } from '@/model/topologyRole';
import type { Device, DeviceType, Link, Subnet } from '@/model/types';
import { GATEWAY_TYPES } from './autoAddress';

export interface ReachInput {
  devices: readonly Device[];
  links: readonly Link[];
  subnets: readonly Subnet[];
}

export interface ReachHop {
  deviceId: string;
  name: string;
  type: DeviceType;
  /** Link taken to arrive here; absent on the first hop. */
  viaLinkId?: string;
  /** Port label on the previous device for that link, if known. */
  outPort?: string;
  /** Port label on this device for that link, if known. */
  inPort?: string;
  /** True when this hop forwards at layer 3 (see `isRoutingDevice`). */
  routes: boolean;
}

export type ReachLevel = 'ok' | 'info' | 'warn' | 'fail';

export interface ReachCheck {
  level: ReachLevel;
  code: string;
  text: string;
  objectIds: string[];
}

export type ReachVerdict = 'reachable' | 'likely' | 'blocked' | 'no-path';

export interface ReachResult {
  verdict: ReachVerdict;
  /** One plain-English sentence for the result. */
  headline: string;
  /** The path, first device to last. A device can appear twice when traffic hairpins via a router. */
  hops: ReachHop[];
  /** Link ids along the path, in order (`hops.length - 1` of them). */
  linkIds: string[];
  checks: ReachCheck[];
  /**
   * Link-disjoint paths between the two devices (1 = a single link cut separates them).
   * 0 when there is no path, or when both ends are the same device.
   */
  disjointPaths: number;
}

/** The scope line a UI should show next to any result, so nobody mistakes it for a live trace. */
export const REACH_SCOPE_NOTE =
  'Design check only: NexMap follows the links, addresses and VLANs you drew. ' +
  "It doesn't know your routing tables or firewall rules.";

/**
 * Types beyond GATEWAY_TYPES (router, firewall) that plainly forward between networks.
 * Deliberately conservative: a load balancer, modem, ISP or cloud blob MAY route, but
 * the type alone doesn't say so, and counting it would let a path "pass" through
 * something that might only be a proxy or a bridge. Route tables and security groups
 * are cloud policy objects, not boxes traffic flows through.
 */
const EXTRA_ROUTING_TYPES: ReadonlySet<DeviceType> = new Set<DeviceType>([
  'vpn-gateway',
  'nat-gateway',
  'internet-gateway',
]);

/** A switch only counts as routing when its role says so ("L3", "Layer 3", "multilayer"). */
const L3_ROLE = /\b(l3|layer[\s-]?3|multi-?layer)\b/i;

/**
 * Whether a device forwards at layer 3. A plain `switch` does NOT — DeviceType has no
 * L3-switch, so the only evidence we accept is the user writing it in the device role.
 */
export function isRoutingDevice(d: Pick<Device, 'type' | 'role'>): boolean {
  if (GATEWAY_TYPES.has(d.type) || EXTRA_ROUTING_TYPES.has(d.type)) return true;
  return d.type === 'switch' && L3_ROLE.test(d.role ?? '');
}

/**
 * Whether traffic can pass THROUGH a device. Power gear, racks, cable managers and
 * port-less fillers (`expectsLogicalLinks` false) carry no traffic, so a path never
 * transits them. A patch panel is the exception: physical-only in the logical model,
 * but a passive pass-through when someone does draw a link through it. Either kind can
 * still be an endpoint — the user asked about it, so we answer.
 */
function carriesTraffic(d: Device): boolean {
  // A UPS with an address is on the network, but nothing passes through it.
  if (d.type === 'ups' && !chosen(d)) return false;
  return d.type === 'patch-panel' || expectsLogicalLinks(d);
}

const nameOf = (d: Device) => d.name.trim() || d.type;

/** A link's VLAN field when it names exactly one valid id ("20"), else null (mirrors model/portVlan). */
function singleVlan(text: string | undefined): number | null {
  const m = (text ?? '').trim().match(/^(\d{1,4})$/);
  const id = m ? Number(m[1]) : NaN;
  return id >= 1 && id <= 4094 ? id : null;
}

const validVlan = (v: number | undefined): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 4094;

interface Edge {
  to: number;
  /** Index into `input.links`. */
  link: number;
}

/**
 * The graph in index form. We don't reuse blastRadius' `baseAdjacency` because it keeps
 * neighbour SETS: it forgets which link joins two devices (we need the id, and the right
 * one of a parallel pair) and has no stable order. Edges here are appended in link design
 * order, so BFS — and therefore the chosen path — is deterministic: among equal-length
 * paths the one using earlier-drawn links wins.
 */
interface Graph {
  devices: Device[];
  index: Map<string, number>;
  adj: Edge[][];
  transit: Uint8Array;
  routing: Uint8Array;
}

function buildGraph(input: ReachInput): Graph {
  const devices = [...input.devices];
  const index = new Map<string, number>();
  devices.forEach((d, i) => {
    if (!index.has(d.id)) index.set(d.id, i);
  });
  const adj: Edge[][] = devices.map(() => []);
  const transit = new Uint8Array(devices.length);
  const routing = new Uint8Array(devices.length);
  devices.forEach((d, i) => {
    transit[i] = carriesTraffic(d) ? 1 : 0;
    routing[i] = isRoutingDevice(d) ? 1 : 0;
  });
  input.links.forEach((l, li) => {
    if (l.sourceId === l.targetId) return;
    const a = index.get(l.sourceId);
    const b = index.get(l.targetId);
    if (a === undefined || b === undefined) return; // dangling: validate.ts reports it
    adj[a]!.push({ to: b, link: li });
    adj[b]!.push({ to: a, link: li });
  });
  return { devices, index, adj, transit, routing };
}

interface Tree {
  dist: Int32Array;
  prev: Int32Array;
  prevLink: Int32Array;
}

/**
 * Plain BFS from `src`. A node is always reachable as a destination, but only expanded
 * (passed through) when it's the source or `canExpand` allows — so a UPS can be the
 * target of a trace without ever relaying traffic for others.
 */
function bfs(g: Graph, src: number, canExpand: (i: number) => boolean): Tree {
  const n = g.devices.length;
  const dist = new Int32Array(n).fill(-1);
  const prev = new Int32Array(n).fill(-1);
  const prevLink = new Int32Array(n).fill(-1);
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;
  dist[src] = 0;
  queue[tail++] = src;
  while (head < tail) {
    const u = queue[head++]!;
    if (u !== src && !canExpand(u)) continue;
    const du = dist[u]!;
    for (const e of g.adj[u]!) {
      if (dist[e.to] !== -1) continue;
      dist[e.to] = du + 1;
      prev[e.to] = u;
      prevLink[e.to] = e.link;
      queue[tail++] = e.to;
    }
  }
  return { dist, prev, prevLink };
}

interface Walk {
  /** Device indices, first to last. */
  nodes: number[];
  /** Link indices; `links[i]` joins `nodes[i]` and `nodes[i + 1]`. */
  links: number[];
}

/** The tree path from the BFS source to `target`, or null when unreached. */
function walkTo(t: Tree, target: number): Walk | null {
  if (t.dist[target] === -1) return null;
  const nodes = [target];
  const links: number[] = [];
  for (let cur = target; t.prev[cur]! !== -1; cur = t.prev[cur]!) {
    links.push(t.prevLink[cur]!);
    nodes.push(t.prev[cur]!);
  }
  return { nodes: nodes.reverse(), links: links.reverse() };
}

/** An endpoint's IPv4 address (bare, no prefix): management IP first, else the first port IP. */
function addressOf(d: Device): string | null {
  const candidates = [d.managementIp, ...(d.interfaces ?? []).map((i) => i.ip)];
  for (const raw of candidates) {
    if (!raw) continue;
    const ip = stripPrefix(raw);
    if (parseIpv4(ip) !== null) return ip;
  }
  return null;
}

/**
 * The subnet an address lives in. Overlapping subnets (a /16 summary and a /24 inside
 * it) are legal in a design, and the most specific prefix is the one the host is really
 * on — the same longest-match a router would use. Ties go to the earlier-drawn subnet.
 */
function subnetOf(ip: string, subnets: readonly Subnet[]): Subnet | null {
  let best: Subnet | null = null;
  let bestPrefix = -1;
  for (const s of subnets) {
    const parsed = parseCidr(s.cidr);
    if (!parsed || !ipInCidr(ip, s.cidr)) continue;
    if (parsed.prefix > bestPrefix) {
      best = s;
      bestPrefix = parsed.prefix;
    }
  }
  return best;
}

const subnetLabel = (s: Subnet) =>
  s.name?.trim() ? `${s.name.trim()} (${s.cidr})` : s.cidr;

/** The device holding an address on its management IP or any port, or null. */
function ownerOf(ip: string, devices: readonly Device[]): Device | null {
  const want = parseIpv4(ip);
  if (want === null) return null;
  for (const d of devices) {
    const all = [d.managementIp, ...(d.interfaces ?? []).map((i) => i.ip)];
    if (all.some((raw) => raw !== undefined && parseIpv4(stripPrefix(raw)) === want))
      return d;
  }
  return null;
}

/** The port label a link names on device `d`: the first-class interface name, else the free-text label. */
function portLabel(d: Device, l: Link): string | undefined {
  const isSource = l.sourceId === d.id;
  const ifaceId = isSource ? l.sourceIfaceId : l.targetIfaceId;
  const text = isSource ? l.sourceInterface : l.targetInterface;
  const named = ifaceId
    ? d.interfaces?.find((i) => i.id === ifaceId)?.name.trim()
    : undefined;
  return named || text?.trim() || undefined;
}

/**
 * Access-VLAN evidence on one traversed link (model/portVlan reads the same places):
 * a single id typed on the link, and the VLAN of each port the link plugs into. Trunks
 * carry many VLANs, so they say nothing and are transparent.
 */
function accessVlans(l: Link, g: Graph): number[] {
  if (l.mode === 'trunk') return [];
  const out = new Set<number>();
  const tagged = singleVlan(l.vlan);
  if (tagged !== null) out.add(tagged);
  const ends: [string, string | undefined][] = [
    [l.sourceId, l.sourceIfaceId],
    [l.targetId, l.targetIfaceId],
  ];
  for (const [devId, ifaceId] of ends) {
    if (!ifaceId) continue;
    const i = g.index.get(devId);
    const v =
      i === undefined
        ? undefined
        : g.devices[i]!.interfaces?.find((p) => p.id === ifaceId)?.vlan;
    if (validVlan(v)) out.add(v);
  }
  return [...out];
}

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

function listNames(names: string[]): string {
  if (names.length <= 2) return names.join(' and ');
  return `${names.slice(0, 2).join(', ')} and ${plural(names.length - 2, 'other')}`;
}

/**
 * Trace whether `fromId` can reach `toId` in the design. See the file header for scope;
 * each step below documents what it decides and why.
 */
export function traceReachability(
  fromId: string,
  toId: string,
  input: ReachInput,
): ReachResult {
  const g = buildGraph(input);
  const a = g.index.get(fromId);
  const b = g.index.get(toId);
  const checks: ReachCheck[] = [];

  if (a === undefined || b === undefined) {
    const missing = [
      a === undefined ? fromId : null,
      b === undefined ? toId : null,
    ].filter((x): x is string => x !== null);
    return {
      verdict: 'no-path',
      headline: "Can't trace this: one of the devices isn't in the diagram any more.",
      hops: [],
      linkIds: [],
      checks: [
        {
          level: 'fail',
          code: 'unknown-device',
          text: `${plural(missing.length, 'device')} picked for this trace no longer exist${missing.length === 1 ? 's' : ''}.`,
          objectIds: missing,
        },
      ],
      disjointPaths: 0,
    };
  }

  const devA = g.devices[a]!;
  const devB = g.devices[b]!;
  const nameA = nameOf(devA);
  const nameB = nameOf(devB);
  const hopOf = (i: number): ReachHop => {
    const d = g.devices[i]!;
    return { deviceId: d.id, name: nameOf(d), type: d.type, routes: g.routing[i] === 1 };
  };

  if (a === b) {
    return {
      verdict: 'reachable',
      headline: `${nameA} is both ends of this trace — pick two different devices.`,
      hops: [hopOf(a)],
      linkIds: [],
      checks: [
        {
          level: 'ok',
          code: 'same-device',
          text: 'Both ends are the same device.',
          objectIds: [devA.id],
        },
      ],
      disjointPaths: 0,
    };
  }

  // 1. Physical path: fewest hops, never passing THROUGH gear that carries no traffic.
  const fromA = bfs(g, a, (i) => g.transit[i] === 1);
  const shortest = walkTo(fromA, b);

  if (!shortest) {
    const noLinks = (i: number) => g.adj[i]!.length === 0;
    if (noLinks(a)) checks.push(isolatedCheck(devA));
    if (noLinks(b)) checks.push(isolatedCheck(devB));
    if (!noLinks(a) && !noLinks(b)) {
      // Joined only through power/rack gear? Say so — "unconnected" would be untrue.
      const anyPath = walkTo(
        bfs(g, a, () => true),
        b,
      );
      const blocker = anyPath?.nodes.slice(1, -1).find((i) => g.transit[i] === 0);
      if (blocker !== undefined) {
        const via = g.devices[blocker]!;
        checks.push({
          level: 'fail',
          code: 'through-physical-only',
          text:
            `${nameA} and ${nameB} are only joined through ${nameOf(via)}, which is power or rack ` +
            "gear, not network gear — it doesn't carry traffic.",
          objectIds: [via.id, devA.id, devB.id],
        });
      } else {
        checks.push({
          level: 'fail',
          code: 'separate-parts',
          text: `${nameA} and ${nameB} are on separate, unconnected parts of the diagram.`,
          objectIds: [devA.id, devB.id],
        });
      }
    }
    return {
      verdict: 'no-path',
      headline: `${nameA} can't reach ${nameB} — there's no connection between them in the diagram.`,
      hops: [],
      linkIds: [],
      checks,
      disjointPaths: 0,
    };
  }

  // 2. Layer 3. The endpoints count as routing hops too: a router tracing to a host in
  // another subnet is itself the thing that routes.
  let walk = shortest;
  let l3Checked = false;
  let routedNeededButMissing = false;
  const routesOn = (w: Walk) => w.nodes.some((i) => g.routing[i] === 1);
  const transitRouters = (w: Walk) =>
    w.nodes.slice(1, -1).filter((i) => g.routing[i] === 1);

  const ipA = addressOf(devA);
  const ipB = addressOf(devB);
  const snA = ipA ? subnetOf(ipA, input.subnets) : null;
  const snB = ipB ? subnetOf(ipB, input.subnets) : null;

  const unaddressed = [ipA ? null : devA, ipB ? null : devB].filter(
    (d): d is Device => d !== null,
  );
  if (unaddressed.length) {
    checks.push({
      level: 'info',
      code: 'unaddressed',
      text:
        `${listNames(unaddressed.map(nameOf))} ${unaddressed.length === 1 ? 'has' : 'have'} no IP address, ` +
        "so NexMap can only check that they're connected, not that they can talk.",
      objectIds: unaddressed.map((d) => d.id),
    });
  }
  for (const [d, ip, sn] of [
    [devA, ipA, snA],
    [devB, ipB, snB],
  ] as const) {
    if (ip && !sn) {
      checks.push({
        level: 'info',
        code: 'no-subnet',
        text: `${nameOf(d)}'s address ${ip} isn't inside any subnet in the design, so the subnet checks are skipped.`,
        objectIds: [d.id],
      });
    }
  }
  if (ipA && ipB && parseIpv4(ipA) === parseIpv4(ipB)) {
    checks.push({
      level: 'warn',
      code: 'duplicate-address',
      text: `${nameA} and ${nameB} have the same address ${ipA} — only one of them would get the traffic.`,
      objectIds: [devA.id, devB.id],
    });
  }

  if (snA && snB) {
    if (snA.id === snB.id) {
      l3Checked = true;
      checks.push({
        level: 'ok',
        code: 'same-subnet',
        text: `Both are in subnet ${subnetLabel(snA)} — no routing needed.`,
        objectIds: [snA.id],
      });
      const via = transitRouters(walk);
      if (via.length) {
        // A router keeps each of its ports in a different subnet, so two hosts of ONE
        // subnet on either side of it can't simply talk: this is a warning, not a note.
        checks.push({
          level: 'warn',
          code: 'same-subnet-routed',
          text:
            `The only way between them goes through ${listNames(via.map((i) => nameOf(g.devices[i]!)))}, but both ` +
            'are in the same subnet. A router or firewall does not pass traffic within one subnet unless it is ' +
            'set up to bridge — check the addressing.',
          objectIds: via.map((i) => g.devices[i]!.id),
        });
      }
    } else {
      // Different subnets need something that routes. If the shortest path has none,
      // look for the nearest router both sides can reach and go through it — even when
      // that hairpins back over the same switch (router-on-a-stick), which is exactly
      // what real traffic would do.
      if (!routesOn(walk)) {
        const fromB = bfs(g, b, (i) => g.transit[i] === 1);
        let best = -1;
        let bestCost = Infinity;
        for (let i = 0; i < g.devices.length; i++) {
          if (g.routing[i] !== 1 || g.transit[i] !== 1) continue;
          const da = fromA.dist[i]!;
          const db = fromB.dist[i]!;
          if (da < 0 || db < 0) continue;
          if (da + db < bestCost) {
            best = i;
            bestCost = da + db;
          }
        }
        const toR = best >= 0 ? walkTo(fromA, best) : null;
        const bToR = best >= 0 ? walkTo(fromB, best) : null;
        if (toR && bToR) {
          walk = {
            nodes: [...toR.nodes, ...bToR.nodes.slice(0, -1).reverse()],
            links: [...toR.links, ...[...bToR.links].reverse()],
          };
          checks.push({
            level: 'info',
            code: 'detour-via-router',
            text:
              `The shortest connection has no router, so traffic has to go via ${nameOf(g.devices[best]!)} ` +
              'to cross between the subnets.',
            objectIds: [g.devices[best]!.id],
          });
        } else {
          routedNeededButMissing = true;
          checks.push({
            level: 'fail',
            code: 'no-router',
            text:
              `${nameA} (${snA.cidr}) and ${nameB} (${snB.cidr}) are in different subnets, and no router ` +
              'or firewall joins them.',
            objectIds: [devA.id, devB.id, snA.id, snB.id],
          });
        }
      }
      if (!routedNeededButMissing) {
        l3Checked = true;
        const routers = walk.nodes.filter((i) => g.routing[i] === 1);
        const names = [...new Set(routers.map((i) => nameOf(g.devices[i]!)))];
        checks.push({
          level: 'ok',
          code: 'routed',
          text: `Different subnets (${snA.cidr} and ${snB.cidr}); ${listNames(names)} can route between them.`,
          objectIds: [...new Set(routers.map((i) => g.devices[i]!.id))],
        });
        // Both ends need a working gateway: the reply has to find its way back too.
        for (const [d, i, sn] of [
          [devA, a, snA],
          [devB, b, snB],
        ] as const) {
          if (g.routing[i] !== 1) checks.push(...gatewayChecks(g, d, i, sn));
        }
      }
    }
  }

  // 3. VLAN continuity within each layer-2 stretch (a routing hop starts a new stretch).
  checks.push(...vlanChecks(g, walk, input.links));

  // 4. What the model can't see: firewall policy, and links that were only inferred.
  const seenFw = new Set<number>();
  for (const i of walk.nodes.slice(1, -1)) {
    const d = g.devices[i]!;
    if (d.type !== 'firewall' || seenFw.has(i)) continue;
    seenFw.add(i);
    checks.push({
      level: 'info',
      code: 'firewall',
      text: `Passes through firewall ${nameOf(d)} — NexMap doesn't model its rules, so check its policy allows this.`,
      objectIds: [d.id],
    });
  }
  const inferred = [...new Set(walk.links)]
    .map((li) => input.links[li]!)
    .filter((l) => l.inferred === true);
  if (inferred.length) {
    checks.push({
      level: 'info',
      code: 'inferred-link',
      text:
        `${plural(inferred.length, 'link')} on this path ${inferred.length === 1 ? 'was' : 'were'} inferred ` +
        'from a scan, not confirmed — the real cabling may differ.',
      objectIds: inferred.map((l) => l.id),
    });
  }

  // 5. Redundancy, over the same traffic-carrying graph the path uses. Info, not warn:
  // a single path still works, and most access edges are single-homed by design.
  const usable = g.devices.filter((_, i) => g.transit[i] === 1 || i === a || i === b);
  const disjointPaths = edgeDisjointPaths(usable, [...input.links], devA.id, devB.id);
  const linkIds = walk.links.map((li) => input.links[li]!.id);
  if (disjointPaths === 1) {
    checks.push({
      level: 'info',
      code: 'single-path',
      text: `There's only one path between ${nameA} and ${nameB} — a single link failure cuts them off.`,
      objectIds: [...new Set(linkIds)],
    });
  }

  const hops: ReachHop[] = walk.nodes.map((i, k) => {
    const hop = hopOf(i);
    if (k === 0) return hop;
    const l = input.links[walk.links[k - 1]!]!;
    const prevDev = g.devices[walk.nodes[k - 1]!]!;
    const outPort = portLabel(prevDev, l);
    const inPort = portLabel(g.devices[i]!, l);
    return {
      ...hop,
      viaLinkId: l.id,
      ...(outPort ? { outPort } : {}),
      ...(inPort ? { inPort } : {}),
    };
  });

  // 6. Verdict. A fail blocks; anything unchecked or warned caps it at "likely".
  const hasFail = checks.some((c) => c.level === 'fail');
  const hasWarn = checks.some((c) => c.level === 'warn');
  const verdict: ReachVerdict = hasFail
    ? 'blocked'
    : !l3Checked || hasWarn
      ? 'likely'
      : 'reachable';

  const hopText = plural(walk.links.length, 'hop');
  const throughNames = [
    ...new Set(transitRouters(walk).map((i) => nameOf(g.devices[i]!))),
  ];
  const through = throughNames.length ? `, through ${listNames(throughNames)}` : '';
  const headline =
    verdict === 'blocked'
      ? `${nameA} is connected to ${nameB}, but they're in different subnets and nothing on the way routes between them.`
      : verdict === 'likely'
        ? `${nameA} can probably reach ${nameB} in ${hopText}${through} — ` +
          (hasWarn ? 'but check the warnings below.' : "some of it couldn't be checked.")
        : `${nameA} can reach ${nameB} in ${hopText}${through}.`;

  return { verdict, headline, hops, linkIds, checks, disjointPaths };
}

function isolatedCheck(d: Device): ReachCheck {
  return {
    level: 'fail',
    code: 'isolated',
    text: `${nameOf(d)} has no connections at all.`,
    objectIds: [d.id],
  };
}

/**
 * An endpoint talking off-subnet needs its subnet's gateway set, held by some device,
 * and reachable from it without crossing another router (its own layer-2 island). All
 * warn-level: the path may well work, but the design as drawn doesn't show how.
 */
function gatewayChecks(g: Graph, d: Device, i: number, sn: Subnet): ReachCheck[] {
  const gw = sn.gateway?.trim() ? stripPrefix(sn.gateway) : '';
  if (!gw) {
    return [
      {
        level: 'warn',
        code: 'no-gateway',
        text: `Subnet ${subnetLabel(sn)} has no gateway set, so ${nameOf(d)} has nowhere to send traffic for other subnets.`,
        objectIds: [sn.id, d.id],
      },
    ];
  }
  const owner = ownerOf(gw, g.devices);
  if (!owner) {
    return [
      {
        level: 'warn',
        code: 'gateway-unassigned',
        text: `Gateway ${gw} for subnet ${subnetLabel(sn)} isn't assigned to any device.`,
        objectIds: [sn.id],
      },
    ];
  }
  const o = g.index.get(owner.id);
  if (o === undefined || o === i) return [];
  const island = bfs(g, i, (k) => g.transit[k] === 1 && g.routing[k] !== 1);
  if (island.dist[o]! >= 0) return [];
  return [
    {
      level: 'warn',
      code: 'gateway-unreachable',
      text: `${nameOf(d)} can't reach its gateway ${gw} (on ${nameOf(owner)}) without going through another router first.`,
      objectIds: [d.id, owner.id, sn.id],
    },
  ];
}

/**
 * Walk the path and, inside each layer-2 stretch, compare the access VLANs recorded on
 * the links. A different VLAN with no router in between means the frames can't get
 * across. One warning per stretch (the first change) keeps the list readable; no VLAN
 * data means no check, never a guess.
 */
function vlanChecks(g: Graph, walk: Walk, links: readonly Link[]): ReachCheck[] {
  const out: ReachCheck[] = [];
  let seen: { vlan: number; pos: number } | null = null;
  let warned = false;
  for (let k = 0; k < walk.links.length; k++) {
    if (k > 0 && g.routing[walk.nodes[k]!] === 1) {
      seen = null;
      warned = false;
    }
    const l = links[walk.links[k]!]!;
    for (const vlan of accessVlans(l, g)) {
      if (!seen) {
        seen = { vlan, pos: k };
        continue;
      }
      if (vlan === seen.vlan || warned) continue;
      warned = true;
      const from = nameOf(g.devices[walk.nodes[seen.pos]!]!);
      const to = nameOf(g.devices[walk.nodes[k + 1]!]!);
      out.push({
        level: 'warn',
        code: 'vlan-change',
        text: `VLAN changes from ${seen.vlan} to ${vlan} between ${from} and ${to} with no router in between.`,
        objectIds: [...new Set([links[walk.links[seen.pos]!]!.id, l.id])],
      });
    }
  }
  return out;
}
