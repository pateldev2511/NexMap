/**
 * Connector geometry (Phase 2). Pure helpers shared by rendering, hit-handles,
 * and tests. A connector runs source-center → waypoints → target-center.
 */
import type { Device, Link } from '@/model/types';
import { placeDevice } from './sprites';

export interface Pt {
  x: number;
  y: number;
}

export function center(d: Device): Pt {
  return { x: d.x + d.width / 2, y: d.y + d.height / 2 };
}

/**
 * Point on the visible 3D icon boundary facing `toward`. The model still stores
 * links between device IDs; this helper trims rendered lines so they meet the
 * icon object instead of visually running into the device center.
 */
export function iconEdgePoint(device: Device, toward: Pt): Pt {
  const c = center(device);
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  if (dx === 0 && dy === 0) return c;
  const { box } = placeDevice(device, 'hero', c.x, c.y);
  const rx = box.w / 2 + 4;
  const ry = box.h / 2 + 4;
  const t = 1 / Math.sqrt((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry));
  return { x: c.x + dx * t, y: c.y + dy * t };
}

/** Full ordered point list of a connector. */
export function connectorPoints(link: Link, source: Device, target: Device): Pt[] {
  return [center(source), ...(link.waypoints ?? []), center(target)];
}

/** Unordered device-pair key for grouping parallel links. */
export function pairKey(link: Link): string {
  return [link.sourceId, link.targetId].sort().join('|');
}

// ── Semantic stroke (Stage: connectors) ─────────────────────────────────────

export const DEFAULT_LINK_WIDTH = 2.25;
/** Allowed manual stroke-width range (the inspector slider bounds). */
export const MIN_LINK_WIDTH = 1;
export const MAX_LINK_WIDTH = 8;

/** Minimal health context for stroke derivation (subset of HealthReport). */
export interface StrokeHealth {
  criticalLinkPairs: string[];
  conflictLinkIds: string[];
}

export interface LinkStroke {
  /** Explicit stroke color, or null to use the surface default (theme grey in-app, #94a3b8 in export). */
  color: string | null;
  dashed: boolean;
  width: number;
}

export const HEALTH_AMBER = '#d97706';
export const HEALTH_RED = '#dc2626';
/** Concrete default used where CSS vars don't resolve (SVG/PNG/HTML export). */
export const EXPORT_DEFAULT_STROKE = '#94a3b8';

/** Default "signal" hue for the animated packet flow on an idle, healthy link.
 *  Matches the design system's --accent-2 (cyan companion / signal channel). */
export const SIGNAL_DEFAULT = '#22d3ee';

/**
 * The hue of the animated signal packets that travel along a link. The flow is a
 * second visual channel layered over {@link deriveLinkStroke}: it should read as
 * "traffic", so it leans brighter than the static cable. Precedence:
 *   selected → live accent · health (red/amber) → that urgency colour ·
 *   manual link colour → its own hue · otherwise → the cyan signal default.
 * Returns a CSS value (may be a var()); callers paint it onto the flow overlay.
 */
export function signalColor(stroke: LinkStroke, selected: boolean): string {
  if (selected) return 'var(--accent)';
  if (stroke.color === HEALTH_RED || stroke.color === HEALTH_AMBER) return stroke.color;
  if (stroke.color) return stroke.color;
  return `var(--accent-2, ${SIGNAL_DEFAULT})`;
}

/**
 * Resolve a link's stroke from manual overrides + topology health. ONE source of truth
 * shared by flat render, iso render, and SVG export so they never drift.
 *
 * Color precedence: manual `link.color` wins; else conflict→red, critical bridge→amber,
 * else default grey. Dash is INDEPENDENT: inferred (scan-derived) → dashed; else honor
 * `link.style`. Width: manual `link.width` (inspector slider) or the default — bandwidth
 * no longer drives thickness (it stays a data/label field).
 */
export function deriveLinkStroke(
  link: Link,
  health: StrokeHealth | null,
  /** Whether this link is the sole member of its device pair (parallel members aren't critical). */
  soleMember: boolean,
): LinkStroke {
  const conflict = health?.conflictLinkIds.includes(link.id) ?? false;
  const critical =
    soleMember && (health?.criticalLinkPairs.includes(pairKey(link)) ?? false);

  let color: string | null;
  if (link.color) color = link.color;
  else if (conflict) color = HEALTH_RED;
  else if (critical) color = HEALTH_AMBER;
  else color = null; // surface default (theme grey in-app, EXPORT_DEFAULT_STROKE in export)

  const dashed = link.inferred === true || link.style === 'dashed';
  const width = link.width ?? DEFAULT_LINK_WIDTH;
  return { color, dashed, width };
}

/** Perpendicular gap between neighbouring parallel links at the run's midpoint. */
export const PARALLEL_LINK_SPACING = 18;

/**
 * Turn a straight run into an elbow through its middle. It leaves along the longer axis, so
 * devices above one another get a down-across-down run and never a detour out to the side.
 */
export function orthogonalPoints(a: Pt, b: Pt): Pt[] {
  if (a.x === b.x || a.y === b.y) return [a, b]; // already straight
  if (Math.abs(b.y - a.y) > Math.abs(b.x - a.x)) {
    const midY = (a.y + b.y) / 2;
    return [a, { x: a.x, y: midY }, { x: b.x, y: midY }, b];
  }
  const midX = (a.x + b.x) / 2;
  return [a, { x: midX, y: a.y }, { x: midX, y: b.y }, b];
}

const CURVE_STEPS = 20;

/** A smooth S through the same corridor as the elbow, as a fine polyline. */
export function curvedPoints(a: Pt, b: Pt): Pt[] {
  if (a.x === b.x || a.y === b.y) return [a, b];
  const [c1, c2] = orthogonalPoints(a, b).slice(1, 3) as [Pt, Pt];
  const at = (t: number, k: 'x' | 'y') => {
    const u = 1 - t;
    return u * u * u * a[k] + 3 * u * u * t * c1[k] + 3 * u * t * t * c2[k] + t * t * t * b[k];
  };
  return Array.from({ length: CURVE_STEPS + 1 }, (_, i) => {
    const t = i / CURVE_STEPS;
    return i === 0 ? a : i === CURVE_STEPS ? b : { x: at(t, 'x'), y: at(t, 'y') };
  });
}

/**
 * The center-to-center route a link is drawn along, before icon-edge trimming and
 * parallel fanning: the elbow or curve when routed so with no waypoints, else
 * source → waypoints → target. Culling tests this, so it must follow the renderer.
 */
export function routePoints(link: Link, source: Device, target: Device): Pt[] {
  if ((link.waypoints?.length ?? 0) === 0) {
    if (link.routing === 'orthogonal') return orthogonalPoints(center(source), center(target));
    if (link.routing === 'curved') return curvedPoints(center(source), center(target));
  }
  return connectorPoints(link, source, target);
}

/** A point a short distance from `from` toward `to` (for endpoint labels). */
export function alongFrom(from: Pt, to: Pt, dist: number): Pt {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  return { x: from.x + (dx / len) * dist, y: from.y + (dy / len) * dist };
}

/** SVG path data for a polyline through the points. */
export function pathD(points: Pt[]): string {
  if (points.length === 0) return '';
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x} ${p.y}`).join(' ');
}

/** Midpoints of each segment (insertion points for new waypoints). */
export function segmentMidpoints(points: Pt[]): Pt[] {
  const mids: Pt[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    mids.push({
      x: (points[i]!.x + points[i + 1]!.x) / 2,
      y: (points[i]!.y + points[i + 1]!.y) / 2,
    });
  }
  return mids;
}
