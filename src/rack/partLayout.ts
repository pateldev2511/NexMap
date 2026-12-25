/**
 * Where the parts of a device and their ports are, on its front and its back. Pure geometry,
 * used by the art, the hit targets, the port editor and 3D alike, so that they can't disagree.
 *
 * A part with a place of its own (`x`, `y` in millimetres) stands there. The others are packed:
 * what is small on the left, supplies and fans on the right, the rest in between, on as many
 * shelves as the height allows. When it is too much for the face, everything shrinks alike.
 */
import { bareConnector } from '@/model/portFit';
import { hasParts, isSupplyBay, portsOf } from '@/model/parts';
import type { Device, DevicePart, Interface } from '@/model/types';
import type { PortRect, Rect } from './rackLayout';

/** A full-width face in millimetres: the drawing is wider than life, so x and y have their own scale. */
export const FACE_MM = 450;
export const U_MM = 44.45;

/** Size of a socket, in the pixels of a full-width face with 30 px a U. */
export function socketSize(d: Pick<Device, 'type'>, i: Interface): { w: number; h: number } {
  const c = bareConnector({ device: d, iface: i });
  switch (c.is) {
    case 'cage': return { w: 15, h: 10.4 };
    case 'wide-cage': return { w: 20, h: 10.4 };
    case 'fibre': return { w: 11, h: 8.4 };
    case 'coax': case 'phone': return { w: 9.5, h: 9.5 };
    case 'usb': return { w: 9.6, h: 5.4 };
    case 'stack': return { w: 24, h: 9.4 };
    case 'console': return c.shape === 'DB9' ? { w: 20, h: 9 } : c.shape === 'USB' ? { w: 9.6, h: 5.4 } : { w: 11, h: 10 };
    case 'power': return c.size === 'C19' ? { w: 16, h: 13 } : { w: 13, h: 12 };
    default: return { w: 11.4, h: 10 };
  }
}

const GAP = 2;
const BANK = 5;
const PAD = 3;
/** Height of the line with the part's name. */
const HEAD = 6.6;
const framed = (p: DevicePart) => !['ports', 'management', 'console', 'usb'].includes(p.kind);

interface Block {
  part: DevicePart;
  ports: { iface: Interface; x: number; y: number; w: number; h: number }[];
  w: number;
  h: number;
}

/** One part at its natural size, with its ports in it. `room` is the height there is. */
function blockOf(d: Device, part: DevicePart, room: number): Block {
  const own = portsOf(d, part.id);
  const frame = framed(part);
  const named = !!part.name?.trim();
  if (part.kind === 'supply') {
    const socket = own.map((i) => ({ i, s: socketSize(d, i) }));
    const h = Math.min(room, 26);
    let x = PAD;
    const ports = socket.map(({ i, s }) => {
      const at = { iface: i, x, y: h - PAD - s.h, w: s.w, h: s.h };
      x += s.w + GAP;
      return at;
    });
    return { part, ports, w: Math.max(own.length ? 54 : 48, x + 36), h };
  }
  if (part.kind === 'fans') return { part, ports: [], w: 28, h: Math.min(room, 28) };
  if (part.kind === 'bay') return { part, ports: [], w: isSupplyBay(part) ? 54 : 58, h: isSupplyBay(part) ? Math.min(room, 26) : Math.min(room, 21) };

  const sizes = own.map((i) => socketSize(d, i));
  const [cw, ch] = [Math.max(0, ...sizes.map((s) => s.w)), Math.max(0, ...sizes.map((s) => s.h))];
  // One height for the whole part, so the rows stay rows.
  const head = named && (frame || (part.rows ?? (own.length > 8 ? 2 : 1)) * (ch + GAP) + HEAD <= room) ? HEAD : 0;
  const pad = frame ? PAD : 0;
  const most = Math.max(1, Math.floor((room - head - pad + GAP) / (ch + GAP)));
  const rows = Math.max(1, Math.min(part.rows ?? (own.length > 8 ? 2 : 1), Math.max(most, 2), Math.max(1, own.length)));
  const cols = Math.ceil(own.length / rows);
  const banks = cols > 8 ? 6 : 0;
  // Column by column, so that two rows read odd on top and even below.
  const ports = own.map((iface, n) => {
    const col = Math.floor(n / rows);
    const row = n % rows;
    const s = sizes[n]!;
    return { iface, x: pad + col * (cw + GAP) + (banks ? Math.floor(col / banks) * BANK : 0) + (cw - s.w) / 2, y: head + row * (ch + GAP) + (ch - s.h) / 2, w: s.w, h: s.h };
  });
  const width = cols * (cw + GAP) - GAP + (banks ? Math.floor((cols - 1) / banks) * BANK : 0) + pad * 2;
  const label = named ? part.name!.trim().length * 3.3 + (frame ? 6 : 0) : 0;
  return { part, ports, w: Math.max(frame ? 34 : 6, width, label), h: head + rows * (ch + GAP) - GAP + (frame ? PAD : 0) };
}

export interface PartRect {
  part: DevicePart;
  rect: Rect;
  ports: PortRect[];
}

export interface FaceArea {
  /** Left of the first part: the printed name. */
  left: number;
  right: number;
}

const sideOf = (p: DevicePart) => (p.side === 'rear' ? 'rear' : 'front');

/** Room for the name of the device and, on the front of a server, its drives. */
export function faceArea(d: Device, p: Rect, face: 'front' | 'rear'): FaceArea {
  const drives = face === 'front' && ['server', 'storage', 'nas'].includes(d.type);
  return { left: p.w * (face === 'rear' ? 0.13 : drives ? 0.2 : 0.16), right: drives ? p.w * 0.46 : 7 };
}

/** The parts of one face, in the order they are kept. Empty for a device without parts. */
export function partRects(d: Device, p: Rect, face: 'front' | 'rear'): PartRect[] {
  if (!hasParts(d)) return [];
  const loose = portsOf(d, null).filter((i) => (i.side === 'rear') === (face === 'rear'));
  const parts = d.parts!.filter((x) => sideOf(x) === face);
  // Ports that belong to no part are still there: they get a block at the end.
  const all: DevicePart[] = loose.length ? [...parts, { id: '', kind: 'ports', name: '', side: face }] : parts;
  if (all.length === 0) return [];
  const span = Math.max(1, d.ruSpan ?? 1);
  const half = p.w < p.h * 16 / span; // a half-width bay
  const wide = half ? 290 : 580;
  const unit = Math.min(p.w / wide, p.h / (span * 30));
  const area = faceArea(d, { x: 0, y: 0, w: p.w, h: p.h }, face);
  const view = { ...d, interfaces: loose.length ? (d.interfaces ?? []).map((i) => (loose.includes(i) ? { ...i, partId: '' } : i)) : d.interfaces, parts: all };
  const room = p.h / unit - 4;
  const shelfRoom = span > 1 ? Math.min(room, 30) : room;
  const blocks = all.map((part) => blockOf(view, part, Math.min(shelfRoom, part.kind === 'supply' || part.kind === 'fans' ? 30 : room)));

  const place = new Map<Block, { x: number; y: number }>();
  const auto = blocks.filter((b) => b.part.x === undefined);
  const isRight = (b: Block) => b.part.kind === 'supply' || b.part.kind === 'fans' || isSupplyBay(b.part);
  const first = (b: Block) => (['management', 'console', 'usb'].includes(b.part.kind) ? 0 : 1);

  /** Pack at one scale; false when it doesn't fit. */
  const pack = (s: number): boolean => {
    place.clear();
    const [x0, x1, y0, y1] = [area.left, p.w - area.right, 2 * unit, p.h - 2 * unit];
    const right = auto.filter(isRight);
    const left = face === 'rear' ? auto.filter((b) => !isRight(b)).sort((a, b) => first(a) - first(b)) : auto.filter((b) => !isRight(b)).sort((a, b) => first(b) - first(a));
    // Supplies stack on the right of a tall unit, as they do in life, and stand side by side in a flat one.
    const columns: { blocks: Block[]; w: number; h: number }[] = [];
    for (const b of right) {
      const last = columns[columns.length - 1];
      if (last && last.h + b.h * s <= y1 - y0 + 0.5) {
        last.blocks.push(b);
        last.h += b.h * s + 3 * s;
        last.w = Math.max(last.w, b.w * s);
      } else columns.push({ blocks: [b], w: b.w * s, h: b.h * s + 3 * s });
    }
    let edge = x1;
    for (const c of [...columns].reverse()) {
      let y = c.blocks.length === 1 && c.h * 2 > y1 - y0 ? (p.h - c.h + 3 * s) / 2 : y0;
      for (const b of c.blocks) {
        place.set(b, { x: edge - b.w * s, y });
        y += b.h * s + 3 * s;
      }
      edge -= c.w + 4 * s;
    }
    if (columns.length) edge += 4 * s;
    if (right.length && edge < x0) return false;
    let x = x0;
    let shelf: Block[] = [];
    let shelfH = 0;
    const shelves: { blocks: Block[]; h: number }[] = [];
    const end = edge - (right.length ? 7 * s : 0);
    for (const b of left) {
      const w = b.w * s;
      if (x + w > end + 0.5 && shelf.length) {
        shelves.push({ blocks: shelf, h: shelfH });
        [shelf, shelfH, x] = [[], 0, x0];
      }
      if (x + w > end + 0.5) return false;
      place.set(b, { x, y: 0 });
      x += w + 7 * s;
      shelfH = Math.max(shelfH, b.h * s);
      shelf.push(b);
    }
    if (shelf.length) shelves.push({ blocks: shelf, h: shelfH });
    const total = shelves.reduce((sum, r) => sum + r.h, 0) + (shelves.length - 1) * 3 * s;
    if (total > y1 - y0 + 0.5) return false;
    let y = (p.h - total) / 2;
    for (const r of shelves) {
      for (const b of r.blocks) place.set(b, { x: place.get(b)!.x, y: y + (r.h - b.h * s) });
      y += r.h + 3 * s;
    }
    return true;
  };
  let scale = unit;
  while (!pack(scale) && scale > unit * 0.3) scale *= 0.94;

  return blocks.map((b): PartRect => {
    const [w, h] = [Math.min(p.w, b.w * scale), Math.min(p.h, b.h * scale)];
    const at = b.part.x === undefined ? place.get(b) ?? { x: area.left, y: 2 } : { x: (b.part.x / (half ? FACE_MM / 2 : FACE_MM)) * p.w, y: ((b.part.y ?? 0) / (span * U_MM)) * p.h };
    // A place from a larger device, or a slip in the file, still lands on the face.
    const x = Math.max(0, Math.min(p.w - w, at.x));
    const y = Math.max(0, Math.min(p.h - h, at.y));
    return {
      part: b.part,
      rect: { x: p.x + x, y: p.y + y, w, h },
      ports: b.ports.map((q) => ({ ifaceId: q.iface.id, name: q.iface.name, x: p.x + x + q.x * scale, y: p.y + y + q.y * scale, w: q.w * scale, h: q.h * scale })),
    };
  });
}

/** A place on the face in the millimetres that are kept, from the drawing's own. */
export function toMm(d: Device, p: Rect, at: { x: number; y: number }): { x: number; y: number } {
  const span = Math.max(1, d.ruSpan ?? 1);
  const wide = p.w < p.h * 16 / span ? FACE_MM / 2 : FACE_MM;
  const round = (v: number) => Math.round(v * 10) / 10;
  return { x: round(Math.max(0, ((at.x - p.x) / p.w) * wide)), y: round(Math.max(0, ((at.y - p.y) / p.h) * span * U_MM)) };
}
