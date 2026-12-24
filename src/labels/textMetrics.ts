/**
 * Helvetica's own character widths, so a label measures the same in the preview, on the
 * printer and in the PDF (whose built-in font this is). Pure.
 */

/** Thousandths of the font size, for characters 32-126. */
const REGULAR = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556,
  556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556,
  556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
const BOLD = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556,
  556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611,
  611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
];

function charWidth(ch: string, bold: boolean): number {
  const table = bold ? BOLD : REGULAR;
  const known = table[ch.codePointAt(0)! - 32];
  if (known != null) return known;
  // An accented letter is as wide as its base letter.
  const base = ch.normalize('NFD');
  const plain = base.length > 1 ? table[base.codePointAt(0)! - 32] : undefined;
  if (plain != null) return plain;
  // Not in the font (drawn by a fallback one): full-width scripts, else a wide letter.
  return ch.codePointAt(0)! >= 0x1100 ? 1000 : 667;
}

/** Width of `text` set at `size`, in the same unit as `size`. */
export function textWidth(text: string, size: number, bold = false): number {
  let w = 0;
  for (const ch of text) w += charWidth(ch, bold);
  return (w * size) / 1000;
}

/** Whether the PDF's built-in font has every character (it is Latin-1 only). */
export function inPdfFont(text: string): boolean {
  return /^[\x20-\x7e\xa0-\xff]*$/.test(text);
}
