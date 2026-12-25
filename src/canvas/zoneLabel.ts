/**
 * How a zone's name is lettered so that it can be read, on the canvas and in every export.
 * Pure, and one answer for both.
 *
 * What is behind the name is worked out rather than assumed: the paper, then every zone that
 * lies under the name, each with the strength its fill really has. The ink reads at 4.5:1 or
 * better on that, and the outline, which keeps links and grid lines off the letters, takes
 * the colour of that ground. Where the ground can't be known (a see-through picture, an image
 * underneath, a colour only the browser can resolve) or changes along the name (in 3D a name
 * soon runs off its zone), the name gets a plate of its own.
 */
import { contrast, hex, MIN_CONTRAST, mix, toHex, type Rgb } from '@/lib/accent';
import type { CanvasObject } from '@/model/types';

export interface Paint {
  rgb: Rgb;
  /** 0 (nothing) to 1 (solid). */
  alpha: number;
}

const clamp = (v: number, hi: number) => Math.min(hi, Math.max(0, v));

function fromHsl(h: number, s: number, l: number): Rgb {
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return [f(0), f(8), f(4)];
}

/** A colour as written in a file; null when only a browser could tell what it is. */
export function parsePaint(value: string): Paint | null {
  const v = value.trim().toLowerCase();
  if (v === 'none' || v === 'transparent') return { rgb: [0, 0, 0], alpha: 0 };
  if (v === 'white') return { rgb: [255, 255, 255], alpha: 1 };
  if (v === 'black') return { rgb: [0, 0, 0], alpha: 1 };
  if (/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(v)) {
    const long = v.length <= 5 ? `#${[...v.slice(1)].map((c) => c + c).join('')}` : v;
    return { rgb: hex(long.slice(0, 7)), alpha: long.length === 9 ? parseInt(long.slice(7), 16) / 255 : 1 };
  }
  const fn = /^(rgb|hsl)a?\(([^)]*)\)$/.exec(v);
  const args = fn?.[2]!.split(/[\s,/]+/).filter(Boolean) ?? [];
  const nums = args.map(parseFloat);
  if (!fn || nums.length < 3 || nums.some((n) => !Number.isFinite(n))) return null;
  const alpha = nums[3] === undefined ? 1 : clamp(args[3]!.endsWith('%') ? nums[3] / 100 : nums[3], 1);
  if (fn[1] === 'hsl')
    return { rgb: fromHsl(((nums[0]! % 360) + 360) % 360, clamp(nums[1]! / 100, 1), clamp(nums[2]! / 100, 1)), alpha };
  const channel = (i: number) => clamp(args[i]!.endsWith('%') ? nums[i]! * 2.55 : nums[i]!, 255);
  return { rgb: [channel(0), channel(1), channel(2)], alpha };
}

/** Preferred first: quiet, then plain, then whatever is left that must work. */
const INKS = ['#475569', '#1c2733', '#ffffff', '#000000'].map(hex);

/** The first ink that reads on this ground. Black or white always does. */
export const inkOn = (ground: Rgb): Rgb => INKS.find((i) => contrast(i, ground) >= MIN_CONTRAST) ?? INKS[3]!;

export interface ZoneLabelLook {
  ink: string;
  /** The ground, for the outline, or for the plate when there is one. */
  ground: string;
  plate: boolean;
}

export interface LabelSetting {
  /** Everything drawn, in paint order. */
  objects: readonly CanvasObject[];
  /** The paper's colour; null when the picture is see-through and any page may be behind it. */
  paper: string | null;
  /** The fill of a zone that has none of its own, and of any other. Null = can't be known. */
  fillOf: (fill: string | undefined) => Paint | null;
}

type Point = { x: number; y: number };

function covers(o: CanvasObject, p: Point): boolean {
  if (o.kind === 'shape' && o.shape === 'ellipse') {
    const [rx, ry] = [o.width / 2, o.height / 2];
    return ((p.x - o.x - rx) / rx) ** 2 + ((p.y - o.y - ry) / ry) ** 2 <= 1;
  }
  return p.x >= o.x && p.x <= o.x + o.width && p.y >= o.y && p.y <= o.y + o.height;
}

/** What is really behind a point; null when it can't be known. */
export function groundAt(s: LabelSetting, p: Point): Rgb | null {
  let ground = s.paper === null ? null : (parsePaint(s.paper)?.rgb ?? null);
  // Underlays are drawn below every zone.
  if (s.objects.some((o) => o.kind === 'image' && covers(o, p))) ground = null;
  for (const o of s.objects) {
    if (o.kind !== 'shape' || !covers(o, p)) continue;
    const fill = s.fillOf(o.fill);
    if (!fill) ground = null;
    else if (fill.alpha >= 1) ground = fill.rgb;
    else if (ground) ground = mix(ground, fill.rgb, fill.alpha);
  }
  return ground;
}

/** Roughly how wide a name is at this size. */
export const labelWidth = (text: string, size = 11): number => text.length * size * 0.6;

/** The look of a name that runs over these points of the drawing. */
export function zoneLabelLook(s: LabelSetting, points: readonly Point[]): ZoneLabelLook {
  const grounds = points.map((p) => groundAt(s, p));
  const known = grounds.filter((g): g is Rgb => g !== null);
  // Where the name begins is its own zone; further on may be a neighbour.
  const ground = known[0] ?? hex('#ffffff');
  const ink = inkOn(ground);
  return {
    ink: toHex(ink),
    ground: toHex(ground),
    plate: known.length < grounds.length || known.some((g) => contrast(ink, g) < MIN_CONTRAST),
  };
}

/** Points along a name that starts at (x, y), its baseline, in flat coordinates. */
export const alongLabel = (x: number, y: number, width: number, back: (p: Point) => Point = (p) => p): Point[] =>
  [0, 0.25, 0.5, 0.75, 1].map((t) => back({ x: x + width * t, y: y - 4 }));
