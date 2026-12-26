/** What the pixels of a picture tell: where it really is, and which colours its outline has. Pure. */

/** A colour found where the picture meets what is behind it, and how much of that edge it makes up. */
export interface EdgeColour {
  color: string;
  /** 0 to 1. */
  share: number;
}

export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}
export interface PixelBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Fainter than this can't be seen. */
const FAINT = 10;
/** Compression leaves a plain margin a little uneven. */
const SAME = 14;

/**
 * The part of the picture with something in it: without see-through margins, and without the
 * plain margin round a picture that has a background of its own (a little of that is kept, so
 * the background doesn't touch the logo). Null when there is nothing in it.
 */
export function contentBox({ data, width, height }: Pixels): PixelBox | null {
  const at = (x: number, y: number) => (y * width + x) * 4;
  const corners = [at(0, 0), at(width - 1, 0), at(0, height - 1), at(width - 1, height - 1)];
  const clear = corners.some((i) => data[i + 3]! < 250);
  const [r, g, b] = [data[0]!, data[1]!, data[2]!];
  const near = (i: number) => Math.abs(data[i]! - r) <= SAME && Math.abs(data[i + 1]! - g) <= SAME && Math.abs(data[i + 2]! - b) <= SAME;
  // Corners in different colours: a photograph, with no margin to cut off.
  if (!clear && !corners.every(near)) return { x: 0, y: 0, w: width, h: height };
  const isIn = clear ? (i: number) => data[i + 3]! > FAINT : (i: number) => !near(i);
  let [x0, y0, x1, y1] = [width, height, -1, -1];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (!isIn(at(x, y))) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  if (x1 < 0) return null;
  if (!clear) {
    const air = Math.round(Math.max(x1 - x0, y1 - y0) * 0.04) + 1;
    [x0, y0, x1, y1] = [Math.max(0, x0 - air), Math.max(0, y0 - air), Math.min(width - 1, x1 + air), Math.min(height - 1, y1 + air)];
  }
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

const MOST_COLOURS = 6;
const hex2 = (n: number) => Math.round(n).toString(16).padStart(2, '0');

/**
 * The colours where the logo meets see-through parts, most of them first. Only there can it
 * get lost in what is behind it: white letters in a blue box are read anywhere the box is.
 * Empty when nothing of it is see-through.
 */
export function edgeColours({ data, width, height }: Pixels): EdgeColour[] {
  let strongest = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i]! > strongest) strongest = data[i]!;
  const half = strongest / 2;
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && data[(y * width + x) * 4 + 3]! > half;
  // Beyond the edge of the picture there is what is behind it too, if the picture is a cut-out.
  let outline = 0;
  const bins = new Map<number, [n: number, r: number, g: number, b: number]>();
  let through = false;
  for (let i = 3; i < data.length && !through; i += 4) through = data[i]! <= half;
  if (!through) return [];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (!solid(x, y) || (solid(x - 1, y) && solid(x + 1, y) && solid(x, y - 1) && solid(x, y + 1))) continue;
      const i = (y * width + x) * 4;
      const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
      const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
      const bin = bins.get(key) ?? [0, 0, 0, 0];
      bins.set(key, [bin[0] + 1, bin[1] + r, bin[2] + g, bin[3] + b]);
      outline++;
    }
  return [...bins.values()]
    .sort((a, b) => b[0] - a[0])
    .slice(0, MOST_COLOURS)
    .map(([n, r, g, b]) => ({ color: `#${hex2(r / n)}${hex2(g / n)}${hex2(b / n)}`, share: Math.round((n / outline) * 1000) / 1000 }))
    .filter((e) => e.share > 0);
}
