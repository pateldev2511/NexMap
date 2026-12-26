/**
 * The room round the racks: walls, the floor line, brackets under what hangs, and the way a
 * cable to another area takes out of the room. SVG strings, shared by the row view (theme
 * variables) and the exports (literal colours), so both show the same.
 */
import { AREA_TOP, FLOOR_H, frontOnly, TRAY_Y, type RackSpan, type RackPlacement, type RowLayout } from './rackLayout';
import type { CablePoint } from './cablePath';
import { isBracket, isOnWall } from './wall';

export interface RoomPaint {
  wall: string;
  /** Edges of the wall, and the skirting. */
  line: string;
  floor: string;
  metal: string;
}

/** In the theme's colours, for drawings on the page. */
export const ROOM: RoomPaint = {
  wall: 'var(--room-wall)',
  line: 'var(--room-line)',
  floor: 'var(--room-floor)',
  metal: 'var(--room-metal)',
};

const n = (v: number) => Number(v.toFixed(1));
/** Wall drawn round a rack that hangs, where there is no area to be its wall. */
const WALL_MARGIN = 40;

const rect = (x: number, y: number, w: number, h: number, fill: string, more = '') =>
  `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${fill}"${more}/>`;

/** The floor: a line with the hatching drawings use for ground. */
function floorPart(x: number, y: number, w: number, p: RoomPaint): string {
  let ticks = '';
  for (let at = x + 6; at < x + w - 4; at += 18) ticks += `M${n(at + 8)} ${n(y + 2)}l-7 ${FLOOR_H - 3}`;
  return `<path d="${ticks}" stroke="${p.floor}" stroke-width="1.2" stroke-opacity="0.55" fill="none"/>` + rect(x, y, w, 2.6, p.floor);
}

/** The break a drawing uses where a stretch of plain wall is left out. */
function breakPart(x: number, y: number, w: number, p: RoomPaint, behind: string): string {
  const wave = (dy: number) => {
    let d = `M${n(x)} ${n(y + dy)}`;
    const steps = Math.max(2, Math.round(w / 120));
    const s = w / steps;
    for (let i = 0; i < steps; i++) d += `q${n(s / 4)} -9 ${n(s / 2)} 0t${n(s / 2)} 0`;
    return d;
  };
  return (
    `<path d="${wave(0)}" stroke="${behind}" stroke-width="9" fill="none"/>` +
    [-4.5, 4.5].map((dy) => `<path d="${wave(dy)}" stroke="${p.line}" stroke-width="1.4" fill="none"/>`).join('')
  );
}

/** The plates a cabinet hangs from, seen at both of its sides. */
function mountParts(x: number, y: number, w: number, h: number, p: RoomPaint): string {
  return [y + Math.min(26, h * 0.14), y + h - Math.min(26, h * 0.14) - 30].flatMap((by) =>
    [x - 10, x + w - 2].map(
      (bx) =>
        rect(bx, by, 12, 30, p.metal, ` rx="2.5" stroke="${p.line}" stroke-width="1"`) +
        `<circle cx="${n(bx < x ? bx + 4.5 : bx + 7.5)}" cy="${n(by + 8)}" r="1.9" fill="${p.line}"/>` +
        `<circle cx="${n(bx < x ? bx + 4.5 : bx + 7.5)}" cy="${n(by + 22)}" r="1.9" fill="${p.line}"/>`,
    ),
  ).join('');
}

/**
 * Everything behind the cabinets. `span` as in `rowLayout`; `background` is what shows
 * through a break in the wall.
 */
export function roomParts(layout: RowLayout, paint: RoomPaint, background: string, span: RackSpan = frontOnly): string {
  const { placements, zones, height, cut } = layout;
  const out: string[] = [];
  const hung = placements.filter((c) => isOnWall(c.rack));
  // Two walls that would touch are one.
  const walls: { x: number; w: number; top: number }[] = zones.map((z) => ({ x: z.x, w: z.w, top: -AREA_TOP }));
  if (zones.length === 0) {
    for (const c of hung) {
      const x = c.offsetX - WALL_MARGIN;
      const end = c.offsetX + span(c.rack, c.size.width) + WALL_MARGIN;
      const last = walls[walls.length - 1];
      if (last && x <= last.x + last.w) {
        last.w = end - last.x;
        last.top = Math.min(last.top, c.y - WALL_MARGIN);
      } else walls.push({ x, w: end - x, top: c.y - WALL_MARGIN });
    }
  }
  for (const w of walls) {
    out.push(rect(w.x, w.top, w.w, height - w.top, paint.wall, zones.length ? ` rx="10"` : ` rx="4"`));
    // Square at the floor, where a wall ends.
    out.push(rect(w.x, height - 12, w.w, 12, paint.wall));
    out.push(rect(w.x, height - 9, w.w, 1.2, paint.line));
  }
  if (zones.length > 0) for (const z of zones) out.push(floorPart(z.x, height, z.w, paint));
  else if (placements.length > 0) out.push(floorPart(-WALL_MARGIN, height, layout.width + WALL_MARGIN * 2, paint));
  if (cut) for (const w of walls) if (zones.length === 0 || hung.length > 0) out.push(breakPart(w.x, height - 74, w.w, paint, background));
  // A vertical bracket is its own mounting: see bracketArt.ts.
  for (const c of hung.filter((h) => !isBracket(h.rack))) out.push(mountParts(c.offsetX, c.y, span(c.rack, c.size.width), c.size.height, paint));
  return out.join('');
}

/** A line through these points, its corners rounded. */
function rounded(points: readonly CablePoint[], radius = 9): string {
  let d = `M ${n(points[0]!.x)} ${n(points[0]!.y)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b, c] = [points[i - 1]!, points[i]!, points[i + 1]!];
    const [la, lc] = [Math.hypot(a.x - b.x, a.y - b.y), Math.hypot(c.x - b.x, c.y - b.y)];
    const r = Math.min(radius, la / 2, lc / 2);
    if (r < 0.5) {
      d += ` L ${n(b.x)} ${n(b.y)}`;
      continue;
    }
    const to = (q: CablePoint, l: number) => `${n(b.x + ((q.x - b.x) * r) / l)} ${n(b.y + ((q.y - b.y) * r) / l)}`;
    d += ` L ${to(a, la)} Q ${n(b.x)} ${n(b.y)} ${to(c, lc)}`;
  }
  const end = points[points.length - 1]!;
  return `${d} L ${n(end.x)} ${n(end.y)}`;
}

export type ExitSide = 'left' | 'right';

/**
 * A cable that leaves for another area: along the seam under its unit, up beside the cabinet
 * and out of the room at tray height. What lies between the rooms is not drawn: nobody has
 * told NexMap which way it goes.
 */
export function exitPath(port: CablePoint, cabinet: Pick<RackPlacement, 'offsetX' | 'size'>, side: ExitSide, wallX: number, lane: number): string {
  const k = lane % 5;
  const out = side === 'left' ? -1 : 1;
  const beside = side === 'left' ? cabinet.offsetX - 5 - k * 3 : cabinet.offsetX + cabinet.size.width + 5 + k * 3;
  const tray = TRAY_Y - k * 5;
  return rounded([port, { x: port.x, y: port.y + 13 }, { x: beside, y: port.y + 13 }, { x: beside, y: tray }, { x: wallX + out * 10, y: tray }]);
}

/** The same from a rack drawn on its own: past its side, with an arrow. */
export function pastSide(port: CablePoint, cabinet: Pick<RackPlacement, 'offsetX' | 'size'>): string {
  const x = cabinet.offsetX + cabinet.size.width + 24;
  const y = port.y + 13;
  return `${rounded([port, { x: port.x, y }, { x, y }])} m -8 -6 l 8 6 l -8 6`;
}

/** Where a cable goes through to the other side of the rack: the channel beside the gear. */
export function throughAt(port: CablePoint, cabinet: Pick<RackPlacement, 'offsetX' | 'size'>): CablePoint {
  return { x: cabinet.offsetX + cabinet.size.width - 11, y: port.y + 14 };
}

/** From a port to the ring where the cable goes through the rack, for a run between front and back. */
export function throughPath(port: CablePoint, cabinet: Pick<RackPlacement, 'offsetX' | 'size'>): string {
  const to = throughAt(port, cabinet);
  return rounded([port, { x: port.x, y: to.y }, { x: to.x - 6, y: to.y }]);
}

/** The ring it goes through. */
export const throughRing = (at: CablePoint, color: string): string =>
  `<circle data-through="1" cx="${at.x.toFixed(1)}" cy="${at.y.toFixed(1)}" r="6" fill="#0b0f14" stroke="#f8fafc" stroke-width="3.6"/><circle cx="${at.x.toFixed(1)}" cy="${at.y.toFixed(1)}" r="6" fill="none" stroke="${color}" stroke-width="2.2"/>`;

/** The sleeve in the wall that the cables of one side go through. */
export function sleevePart(side: ExitSide, wallX: number, paint: RoomPaint): string {
  return rect(wallX - 5, TRAY_Y - 27, 10, 36, paint.metal, ` rx="4" stroke="${paint.line}" stroke-width="1.2" data-sleeve="${side}"`);
}
