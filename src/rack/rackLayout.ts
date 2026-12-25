/**
 * Shared pixel geometry for the rack designer (schema v3).
 *
 * This is the "share the math, fork the markup" boundary from the eng review: BOTH
 * the live SVG editor (var() colors, interaction) and the pure export renderer
 * (literal hex, no foreignObject) import their LAYOUT from here, so a device's panel,
 * jacks, and U position are computed in exactly ONE place. Pure + deterministic.
 */
import type { Device, Rack } from '@/model/types';
import type { RackArea } from './areas';
import { railChannel, slotOf, topU } from './rackModel';
import { BRACKET_LENGTH_MM } from './rackTypes';
import { facing, isBracket, isOnWall, isSideways } from './wall';

/** Pixels per rack unit. Generous so a 1U panel + its jacks read clearly. */
export const U_PX = 30;
/** Left gutter holding the U numbers. */
export const GUTTER_PX = 28;
/** Mounting-rail width on each side of the bay. */
export const RAIL_PX = 10;
/** Inner bay width (where devices mount), before rails. */
export const BAY_W = 600;
/** Outer padding inside the cabinet frame. */
export const FRAME_PAD = 14;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Drawn pixels per millimetre, up and down. */
export const PX_PER_MM = U_PX / 44.45;

/** The height of the frame round the bay: the whole rack, but for a bracket. */
export const frameHeight = (rack: Pick<Rack, 'ruHeight'>): number => FRAME_PAD * 2 + rack.ruHeight * U_PX;

/**
 * A vertical bracket is drawn twice, one over the other: its faces as they are seen from above,
 * and under them the gear from the front, as it hangs down the wall. This is how far down the
 * bracket itself reaches in the lower one.
 */
export const bracketReach = (rack: Pick<Rack, 'depthMm'>): number =>
  Math.min(1200, Math.max(120, rack.depthMm ?? BRACKET_LENGTH_MM)) * PX_PER_MM;

/** Above and below the gear of a bracket that lies on its side. */
export const SIDE_PAD = 16;
/** How much of the wall a bracket takes, top to bottom: its length, or the width of the gear when that lies on its side. */
export const bracketTall = (rack: Pick<Rack, 'depthMm' | 'portsFace'>): number => (isSideways(rack) ? BAY_W + SIDE_PAD * 2 : bracketReach(rack));

/** Full pixel size of the rack (frame + gutter + bay), front view, with what hangs from a bracket. */
export function cabinetSize(rack: Rack): { width: number; height: number } {
  return {
    width: FRAME_PAD * 2 + GUTTER_PX + BAY_W,
    height: frameHeight(rack) + (isBracket(rack) ? bracketTall(rack) : 0),
  };
}

/** Horizontal space between adjacent cabinets in the multi-rack row view. */
export const RACK_GUTTER = 48;

/**
 * Top-left origin of the bay (device coordinate space) within the cabinet. In the
 * single-rack editor `offsetX` is 0; in the multi-rack row the cabinet is shifted right
 * by its placement offset (see `rowLayout`).
 */
export function bayOrigin(offsetX = 0, offsetY = 0): { x: number; y: number } {
  return { x: offsetX + FRAME_PAD + GUTTER_PX, y: offsetY + FRAME_PAD };
}

/** A rack on a wall hangs with its top about this high, so that people can reach it. */
const REACH_PX = 2000 * PX_PER_MM;
const LOWEST_PX = 300 * PX_PER_MM;
/** Gear in a bracket hangs lower: people have to look down into its ports. */
const BRACKET_TOP_PX = 1500 * PX_PER_MM;
/** With no floor rack to compare with, the empty wall under them is cut short to this. */
const CUT_PX = 150;
/** The same under a bracket, so that there is room for gear that is longer than it. */
const BRACKET_CUT_PX = 330;

/**
 * How far above the floor each rack's lower edge is drawn: 0 for one that stands there. To
 * scale beside floor racks. When every rack is on a wall most of the bare wall is left out,
 * and `cut` says so.
 */
export function rackLifts(racks: readonly Rack[]): { lifts: number[]; cut: boolean } {
  const lift = (r: Rack) => (isBracket(r) ? (facing(r) === 'up' ? BRACKET_TOP_PX : REACH_PX) - bracketTall(r) : REACH_PX - cabinetSize(r).height);
  const lifts = racks.map((r) => (isOnWall(r) ? Math.max(LOWEST_PX, lift(r)) : 0));
  const low = Math.min(...lifts);
  const least = racks.some(isBracket) ? BRACKET_CUT_PX : CUT_PX;
  if (racks.length === 0 || low <= least) return { lifts, cut: false };
  return { lifts: lifts.map((l) => l - low + least), cut: true };
}

/** Between one area and the next, where cables between them are seen to leave. */
export const AREA_GAP = 130;
/** Between two rows of racks in one room, on top of what is between two racks. */
const ROW_GAP = 70;
/** From an area's edge to the first cabinet in it. */
export const AREA_PAD = 64;
/** From the top of the highest rack to the ceiling of an area: cables to other areas run here. */
export const AREA_TOP = 72;
/** The height those cables run at. */
export const TRAY_Y = -30;
const AREA_MIN_W = 640;
/** What is drawn of the floor. */
export const FLOOR_H = 12;

/** How wide a rack is with the faces that are drawn of it, given the width of one. */
export type RackSpan = (rack: Rack, width: number) => number;
export const frontOnly: RackSpan = (_, width) => width;

export interface RackPlacement {
  rack: Rack;
  offsetX: number;
  /** Top of the cabinet. */
  y: number;
  size: { width: number; height: number };
}

/** A rack's sign, which reaches over the ceiling of its area when zoomed out (screen px). */
const RACK_SIGN = 34;
/** Where the signs of an area begin, above the highest rack. */
export const ceiling = (scale: number) => -Math.max(AREA_TOP * scale, RACK_SIGN);
/** Room (screen px) the signs over an area need, with this many rows of cables out. */
export const signsHeight = (rows: number): number => RACK_SIGN + 52 + rows * 29;

export interface RowZone {
  area: RackArea;
  x: number;
  w: number;
  /** The rows its racks stand in, under them; empty when the room has none. */
  rows: { id: string; name: string; x: number; w: number }[];
}

export interface RowLayout {
  placements: RackPlacement[];
  /** One per area, in order; empty when the racks have none. */
  zones: RowZone[];
  width: number;
  /** From the top of the highest rack to the floor. */
  height: number;
  /** Bare wall was left out under racks that are all on a wall. */
  cut: boolean;
}

/**
 * Lay cabinets left-to-right over one floor, for the row view and the exports: those on the
 * floor stand on it, those on a wall hang at their height above it. With `areas`, each area's
 * racks stand together in a zone of their own. `span` is how wide a rack is with all the
 * faces drawn. Pure + deterministic.
 */
export function rowLayout(
  racks: readonly Rack[],
  areas: readonly RackArea[] = [],
  span: RackSpan = frontOnly,
): RowLayout {
  const ordered = areas.length > 0 ? areas.flatMap((a) => a.racks) : [...racks];
  const { lifts, cut } = rackLifts(ordered);
  const sizes = ordered.map(cabinetSize);
  const height = Math.max(areas.length > 0 ? 420 : 0, ...sizes.map((s, i) => s.height + lifts[i]!));
  const placements: RackPlacement[] = [];
  const zones: RowZone[] = [];
  const newRow = (i: number, from: number, rows: RackArea['rows']) => rows.length > 0 && i > from && ordered[i]!.locationId !== ordered[i - 1]!.locationId;
  const stand = (from: number, count: number, x: number, rows: RackArea['rows'] = []): number => {
    for (let i = from; i < from + count; i++) {
      const size = sizes[i]!;
      if (newRow(i, from, rows)) x += ROW_GAP;
      placements.push({ rack: ordered[i]!, offsetX: x, y: height - lifts[i]! - size.height, size });
      x += span(ordered[i]!, size.width) + RACK_GUTTER;
    }
    return count > 0 ? x - RACK_GUTTER : x;
  };
  if (areas.length === 0) return { placements, zones, width: stand(0, ordered.length, 0), height, cut };
  let x = 0;
  let from = 0;
  for (const area of areas) {
    const n = area.racks.length;
    const gaps = area.racks.filter((_, i) => newRow(from + i, from, area.rows)).length * ROW_GAP;
    const wide = area.racks.reduce((w, r, i) => w + span(r, sizes[from + i]!.width) + RACK_GUTTER, gaps) - (n > 0 ? RACK_GUTTER : 0);
    const w = Math.max(AREA_MIN_W, wide + AREA_PAD * 2);
    stand(from, n, x + (w - wide) / 2, area.rows);
    const rows = area.rows.flatMap(({ id, name }) => {
      const own = placements.slice(from).filter((p) => p.rack.locationId === id);
      const [first, last] = [own[0], own[own.length - 1]];
      return first && last ? [{ id, name, x: first.offsetX, w: last.offsetX + span(last.rack, last.size.width) - first.offsetX }] : [];
    });
    zones.push({ area, x, w, rows });
    from += n;
    x += w + AREA_GAP;
  }
  return { placements, zones, width: x - AREA_GAP, height, cut };
}

/**
 * y (top) of a given U row's top edge within the bay. U1 sits at the bottom; in a bracket, seen
 * from above with the wall at the top, it is the row nearest the wall.
 */
export function uToY(rack: Rack, ru: number, ruSpan: number): number {
  if (isBracket(rack)) return (ru - 1) * U_PX;
  // The top unit (ru+span-1) determines the top edge.
  return (rack.ruHeight - topU({ ru, ruSpan })) * U_PX;
}

/** The U at this y within the bay, whatever is there; outside the bay, the nearest one. */
export function uAtY(rack: Rack, y: number): number {
  const row = Math.max(0, Math.min(rack.ruHeight - 1, Math.floor(y / U_PX)));
  return isBracket(rack) ? row + 1 : rack.ruHeight - row;
}

/** How many U further one step up the drawing is: 1, or -1 in a bracket. */
export const stepUp = (rack: Rack): 1 | -1 => (isBracket(rack) ? -1 : 1);

/**
 * Device rectangle in BAY-LOCAL pixels (front view). Honors half-width bays.
 * Rail-mounted (0U) devices render as a thin vertical strip in the side channel.
 */
export function deviceRect(rack: Rack, device: Device): Rect {
  const s = slotOf(device);
  const innerW = BAY_W - RAIL_PX * 2;
  const y = uToY(rack, s.ru, s.ruSpan);
  const h = s.ruSpan * U_PX;
  if (s.mount === 'rail') {
    // Side rail: thin strip hugging the left or right rail of the channel it's in.
    return { x: railChannel(s) === 'left' ? RAIL_PX : BAY_W - RAIL_PX - 16, y, w: 16, h };
  }
  if (s.bay === 'left') return { x: RAIL_PX, y, w: innerW / 2 - 2, h };
  if (s.bay === 'right') return { x: RAIL_PX + innerW / 2 + 2, y, w: innerW / 2 - 2, h };
  return { x: RAIL_PX, y, w: innerW, h };
}

/** y of a U-number label's vertical center within the gutter (1-based U). */
export function uLabelCenterY(rack: Rack, u: number): number {
  return uToY(rack, u, 1) + U_PX / 2;
}

export interface PortRect extends Rect {
  ifaceId: string;
  name: string;
}

/**
 * Lay out a device's ports as a jack grid that FILLS the panel space to the right of
 * the name (using the otherwise-empty middle), sizing jacks as large as they fit and
 * centering the grid in that area. Default row count: ≤8 ports → one prominent row;
 * more → two rows. Callers force realism with `rows` (e.g. a 24-port PATCH panel is
 * one row, not 2×12) and `groupEvery`/`groupGap` (keystone banks of 6, switch port
 * banks) — real gear separates its ports into groups, not one undifferentiated strip.
 * Returns one rect per interface (panel-local coords) for BOTH drawing and hit-testing.
 */

/**
 * The realistic patch-panel port layout — ONE row, banked in 6s. Shared by BOTH
 * the photo skin (the pixels users see) AND devicePortLayout (the hit markers +
 * cable endpoints) so the two can never drift: a 24-port panel draws 1×24 and
 * you can click exactly where the ports are. (A 2-row skin + 1-row hit markers
 * is precisely the desync this constant prevents.)
 */
export const PATCH_PORT_OPTS = {
  rows: 1,
  // A real panel has a brand margin at the left edge; 28px was too narrow for the
  // printed label, so the name ran under ports 1-2. Widening it costs ~2px of jack
  // pitch on a 24-port panel and buys an honest margin. Shared by the photo skin AND
  // devicePortLayout, so drawn ports and hit markers move together.
  nameZone: 104,
  rightInset: 12,
  gap: 2,
  groupEvery: 6,
  groupGap: 7,
  // 15px keystones leave a 1U panel room for its model line under the row.
  maxJack: 15,
} as const;

export function portLayout(
  panel: Rect,
  ports: { id: string; name: string }[],
  opts: {
    gap?: number;
    rightInset?: number;
    nameZone?: number;
    maxJack?: number;
    /** Force the row count (e.g. patch panel = 1). Default: ≤8 → 1, else 2. */
    rows?: number;
    /** Insert `groupGap` extra px after every `groupEvery` COLUMNS (banks of ports). */
    groupEvery?: number;
    groupGap?: number;
  } = {},
): PortRect[] {
  const n = ports.length;
  if (n === 0) return [];
  const gap = opts.gap ?? 3;
  // Left strip reserved for the brand label. A half-width bay gives up label before ports.
  const nameZone = Math.min(opts.nameZone ?? 98, panel.w * 0.18);
  const rightInset = opts.rightInset ?? 10;
  const maxJack = opts.maxJack ?? 20;
  const groupEvery = opts.groupEvery ?? 0;
  const groupGap = opts.groupGap ?? 0;

  const areaX = panel.x + nameZone;
  // The 20px floor must never exceed the panel itself: a 0U PDU strip is only 16px
  // wide, and an unclamped floor pushed its outlets 1.5px outside the chassis.
  const areaW = Math.max(
    Math.min(20, Math.max(4, panel.w - 2)),
    panel.w - nameZone - rightInset,
  );
  const areaY = panel.y + 4;
  const areaH = Math.max(8, panel.h - 8);

  const rows = Math.max(1, opts.rows ?? (n <= 8 ? 1 : 2));
  const cols = Math.ceil(n / rows);
  // Bank separators sit between column groups; reserve their width before sizing jacks.
  const numGroupGaps = groupEvery > 0 ? Math.floor((cols - 1) / groupEvery) : 0;
  const totalGroupGap = numGroupGaps * groupGap;
  // Size jacks to fill the available width (capped), then constrain by row height.
  const jackW = Math.max(
    Math.min(7, Math.max(3, (areaW - (cols - 1) * gap - totalGroupGap) / cols)),
    Math.min(maxJack, (areaW - (cols - 1) * gap - totalGroupGap) / cols),
  );
  const jackH = Math.max(6, Math.min(jackW, (areaH - (rows - 1) * gap) / rows));
  const gridW = cols * jackW + (cols - 1) * gap + totalGroupGap;
  const gridH = rows * jackH + (rows - 1) * gap;
  // Center the grid in the port area so the previously-empty middle gets used.
  const startX = areaX + Math.max(0, (areaW - gridW) / 2);
  const startY = areaY + Math.max(0, (areaH - gridH) / 2);

  // Column-major fill so a switch's 2 rows read odd-on-top / even-on-bottom.
  const out: PortRect[] = [];
  for (let i = 0; i < n; i++) {
    const col = Math.floor(i / rows);
    const row = i % rows;
    const groupsBefore = groupEvery > 0 ? Math.floor(col / groupEvery) : 0;
    out.push({
      x: startX + col * (jackW + gap) + groupsBefore * groupGap,
      y: startY + row * (jackH + gap),
      w: jackW,
      h: jackH,
      ifaceId: ports[i]!.id,
      name: ports[i]!.name,
    });
  }
  return out;
}
