/**
 * Magnetic cabling — pure, no React.
 *
 * A jack is ~15px; nobody should have to hit one. This decides which port the pointer
 * MEANS, and every surface (single rack, row view, 3D) uses the same answer for both the
 * live preview and the commit, so what you see highlighted is always what gets cabled.
 *
 * Precedence:
 *   1. directly on a jack             → that jack, free or not
 *   2. over another device            → its FIRST free jack that fits, in port order. Not the nearest:
 *                                       "plug it into that" means port 1, then port 2, …
 *   3. in open space, near a jack     → that jack, if free
 *
 * 2 and 3 only pick ports the cable fits (see model/portFit.ts). Aiming at one it doesn't
 * fit answers with the reason.
 *
 * The device the cable starts from is only reachable by (1): its neighbouring jacks are
 * always within reach, and snapping to them would loop every short drag back on itself.
 */
import type { Device, RackCable } from '@/model/types';
import { isPowerPort } from '@/model/powerPorts';
import { cableMisfit, connector, endAt, misfit, ruleFor, isNeeded } from '@/model/portFit';
import { portAt, portCenter, type PortTarget } from './portHit';

/** How far the magnet reaches, in SCREEN px — it should feel the same at every zoom. */
export const SNAP_REACH_PX = 26;

/**
 * With the Cable tool, jacks smaller than this scale are too small to have been aimed at, so
 * landing on one is an accident and rule 2 applies. Without the tool a jack is always exact.
 */
export const AIM_SCALE = 0.75;

export interface DeviceBox {
  id: string;
  box: { x: number; y: number; w: number; h: number };
}

export interface PortSnap {
  port: PortTarget;
  /** False → already cabled; the drop will be refused, and the UI says so up front. */
  free: boolean;
  /** The plug doesn't fit this port: why, in words for the user. Then `free` is false. */
  why?: string;
}

export const portKey = (p: { deviceId: string; ifaceId: string }): string =>
  `${p.deviceId}:${p.ifaceId}`;

/** Cable id by port. Pass `ignore` to treat a cable being re-plugged as already out. */
export function usedPorts(cables: readonly RackCable[], ignore?: string): Map<string, string> {
  const used = new Map<string, string>();
  for (const c of cables) {
    if (c.id === ignore) continue;
    used.set(portKey(c.aEnd), c.id);
    used.set(portKey(c.bEnd), c.id);
  }
  return used;
}

/** Keys of every mains outlet, so the magnet never picks an outlet for a data cable. */
export function powerPortKeys(devices: readonly Device[]): Set<string> {
  const out = new Set<string>();
  for (const d of devices)
    for (const i of d.interfaces ?? [])
      if (isPowerPort(d, i)) out.add(portKey({ deviceId: d.id, ifaceId: i.id }));
  return out;
}

/** Why a cable from `a` can't land on `b`, or null when it can. */
export type FitCheck = (a: PortTarget, b: PortTarget) => string | null;

export function fitCheck(devices: readonly Device[]): FitCheck {
  const byId = new Map(devices.map((d) => [d.id, d]));
  return (a, b) => cableMisfit((id) => byId.get(id), a, b);
}

/** Whether a cable from `a` to `b` takes a module, a converter or another cord. */
export function betweenCheck(devices: readonly Device[]): (a: PortTarget, b: PortTarget) => boolean {
  const byId = new Map(devices.map((d) => [d.id, d]));
  return (a, b) => {
    const [p, q] = [endAt((id) => byId.get(id), a), endAt((id) => byId.get(id), b)];
    const rule = p && q ? ruleFor(connector(p), connector(q)) : 'fits';
    return rule !== 'fits' && rule !== 'never' && isNeeded(rule);
  };
}

export function deviceBoxAt(
  boxes: readonly DeviceBox[],
  x: number,
  y: number,
): DeviceBox | null {
  return (
    boxes.find(
      ({ box: b }) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h,
    ) ?? null
  );
}

const inBox = (b: DeviceBox['box'], p: { x: number; y: number }) => p.x >= b.x - 1 && p.x <= b.x + b.w + 1 && p.y >= b.y - 1 && p.y <= b.y + b.h + 1;

function nearest(ports: readonly PortTarget[], x: number, y: number): PortTarget | null {
  let best: PortTarget | null = null;
  let bestD = Infinity;
  for (const p of ports) {
    const c = portCenter(p);
    const d = (c.x - x) ** 2 + (c.y - y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

export interface SnapScene {
  ports: PortTarget[];
  boxes: readonly DeviceBox[];
  used: ReadonlyMap<string, string>;
  power: ReadonlySet<string>;
  misfit: FitCheck;
  /** Pairs that need something in between: taken only when nothing fits by itself. */
  between?: (a: PortTarget, b: PortTarget) => boolean;
}

export function snapPort(
  scene: SnapScene,
  source: PortTarget | null,
  x: number,
  y: number,
  /** Reach in scene units: SNAP_REACH_PX / scale. */
  reach: number,
  /** False → jacks are too small on screen to be exact; see AIM_SCALE. */
  aimable = true,
): PortSnap | null {
  const { ports, boxes, used, power } = scene;
  const isFree = (p: PortTarget) => !used.has(portKey(p));
  const whyNot = (p: PortTarget) => (source ? scene.misfit(source, p) : null);

  const direct = aimable ? portAt(ports, x, y) : null;
  if (direct) {
    if (source && portKey(direct) === portKey(source)) return null;
    // The front of a joined pair is taken: the cable goes to the back of the same socket.
    const behind =
      isFree(direct) ? undefined : ports.find((p) => p.deviceId === direct.deviceId && p.x === direct.x && p.y === direct.y && isFree(p));
    if (behind && source && !whyNot(behind)) return { port: behind, free: true };
    const why = whyNot(direct);
    return why ? { port: direct, free: false, why } : { port: direct, free: isFree(direct) };
  }

  const sameKind = (p: PortTarget) =>
    !source || power.has(portKey(p)) === power.has(portKey(source));
  const usable = (p: PortTarget) =>
    p.deviceId !== source?.deviceId && sameKind(p) && isFree(p) && !whyNot(p);

  const over = deviceBoxAt(boxes, x, y);
  if (over) {
    if (over.id === source?.deviceId) return null;
    // A unit has two faces, and only the one under the pointer is meant.
    const own = ports.filter((p) => p.deviceId === over.id && inBox(over.box, portCenter(p)));
    const fitting = own.filter((p) => sameKind(p) && !whyNot(p));
    const extra = (p: PortTarget) => !!source && !!scene.between?.(source, p);
    const free = fitting.find((p) => isFree(p) && !extra(p)) ?? fitting.find(isFree);
    if (free) return { port: free, free: true };
    const full = nearest(fitting, x, y);
    if (full) return { port: full, free: false };
    const other = nearest(own, x, y);
    const why = other && whyNot(other);
    return why ? { port: other, free: false, why } : null;
  }

  // Distance first: this runs on every pointer move, over every port in view.
  const inReach = ports.filter((p) => {
    const c = portCenter(p);
    return Math.hypot(c.x - x, c.y - y) <= reach;
  });
  const near = nearest(inReach.filter(usable), x, y);
  return near && { port: near, free: true };
}

export interface PortPair {
  a: { deviceId: string; ifaceId: string };
  b: { deviceId: string; ifaceId: string };
}

/**
 * The runs that would follow the cable just made: port 1→1 suggests 2→2, 3→3… Stops at
 * the end of either device, and skips ports that are in use or don't fit each other,
 * keeping the two devices in step.
 */
export function followingPairs(
  a: Device,
  b: Device,
  last: PortPair,
  used: ReadonlyMap<string, string>,
): PortPair[] {
  if (a.id === b.id) return [];
  const rest = (d: Device, ifaceId: string) => {
    const all = d.interfaces ?? [];
    const from = all.findIndex((i) => i.id === ifaceId);
    const lastIface = all[from];
    if (from < 0 || !lastIface) return [];
    const power = isPowerPort(d, lastIface);
    // A run stays on its face of a patch panel: after port 24 comes no port, not the rear of 1.
    const rear = lastIface.side === 'rear';
    return all.slice(from + 1).filter((i) => isPowerPort(d, i) === power && (i.side === 'rear') === rear);
  };
  const as = rest(a, last.a.ifaceId);
  const bs = rest(b, last.b.ifaceId);
  const out: PortPair[] = [];
  for (let i = 0; i < Math.min(as.length, bs.length); i++) {
    const pair: PortPair = {
      a: { deviceId: a.id, ifaceId: as[i]!.id },
      b: { deviceId: b.id, ifaceId: bs[i]!.id },
    };
    const fits = !misfit({ device: a, iface: as[i]! }, { device: b, iface: bs[i]! });
    if (fits && !used.has(portKey(pair.a)) && !used.has(portKey(pair.b))) out.push(pair);
  }
  return out;
}

export interface CableGrip {
  /** The end that stays put. */
  source: PortTarget;
  /** Set when an existing cable's plug was grabbed: `origin` is the jack it came out of. */
  replug?: { cableId: string; end: 'a' | 'b'; origin: PortTarget; color: string };
}

/**
 * What a press picks up, or null when it isn't a cabling press (→ the device gets it).
 *
 * `jacksHittable` is the E20 zoom gate: below the near tier a jack is ~2px, and letting an
 * invisible target win would turn a device drag into a stray cable. The Cable tool lifts
 * the gate, because with it on there is nothing else a press could mean.
 */
export function resolveGrip(
  scene: SnapScene & { cables: readonly RackCable[] },
  opts: { jacksHittable: boolean; tool: boolean; x: number; y: number; aimable?: boolean },
): CableGrip | null {
  const { ports, boxes, used, cables } = scene;
  const exact = opts.tool ? (opts.aimable ?? true) : opts.jacksHittable;
  const jack = exact ? portAt(ports, opts.x, opts.y) : null;
  if (jack) {
    const cable = cables.find((c) => c.id === used.get(portKey(jack)));
    if (!cable) return { source: jack };
    const end = portKey(cable.aEnd) === portKey(jack) ? 'a' : 'b';
    const farKey = portKey(end === 'a' ? cable.bEnd : cable.aEnd);
    const far = ports.find((p) => portKey(p) === farKey);
    // The far plug may be on a face we can't see: nothing honest to draw a cable from.
    if (!far) return null;
    return { source: far, replug: { cableId: cable.id, end, origin: jack, color: cable.color } };
  }
  if (!opts.tool) return null;
  const box = deviceBoxAt(boxes, opts.x, opts.y);
  if (!box) return null;
  const best = snapPort({ ...scene, boxes: [box] }, null, opts.x, opts.y, 0, false);
  return best?.free ? { source: best.port } : null;
}
