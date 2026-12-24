/**
 * Geometry for "Colour by" plates, labels and link stripes. Pure, and shared by the canvas
 * and the SVG export so both draw the same thing.
 */
import type { GroupMark, GroupTag } from '@/model/colourBy';

/** How far a plate reaches past the artwork: outside the selection halo, which stays visible. */
export const PLATE_PAD = 10;
export const PLATE_RADIUS = 16;
/** More stripes than this can't be told apart; the labels say how many there are. */
const MAX_STRIPES = 4;

export interface Stripe {
  hue: number;
  dash?: string;
  offset?: number;
}

/**
 * One line drawn as its groups' colours in turn. A single group is one line in its own
 * style; several alternate, laid over each other with offset gaps. `length` is for a closed
 * outline: whole repeats fit around it, so it has no seam.
 */
export function stripes(marks: readonly GroupMark[], length?: number, unit = 14): Stripe[] {
  if (marks.length === 0) return [];
  if (marks.length === 1) {
    const { hue, line } = marks[0]!;
    return [line === 0 ? { hue } : { hue, dash: line === 1 ? '9 5' : '3 4' }];
  }
  const shown = marks.slice(0, MAX_STRIPES);
  const n = shown.length;
  const seg = length === undefined ? unit : length / (Math.max(1, Math.round(length / (n * unit))) * n);
  const f = (v: number) => Number(v.toFixed(2));
  return shown.map((m, i) => ({ hue: m.hue, dash: `${f(seg)} ${f(seg * (n - 1))}`, offset: f(-i * seg) }));
}

export const rectOutline = (w: number, h: number, r: number) => 2 * (w + h) - 8 * r + 2 * Math.PI * r;

/** Ramanujan's approximation; plenty for spacing dashes. */
export function ellipseOutline(a: number, b: number): number {
  return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
}

export interface Chip {
  x: number;
  y: number;
  w: number;
  text: string;
  /** Absent on the "+3" chip. */
  hue?: number;
}

export const CHIP_H = 15;
const CHIP_GAP = 2;
const CHIP_CHAR = 5.7;
const CHIP_ROW = 104;
const MAX_CHIPS = 3;

/** Labels for a tag, in rows centred on (cx, top). */
export function chips(tag: GroupTag, cx: number, top: number): Chip[] {
  const { marks } = tag;
  const over = marks.length > MAX_CHIPS;
  const items: { text: string; hue?: number }[] = marks.slice(0, over ? MAX_CHIPS - 1 : MAX_CHIPS);
  if (over) items.push({ text: `+${marks.length - items.length}` });
  const rows: { text: string; hue?: number; w: number }[][] = [];
  let width = Infinity;
  for (const it of items) {
    const w = it.text.length * CHIP_CHAR + (it.hue === undefined ? 10 : 19);
    if (width + CHIP_GAP + w > CHIP_ROW) {
      rows.push([]);
      width = -CHIP_GAP;
    }
    rows[rows.length - 1]!.push({ text: it.text, hue: it.hue, w });
    width += CHIP_GAP + w;
  }
  const out: Chip[] = [];
  rows.forEach((row, r) => {
    let x = cx - (row.reduce((s, c) => s + c.w, 0) + CHIP_GAP * (row.length - 1)) / 2;
    for (const c of row) {
      out.push({ x, y: top + r * (CHIP_H + CHIP_GAP), w: c.w, text: c.text, hue: c.hue });
      x += c.w + CHIP_GAP;
    }
  });
  return out;
}
