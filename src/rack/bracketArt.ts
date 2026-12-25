/**
 * A vertical wall bracket, drawn the way a drawing shows something whose faces point up: two
 * views, one over the other, folded along the front edge.
 *
 *     ═════ wall ═════      the faces from above: U1 at the wall, the units counting outwards.
 *     U1 [ ports ... ]      Gear is placed, moved and cabled here, as in any rack.
 *     U2 [ ports ... ]
 *     ─ ─ ─ ─ ─ ─ ─ ─ ─     the fold
 *       │          │        the same gear from the front, hanging down the wall as far as it is
 *       │__________│        deep, to scale
 *
 * With the ports down, left or right the upper view is seen from there, and the lower one shows
 * the gear as it hangs then, with an arrow for the way the ports point.
 *
 * SVG strings in literal colours, shared by the editor, the row and every export.
 */
import type { Device, Rack } from '@/model/types';
import { escapeXml } from '@/io/export/escape';
import { BAY_W, bracketReach, bracketTall, bayOrigin, cabinetSize, deviceRect, frameHeight, PX_PER_MM, SIDE_PAD, U_PX, uLabelCenterY } from './rackLayout';
import { isFullDepth, slotOf } from './rackModel';
import { clampLabel } from './faceZones';
import { facing, isSideways, type Facing } from './wall';

const n = (v: number) => Number(v.toFixed(1));
const STEEL = { plate: '#5b6673', edge: '#2b333d', light: '#8b96a3', hole: '#0b0f14' } as const;
/** How deep a panel is drawn whose depth nobody has given (mm). */
const PANEL_MM = 100;
/** Between the fold and the top of what hangs from it. */
const FOLD = 5;

/** How far down a unit hangs: as deep as it is, or as the bracket is long when that isn't known. */
export function hangs(rack: Rack, d: Device): { px: number; known: boolean } {
  if (d.depthMm && d.depthMm > 0) return { px: d.depthMm * PX_PER_MM, known: true };
  return { px: isFullDepth(d.type) ? bracketReach(rack) : PANEL_MM * PX_PER_MM, known: false };
}

/** The gear that hangs in a bracket, nearest the wall first. */
const hanging = (rack: Rack, devices: readonly Device[]): Device[] =>
  devices
    .filter((d) => d.rackId === rack.id && d.ru != null && slotOf(d).mount !== 'rail')
    .sort((a, b) => slotOf(a).ru - slotOf(b).ru);

/** How much further down than the bracket its gear reaches (px). */
export const hangsBelow = (rack: Rack, devices: readonly Device[]): number =>
  facing(rack) !== 'up' ? 0 : Math.max(0, ...hanging(rack, devices).map((d) => hangs(rack, d).px - bracketReach(rack)));

export interface BracketOptions {
  rack: Rack;
  /** Everything in the project; the gear in this rack is picked out. */
  devices: readonly Device[];
  x: number;
  y: number;
  /** Wall under the bracket down to the floor: gear that is longer ends there with a break. */
  below: number;
  active?: boolean;
  /** Nothing small, when it is seen from far away. */
  plain?: boolean;
}

const VIEWS: Record<Facing, readonly [front: string, rear: string]> = {
  up: ['From above', 'From below'],
  down: ['From below', 'From above'],
  left: ['From the left', 'From the right'],
  right: ['From the right', 'From the left'],
};
/** Where somebody looks from to see this side of the gear. */
export const bracketView = (rack: Pick<Rack, 'portsFace'>, face: 'front' | 'rear'): string => VIEWS[facing(rack)][face === 'front' ? 0 : 1];

/** Everything of a bracket but the faces themselves, which are drawn over it like in any rack. */
export function bracketParts({ rack, devices, x, y, below, active = false, plain = false }: BracketOptions): string[] {
  const { width } = cabinetSize(rack);
  const frameH = frameHeight(rack);
  const bay = bayOrigin(x, y);
  const bayH = rack.ruHeight * U_PX;
  const reach = bracketReach(rack);
  const fold = y + frameH;
  const out: string[] = [];
  const rect = (rx: number, ry: number, w: number, h: number, fill: string, more = '') =>
    out.push(`<rect x="${n(rx)}" y="${n(ry)}" width="${n(w)}" height="${n(h)}" fill="${fill}"${more}/>`);
  const text = (tx: number, ty: number, size: number, fill: string, value: string, more = '') =>
    out.push(`<text x="${n(tx)}" y="${n(ty)}" font-family="ui-sans-serif,system-ui,sans-serif" font-size="${size}" fill="${fill}"${more}>${escapeXml(value)}</text>`);

  // From the room: the arms on the wall, then each unit, the one nearest the wall first. Worked out
  // along the gear (`a`, from its ports) and across it (`c`, from its left end), then turned.
  const way = facing(rack);
  const side = isSideways(rack);
  const tall = bracketTall(rack);
  const middle = bay.x + BAY_W / 2;
  // On its side a long bracket is cut where the drawing ends.
  const long = side ? Math.min(reach, width - 24) : reach;
  const edge = side ? middle + (way === 'left' ? -long : long) / 2 : way === 'down' ? fold + reach : fold;
  const place = (a: number, c: number, len: number, wide: number): { x: number; y: number; w: number; h: number } => {
    if (way === 'up') return { x: bay.x + c, y: edge + a, w: wide, h: len };
    if (way === 'down') return { x: bay.x + BAY_W - c - wide, y: edge - a - len, w: wide, h: len };
    const top = way === 'left' ? fold + SIDE_PAD + BAY_W - c - wide : fold + SIDE_PAD + c;
    return { x: way === 'left' ? edge + a : edge - a - len, y: top, w: len, h: wide };
  };
  const put = (r: { x: number; y: number; w: number; h: number }, fill: string, more = '') => rect(r.x, r.y, r.w, r.h, fill, more);
  for (const c of [-13, BAY_W - 1]) {
    put(place(0, c, long, 14), STEEL.plate, ` rx="3" stroke="${STEEL.edge}" stroke-width="1"`);
    if (!plain) for (const f of [0.18, 0.5, 0.82]) put(place(long * f - 7, c + 5, 14, 4), STEEL.hole, ' rx="2" fill-opacity="0.75"');
  }
  put(place(long - 9, -13, 9, BAY_W + 26), STEEL.plate, ` rx="3" stroke="${STEEL.edge}" stroke-width="1"`);
  const gear = hanging(rack, devices);
  // Up to the floor below it, the upper view over it, or the end of the drawing beside it.
  const most = way === 'up' ? reach + Math.max(0, below - 24) : side ? long + (width - long) / 2 - 6 : reach;
  const box = gear.map((d) => {
    const r = deviceRect(rack, d);
    const { px, known } = hangs(rack, d);
    return { d, c: r.x, wide: r.w, len: Math.min(px, most), cut: px > most + 0.5, long: px > reach + 1, known };
  });
  box.forEach((b, i) => {
    const h = Math.max(6, b.len - FOLD);
    const at = place(FOLD, b.c, h, b.wide);
    // Further from the wall is nearer to whoever looks, and a little lighter.
    const shade = 34 + Math.round((22 * i) / Math.max(1, box.length - 1 || 1));
    const fill = `rgb(${shade},${shade + 7},${shade + 16})`;
    rect(at.x + 2.5, at.y + 3, at.w, at.h, '#020617', ' rx="4" fill-opacity="0.22"');
    out.push(
      `<rect data-hangs="${escapeXml(b.d.id)}" x="${n(at.x)}" y="${n(at.y)}" width="${n(at.w)}" height="${n(at.h)}" rx="3" fill="${fill}" stroke="${b.long ? '#d97706' : '#10151b'}" stroke-width="${b.long ? 2 : 1.2}"${b.known ? '' : ' stroke-dasharray="7 5"'}/>`,
    );
    if (plain) return;
    put(place(FOLD + 6, b.c + 10, 1, b.wide - 20), '#ffffff', ' fill-opacity="0.12"');
    if (b.cut) {
      const e = place(b.len - 10, b.c, 0, b.wide);
      const q = n(b.wide / 4);
      const wave = side ? `M${n(e.x)} ${n(e.y)}q-9 ${n(b.wide / 8)} 0 ${q}t0 ${q}t0 ${q}t0 ${q}` : `M${n(e.x)} ${n(e.y)}q${n(b.wide / 8)} -9 ${q} 0t${q} 0t${q} 0t${q} 0`;
      out.push(`<path d="${wave}" fill="none" stroke="#cbd5e1" stroke-width="1.6"/>`);
    }
    // Its name goes where it isn't covered by what hangs in front of it.
    const hidden = Math.max(FOLD, ...box.slice(i + 1).filter((o) => o.c < b.c + b.wide && b.c < o.c + o.wide).map((o) => o.len));
    if (b.len - hidden < 17 || rack.hideFaceplateText) return;
    const size = b.d.depthMm ? ` · ${b.d.depthMm} mm` : '';
    const name = clampLabel(b.d.name, Math.max(4, Math.floor(b.wide / 7) - size.length));
    const line = place(Math.min(hidden + (b.len - hidden) / 2, hidden + 36), b.c, 0, b.wide);
    const [tx, ty] = side ? [line.x, line.y + line.h / 2] : [line.x + line.w / 2, line.y + 4];
    text(tx, ty, 12, '#dbe3ec', name + size, ` text-anchor="middle" font-weight="600"${side ? ` dominant-baseline="middle" transform="rotate(-90 ${n(tx)} ${n(ty)})"` : ''}`);
  });
  if (way !== 'up' && !plain) {
    // The way the ports point, where no gear is in its way: beside them, or under them.
    const [px, py] = side ? [edge + (way === 'left' ? -14 : 14), fold + tall / 2] : [middle, edge + 13];
    const turn = { down: 0, left: 90, right: -90, up: 180 }[way];
    out.push(`<path data-ports-face="${way}" d="M-9 -5h18l-9 11z" transform="translate(${n(px)} ${n(py)}) rotate(${turn})" fill="#2563eb"/>`);
    if (!side) text(px + 16, py + 4, 10, '#2563eb', 'Ports', ' font-weight="700"');
  }

  // From above: the wall, the frame on it, and the bay the faces are in.
  rect(x + 3, y + 8, width - 6, frameH - 8, active ? '#2563eb' : STEEL.edge, ' rx="5"');
  rect(x + 5, y + 10, width - 10, frameH - 12, STEEL.plate, ' rx="4"');
  rect(bay.x - 1, bay.y, BAY_W + 2, bayH, '#0b1016');
  for (const rx of [bay.x - 14, bay.x + BAY_W - 2]) {
    rect(rx, bay.y - 3, 16, bayH + 6, STEEL.light, ` rx="2" stroke="${STEEL.edge}" stroke-width="0.9"`);
    if (plain) continue;
    let holes = '';
    for (let u = 0; u < rack.ruHeight; u++) for (const f of [0.18, 0.5, 0.82]) holes += `M${n(rx + 6.3)} ${n(bay.y + U_PX * (u + f) - 1.7)}h3.4v3.4h-3.4z`;
    out.push(`<path d="${holes}" fill="${STEEL.hole}"/>`);
  }
  // The wall, cut through and hatched as in any building drawing.
  rect(x - 6, y - 4, width + 12, 13, '#d8dadd', ' stroke="#59636f" stroke-width="1.2"');
  let ticks = '';
  for (let at = x - 2; at < x + width - 4; at += 13) ticks += `M${n(at)} ${n(y + 9)}l10 -13`;
  out.push(`<path data-bracket-wall="1" d="${ticks}" stroke="#59636f" stroke-width="1" fill="none"/>`);
  if (!plain) {
    // Units count outwards from the wall.
    for (let u = 1; u <= rack.ruHeight; u++)
      out.push(`<text x="${n(bay.x - 18)}" y="${n(bay.y + uLabelCenterY(rack, u) + 3.4)}" text-anchor="end" font-family="ui-monospace,Menlo,monospace" font-size="10" fill="#f1f5f9">${u}</text>`);
    rect(x + width / 2 - 23, y - 4, 46, 13, '#d8dadd', ' stroke="#59636f" stroke-width="1.2"');
    text(x + width / 2, y + 5.6, 9, '#2b333d', 'WALL', ' text-anchor="middle" font-weight="700" letter-spacing="1.5"');
    const free = Math.max(0, ...box.map((b) => b.len));
    if (way === 'up' && reach - free > 26) text(bay.x + BAY_W / 2, fold + reach - 15, 10, '#6f7e93', `From the front · bracket ${Math.round(reach / PX_PER_MM)} mm long`, ' text-anchor="middle"');
  }
  // The fold between the two views.
  out.push(`<path d="M${n(x - 6)} ${n(fold + 1)}h${n(width + 12)}" stroke="${active ? '#2563eb' : '#8b96a3'}" stroke-width="1.6" stroke-dasharray="14 4 3 4" fill="none"/>`);
  return out;
}
