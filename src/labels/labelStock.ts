/**
 * The label stock you can print on: real sheet geometry in millimetres, tape widths, and a
 * sheet you measure yourself. Pure.
 */

export interface SheetStock {
  kind: 'sheet';
  id: string;
  name: string;
  /** Label size and how many a sheet holds. */
  note: string;
  page: 'A4' | 'Letter';
  cols: number;
  rows: number;
  labelW: number;
  labelH: number;
  /** Page edge to the first label. */
  left: number;
  top: number;
  /** Label edge to the next label's same edge. */
  pitchX: number;
  pitchY: number;
}
export interface TapeStock {
  kind: 'tape';
  id: string;
  name: string;
  /** Tape width: the label's height. */
  width: number;
  /** Strip along each edge that tape printers can't reach. */
  edge: number;
}
export type LabelStock = SheetStock | TapeStock;

export const PAGE_MM = { A4: { w: 210, h: 297 }, Letter: { w: 215.9, h: 279.4 } } as const;

const IN = 25.4;
const sheet = (
  id: string, name: string, page: SheetStock['page'], cols: number, rows: number,
  labelW: number, labelH: number, left: number, top: number, pitchX: number, pitchY: number, note: string,
): SheetStock => ({ kind: 'sheet', id, name, note, page, cols, rows, labelW, labelH, left, top, pitchX, pitchY });

/** Page layouts as printed on the makers' own templates. */
export const SHEETS: readonly SheetStock[] = [
  sheet('L7651', 'Avery L7651', 'A4', 5, 13, 38.1, 21.2, 4.75, 10.7, 40.6, 21.2, '38.1 × 21.2 mm, 65 a sheet'),
  sheet('L7160', 'Avery L7160', 'A4', 3, 7, 63.5, 38.1, 7.21, 15.15, 66.04, 38.1, '63.5 × 38.1 mm, 21 a sheet'),
  sheet('L7159', 'Avery L7159', 'A4', 3, 8, 63.5, 33.9, 7.21, 12.9, 66.04, 33.9, '63.5 × 33.9 mm, 24 a sheet'),
  sheet('L4731', 'Avery L4731', 'A4', 7, 27, 25.4, 10, 8.6, 13.5, 27.9, 10, '25.4 × 10 mm, 189 a sheet'),
  sheet('5160', 'Avery 5160', 'Letter', 3, 10, 2.625 * IN, IN, 0.1875 * IN, 0.5 * IN, 2.75 * IN, IN, '2⅝ × 1 in, 30 a sheet'),
  sheet('5163', 'Avery 5163', 'Letter', 2, 5, 4 * IN, 2 * IN, 0.15625 * IN, 0.5 * IN, 4.1875 * IN, 2 * IN, '4 × 2 in, 10 a sheet'),
  sheet('5167', 'Avery 5167', 'Letter', 4, 20, 1.75 * IN, 0.5 * IN, 0.3 * IN, 0.5 * IN, 2.05 * IN, 0.5 * IN, '1¾ × ½ in, 80 a sheet'),
];

export const TAPES: readonly TapeStock[] = [
  { kind: 'tape', id: 'tape9', name: '9 mm tape', width: 9, edge: 1 },
  { kind: 'tape', id: 'tape12', name: '12 mm tape', width: 12, edge: 1 },
  { kind: 'tape', id: 'tape18', name: '18 mm tape', width: 18, edge: 1.2 },
  { kind: 'tape', id: 'tape24', name: '24 mm tape', width: 24, edge: 3 },
];

/** A sheet the user measured. Gaps rather than pitches: that is what a ruler shows. */
export interface CustomSheet {
  page: SheetStock['page'];
  cols: number;
  rows: number;
  labelW: number;
  labelH: number;
  left: number;
  top: number;
  gapX: number;
  gapY: number;
}
export const DEFAULT_CUSTOM: CustomSheet = {
  page: 'A4', cols: 3, rows: 8, labelW: 64, labelH: 34, left: 7, top: 12.5, gapX: 2, gapY: 0,
};

export const clampNum = (v: unknown, lo: number, hi: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

/** Any input as a usable sheet: every number finite and in range. */
export function safeCustom(raw: unknown): CustomSheet {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof CustomSheet, unknown>>;
  const d = DEFAULT_CUSTOM;
  return {
    page: r.page === 'Letter' ? 'Letter' : 'A4',
    cols: Math.round(clampNum(r.cols, 1, 20, d.cols)),
    rows: Math.round(clampNum(r.rows, 1, 60, d.rows)),
    labelW: clampNum(r.labelW, 8, 210, d.labelW),
    labelH: clampNum(r.labelH, 5, 290, d.labelH),
    left: clampNum(r.left, 0, 100, d.left),
    top: clampNum(r.top, 0, 100, d.top),
    gapX: clampNum(r.gapX, 0, 50, d.gapX),
    gapY: clampNum(r.gapY, 0, 50, d.gapY),
  };
}

export function customStock(c: CustomSheet): SheetStock {
  return sheet('custom', 'My sheet', c.page, c.cols, c.rows, c.labelW, c.labelH, c.left, c.top, c.labelW + c.gapX, c.labelH + c.gapY, '');
}

/** Why a sheet's labels can't be where it says, or null when they fit the page. */
export function sheetProblem(s: SheetStock): string | null {
  const page = PAGE_MM[s.page];
  const right = s.left + (s.cols - 1) * s.pitchX + s.labelW;
  const bottom = s.top + (s.rows - 1) * s.pitchY + s.labelH;
  const over = (v: number) => `${(Math.ceil(v * 10) / 10).toFixed(1)} mm`;
  if (right > page.w + 0.05) return `These labels run ${over(right - page.w)} past the right edge of the page.`;
  if (bottom > page.h + 0.05) return `These labels run ${over(bottom - page.h)} past the bottom of the page.`;
  return null;
}
