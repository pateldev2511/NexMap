/**
 * Lays labels out in millimetres: what goes where on one label, and which label lands where
 * on which page. Pure, and the only layout there is: the preview, the printout and the PDF
 * all draw the shapes this returns.
 */
import type { LabelItem, LabelLine } from './labelContent';
import { PAGE_MM, type LabelStock } from './labelStock';
import { qrFit, QR_QUIET } from './qr';
import { textWidth } from './textMetrics';

export type Shape =
  /** `y` is the baseline and `w` the measured width, all in mm. */
  | { kind: 'text'; x: number; y: number; w: number; size: number; bold: boolean; text: string }
  | { kind: 'picture'; x: number; y: number; w: number; h: number; href: string }
  | { kind: 'swatch'; x: number; y: number; w: number; h: number; color: string }
  | { kind: 'qr'; x: number; y: number; size: number; text: string };

/** How a label goes on: flat, or folded round a cable into a flag with the text on both faces. */
export type LabelStyle = 'flat' | 'flag';

/** 5 pt, the smallest type that stays readable on a label. */
export const MIN_TEXT = 1.76;
const MAX_BODY = 3.9;
const HEAD_SCALE = 1.3;
const LINE = 1.2;
/** Cap height over font size, to centre a line optically. */
const CAP = 0.72;
/** Smallest QR module phones read reliably from a laser or 180 dpi tape print. */
export const MIN_MODULE = 0.25;
/** Module sizes to try, largest first: a code gives up size before the text gets cut short. */
const QR_STEPS = [0.5, 0.42, 0.35, 0.3] as const;
const SWATCH_W = 1.6;
/** Printers drift, so nothing is set right at the die-cut edge. */
const PAD = 1.6;

export interface FaceLayout {
  shapes: Shape[];
  /** Something was cut short or left off for lack of room. */
  cut: boolean;
  /** A QR code was asked for but would be too small to scan. */
  qrLeftOut: boolean;
}

const full = (l: LabelLine) => `${l.lead ?? ''}${l.text}${l.tail ?? ''}`;

/** `line` shortened to fit `width`: the middle part gives way, never the port behind it. */
export function fitLine(line: LabelLine, size: number, bold: boolean, width: number): { text: string; cut: boolean } {
  const whole = full(line);
  if (textWidth(whole, size, bold) <= width) return { text: whole, cut: false };
  const longest = (chars: string[], make: (s: string) => string): string | null => {
    let lo = 0;
    let hi = chars.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (textWidth(make(chars.slice(0, mid).join('').trimEnd()), size, bold) <= width) lo = mid;
      else hi = mid - 1;
    }
    return lo > 0 ? make(chars.slice(0, lo).join('').trimEnd()) : null;
  };
  const lead = line.lead ?? '';
  const tail = line.tail ?? '';
  const kept = line.text ? longest([...line.text], (t) => `${lead}${t}...${tail}`) : null;
  if (kept) return { text: kept, cut: true };
  // No room beside the tail: the tail alone still says which port.
  const t = tail.trim();
  if (t && textWidth(t, size, bold) <= width) return { text: t, cut: true };
  return { text: longest([...(t || whole)], (x) => `${x}...`) ?? '', cut: true };
}

/** QR module size for a face, or 0 when the text doesn't fit a code or the code would be too fine. */
function qrModule(text: string | undefined, w: number, h: number, edge: number, hasText: boolean, most: number = QR_STEPS[0]): { modules: number; module: number } {
  const fit = text ? qrFit(text) : null;
  if (!fit) return { modules: 0, module: 0 };
  // The blank margin a scanner needs may use the label's own edge.
  const across = Math.min(h, (w - edge) * (hasText ? 0.5 : 1));
  const module = Math.min(most, across / (fit.size + 2 * QR_QUIET), (h - 2 * edge) / fit.size);
  return { modules: fit.size, module: module < MIN_MODULE - 1e-9 ? 0 : module };
}

const LOGO_GAP = 1.4;
/** How large the logo is: modest, so the text it stands beside stays readable. Null when there is no room. */
function logoSize(item: LabelItem, height: number, width: number): { w: number; h: number } | null {
  if (!item.logo || !(item.logo.ratio > 0)) return null;
  const w = Math.min(item.logo.ratio * Math.min(height, 9), width * 0.28, 18);
  return w >= 2 && w / item.logo.ratio >= 1 ? { w, h: w / item.logo.ratio } : null;
}

/** Lay `item` out on a `w` x `h` mm face with its top-left corner at 0,0. */
export function layoutFace(item: LabelItem, w: number, h: number, edge = 0): FaceLayout {
  let out = layoutAt(item, w, h, edge, QR_STEPS[0]);
  if (item.qr && !out.qrLeftOut) {
    for (const most of QR_STEPS.slice(1)) {
      if (!out.cut) break;
      out = layoutAt(item, w, h, edge, most);
    }
  }
  return out;
}

function layoutAt(item: LabelItem, w: number, h: number, edge: number, mostModule: number): FaceLayout {
  const padY = Math.max(edge, Math.min(PAD, h * 0.1));
  const padX = Math.min(PAD, w * 0.08);
  const shapes: Shape[] = [];
  let left = padX;
  let right = w - padX;
  if (item.color) {
    shapes.push({ kind: 'swatch', x: left, y: padY, w: SWATCH_W, h: h - 2 * padY, color: item.color });
    left += SWATCH_W + 1.2;
  }
  const picture = logoSize(item, h - 2 * padY, right - left);
  if (picture) {
    shapes.push({ kind: 'picture', x: left, y: (h - picture.h) / 2, w: picture.w, h: picture.h, href: item.logo!.href });
    left += picture.w + LOGO_GAP;
  }
  const { modules, module } = qrModule(item.qr, w, h, edge, item.lines.length > 0, mostModule);
  if (module > 0) {
    const size = modules * module;
    const x = item.lines.length > 0 ? w - Math.max(padX, QR_QUIET * module) - size : (left + right - size) / 2;
    shapes.push({ kind: 'qr', x, y: (h - size) / 2, size, text: item.qr! });
    right = x - QR_QUIET * module;
  }
  const qrLeftOut = !!item.qr && module === 0;

  const width = right - left;
  const height = h - 2 * padY;
  const lines = [...item.lines];
  const scale = (l: LabelLine) => (l.head ? HEAD_SCALE : 1);
  const units = () => lines.reduce((sum, l) => sum + scale(l) * LINE, 0);
  let cut = false;
  while (lines.length > 1 && height / units() < MIN_TEXT) {
    lines.pop();
    cut = true;
  }
  if (lines.length === 0 || width < 2) return { shapes, cut: cut || lines.length > 0, qrLeftOut };

  // As large as the height allows, eased down (together, so sizes stay even) for long lines.
  const tall = Math.min(MAX_BODY, height / units());
  const wanted = (l: LabelLine) => width / Math.max(0.01, textWidth(full(l), 1, !!l.head));
  const bodies = lines.filter((l) => !l.head);
  const shared = Math.min(tall, Math.max(tall * 0.75, ...(bodies.length ? [Math.min(...bodies.map(wanted))] : [])));
  const set = lines.map((l) => {
    const ideal = l.head ? tall * HEAD_SCALE : shared;
    // A heading is cut short sooner than it is set smaller than the lines under it.
    const least = l.head && bodies.length ? Math.max(MIN_TEXT, Math.min(...bodies.map((b) => Math.min(shared, wanted(b))))) : MIN_TEXT;
    const size = Math.min(ideal, Math.max(least, wanted(l)));
    const fitted = fitLine(l, size, !!l.head, width);
    if (fitted.cut) cut = true;
    return { ...fitted, size, bold: !!l.head };
  });
  const block = set.reduce((sum, l) => sum + l.size * LINE, 0);
  let y = (h - block) / 2;
  for (const l of set) {
    if (l.text) {
      shapes.push({
        kind: 'text',
        x: left,
        y: y + (l.size * LINE + l.size * CAP) / 2,
        w: textWidth(l.text, l.size, l.bold),
        size: l.size,
        bold: l.bold,
        text: l.text,
      });
    }
    y += l.size * LINE;
  }
  return { shapes, cut, qrLeftOut };
}

/** The length of tape a label's text asks for at the size the tape's width allows. */
export function tapeFaceLength(item: LabelItem, h: number, edge: number): number {
  const padY = Math.max(edge, Math.min(PAD, h * 0.1));
  const lines = [...item.lines];
  const units = () => lines.reduce((sum, l) => sum + (l.head ? HEAD_SCALE : 1) * LINE, 0);
  while (lines.length > 1 && (h - 2 * padY) / units() < MIN_TEXT) lines.pop();
  const size = lines.length ? Math.min(MAX_BODY, (h - 2 * padY) / units()) : 0;
  const text = Math.max(0, ...lines.map((l) => textWidth(full(l), size * (l.head ? HEAD_SCALE : 1), !!l.head)));
  const swatch = item.color ? SWATCH_W + 1.2 : 0;
  // Nothing is held to a fraction of the width here, so ask as if the face were very long.
  const { modules, module } = qrModule(item.qr, 1000, h, edge, lines.length > 0);
  const qr = module > 0 ? modules * module + QR_QUIET * module + Math.max(PAD, QR_QUIET * module) - PAD : 0;
  const beside = logoSize(item, h - 2 * padY, 1000);
  const base = 2 * PAD + swatch + text + qr + 0.2;
  // On the label a logo takes 28 parts in a hundred at most.
  const need = beside ? Math.max(base + beside.w + LOGO_GAP, (beside.w / 0.28) + 2 * PAD + swatch) : base;
  // The layout gives a code at most half the face, so short text still needs room for it.
  return Math.ceil(Math.max(need, module > 0 && lines.length ? (modules + 2 * QR_QUIET) * module * 2 + edge : 0));
}

export const TAPE_MIN = 12;
export const TAPE_MAX = 120;

export interface JobOptions {
  stock: LabelStock;
  style: LabelStyle;
  /** Outside diameter of the cable a flag folds round, mm. */
  cableDia: number;
  /** Labels to print of each. */
  copies: number;
  /** First free label on a part-used sheet, from 1. */
  start: number;
  /** Tape: 'auto' cuts each label to its text; a number is a fixed length in mm. */
  tapeLength: 'auto' | number;
  /** Shift everything on a sheet, for a printer that feeds off-centre (mm). */
  nudgeX: number;
  nudgeY: number;
}

export interface PlacedLabel {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Place on the sheet, from 1. */
  slot: number;
  shapes: Shape[];
  /** The bare strip of a flag that goes round the cable, relative to the label. */
  wrap?: { x: number; w: number };
}
export interface LabelPage {
  w: number;
  h: number;
  labels: PlacedLabel[];
}
export interface LabelJob {
  /** Labels printed, copies included. */
  total: number;
  pages: number;
  perPage: number;
  /** Pages are laid out on demand: a big project runs to hundreds. */
  page: (index: number) => LabelPage;
  /** Sheets: the first label still free on the last sheet, or null when it is full. */
  nextFree: number | null;
  /** Different labels with something cut short or left off. */
  cut: number;
  qrLeftOut: number;
}

interface OneLabel {
  w: number;
  h: number;
  shapes: Shape[];
  wrap?: { x: number; w: number };
}

export function planJob(items: readonly LabelItem[], o: JobOptions): LabelJob {
  const { stock } = o;
  const copies = Math.max(1, Math.floor(o.copies));
  const flag = o.style === 'flag';
  const wrapW = flag ? Math.PI * o.cableDia : 0;
  const edge = stock.kind === 'tape' ? stock.edge : 0;
  const h = stock.kind === 'tape' ? stock.width : stock.labelH;

  let cut = 0;
  let qrLeftOut = 0;
  const laid: OneLabel[] = items.map((item) => {
    let w: number;
    if (stock.kind === 'sheet') w = stock.labelW;
    else if (o.tapeLength === 'auto') {
      const face = Math.min(TAPE_MAX, Math.max(TAPE_MIN, tapeFaceLength(item, h, edge)));
      w = flag ? Math.ceil(face * 2 + wrapW) : face;
    } else w = o.tapeLength;
    const faceW = flag ? Math.max(0, (w - wrapW) / 2) : w;
    const face = faceW < 5 ? { shapes: [], cut: true, qrLeftOut: !!item.qr } : layoutFace(item, faceW, h, edge);
    if (face.cut) cut++;
    if (face.qrLeftOut) qrLeftOut++;
    if (!flag) return { w, h, shapes: face.shapes };
    const dx = faceW + wrapW;
    return {
      w,
      h,
      shapes: [...face.shapes, ...face.shapes.map((s) => ({ ...s, x: s.x + dx }))],
      wrap: { x: faceW, w: Math.min(w, wrapW) },
    };
  });

  const total = items.length * copies;
  const at = (n: number) => laid[Math.floor(n / copies)]!;
  if (stock.kind === 'tape') {
    return {
      total,
      pages: total,
      perPage: 1,
      page: (i) => {
        const l = at(i);
        return { w: l.w, h, labels: [{ ...l, x: 0, y: 0, slot: 1 }] };
      },
      nextFree: null,
      cut,
      qrLeftOut,
    };
  }
  const perPage = stock.cols * stock.rows;
  const first = Math.min(perPage, Math.max(1, Math.floor(o.start))) - 1;
  const size = PAGE_MM[stock.page];
  const used = (first + total) % perPage;
  return {
    total,
    pages: total === 0 ? 0 : Math.ceil((first + total) / perPage),
    perPage,
    page: (i) => {
      const labels: PlacedLabel[] = [];
      for (let slot = 0; slot < perPage; slot++) {
        const n = i * perPage + slot - first;
        if (n < 0 || n >= total) continue;
        labels.push({
          ...at(n),
          x: stock.left + (slot % stock.cols) * stock.pitchX + o.nudgeX,
          y: stock.top + Math.floor(slot / stock.cols) * stock.pitchY + o.nudgeY,
          slot: slot + 1,
        });
      }
      return { w: size.w, h: size.h, labels };
    },
    nextFree: total > 0 && used > 0 ? used + 1 : null,
    cut,
    qrLeftOut,
  };
}
