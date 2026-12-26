/**
 * Draw an SVG that `read.ts` has read, with the browser's 2D canvas and nothing else. So a
 * drawing is made in a worker that can be stopped, no engine ever sees the file as an SVG, and
 * it looks the same in every browser. It draws what logos and icons are made of; an effect, a
 * pattern or an arrowhead is left out, and `notes` says so.
 */
import { PictureError } from '../error';
import type { Canvas, Context } from '../stage';
import { pathBox, type Box } from './box';
import { length, viewBox, type Style, type SvgNode, type SvgTree } from './read';

/** Elements drawn, counted as often as they are, a long path as several. */
export const MOST_WORK = 300_000;
const MOST_LAYERS = 80;
const DEEPEST_LAYER = 6;

type Matrix = [number, number, number, number, number, number];
const ONE: Matrix = [1, 0, 0, 1, 0, 0];
const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
const inverse = ([a, b, c, d, e, f]: Matrix): Matrix | null => {
  const det = a * d - b * c;
  if (!Number.isFinite(1 / det)) return null;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
};
const init = ([a, b, c, d, e, f]: Matrix) => ({ a, b, c, d, e, f });
const unitOf = (b: Box): Matrix => [b.w, 0, 0, b.h, b.x, b.y];
const join = (a: Box | null, b: Box | null): Box | null => {
  if (!a || !b) return a ?? b;
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)];
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};
function moved(b: Box | null, m: Matrix): Box | null {
  if (!b) return null;
  const xs = [b.x, b.x + b.w].flatMap((x) => [b.y, b.y + b.h].map((y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]] as const));
  const [x, y] = [Math.min(...xs.map((p) => p[0])), Math.min(...xs.map((p) => p[1]))];
  return { x, y, w: Math.max(...xs.map((p) => p[0])) - x, h: Math.max(...xs.map((p) => p[1])) - y };
}

/** `transform="…"` as one matrix. Nonsense turns nothing. */
export function transformOf(raw: string | undefined): Matrix {
  let out = ONE;
  for (const m of (raw ?? '').slice(0, 10_000).matchAll(/(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g)) {
    const v = m[2]!.trim().split(/[\s,]+/).map(Number);
    if (!v.every(Number.isFinite)) return ONE;
    const [a = 0, b, c] = v;
    const rad = (a * Math.PI) / 180;
    let n: Matrix;
    if (m[1] === 'matrix') n = v.length === 6 ? (v as Matrix) : ONE;
    else if (m[1] === 'translate') n = [1, 0, 0, 1, a, b ?? 0];
    else if (m[1] === 'scale') n = [a, 0, 0, b ?? a, 0, 0];
    else if (m[1] === 'skewX') n = [1, 0, Math.tan(rad), 1, 0, 0];
    else if (m[1] === 'skewY') n = [1, Math.tan(rad), 0, 1, 0, 0];
    else {
      const turn: Matrix = [Math.cos(rad), Math.sin(rad), -Math.sin(rad), Math.cos(rad), 0, 0];
      n = b === undefined ? turn : times(times([1, 0, 0, 1, b, c ?? 0], turn), [1, 0, 0, 1, -b, -(c ?? 0)]);
    }
    out = times(out, n);
  }
  return out;
}

/** How a box is put into another: `preserveAspectRatio`. */
export function fitted(from: Box, to: Box, how: string | undefined): Matrix {
  const [kx, ky] = [to.w / from.w, to.h / from.h];
  if (/^\s*none/.test(how ?? '')) return [kx, 0, 0, ky, to.x - from.x * kx, to.y - from.y * ky];
  const k = /slice/.test(how ?? '') ? Math.max(kx, ky) : Math.min(kx, ky);
  const at = (part: 'Min' | 'Mid' | 'Max' | undefined) => (part === 'Min' ? 0 : part === 'Max' ? 1 : 0.5);
  const m = /x(Min|Mid|Max)Y(Min|Mid|Max)/.exec(how ?? '');
  return [k, 0, 0, k, to.x - from.x * k + (to.w - from.w * k) * at(m?.[1] as 'Min'), to.y - from.y * k + (to.h - from.h * k) * at(m?.[2] as 'Min')];
}

const INHERITED = ['fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'stroke-dashoffset', 'clip-rule', 'visibility', 'color', 'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor', 'paint-order'];
const SHAPES = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon']);
const GROUPS = new Set(['g', 'a', 'svg', 'switch']);
const MOVING = new Set(['animate', 'animateTransform', 'animateMotion', 'animateColor', 'set']);

export const NOTES = {
  text: 'This SVG has text in it. If its font looks wrong here, turn the text into outlines and choose it again.',
  effect: 'An effect in this SVG, such as a shadow, was left out. If you miss it, use a PNG.',
  pattern: 'A pattern in this SVG was left out. If you miss it, use a PNG.',
  marker: 'Arrowheads in this SVG were left out. If you miss them, use a PNG.',
  moving: 'This SVG moves. Its first picture is used.',
  outside: 'A picture that is not in the SVG itself was left out.',
} as const;

export interface PaintOptions {
  canvas(w: number, h: number): Canvas;
  /** The part to show, in the SVG's own units, and the size in pixels to show it at. */
  part: Box;
  width: number;
  height: number;
  /** The pictures inside it, decoded, by what their address says. */
  images: ReadonlyMap<string, { image: CanvasImageSource; w: number; h: number }>;
  /** Throws when the time is up. */
  onTime(): void;
  notes: Set<string>;
}

export const imageHref = (n: SvgNode): string => (n.attrs.href ?? n.attrs['xlink:href'] ?? '').trim();
const idOf = (raw: string | undefined): string | null => /^\s*url\(\s*['"]?#([^'")\s]+)['"]?\s*\)/.exec(raw ?? '')?.[1] ?? null;
const part01 = (raw: string | undefined): number => {
  const n = parseFloat(raw ?? '1') * (raw?.trim().endsWith('%') ? 0.01 : 1);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 1;
};

export function paintSvg(tree: SvgTree, o: PaintOptions): Canvas {
  let work = 0;
  let layers = 0;
  const spend = (n = 1) => {
    work += n;
    if (work > MOST_WORK) throw new PictureError('This SVG has too much in it to draw. Use a simpler one, or a PNG.');
    if (work % 64 < n) o.onTime();
  };
  const context = (c: Canvas): Context => {
    const ctx = c.getContext('2d', { willReadFrequently: true }) as Context | null;
    if (!ctx) throw new PictureError('This browser could not draw the picture. Close other tabs and try again.');
    return ctx;
  };
  /** Reads a colour the way the browser does; what it can't read is black. */
  const paint = context(o.canvas(1, 1));
  const colours = new Map<string, string>();
  const colour = (raw: string, alpha: number, current: string): string => {
    const css = /^currentcolor$/i.test(raw.trim()) ? current : raw.trim().slice(0, 100);
    const key = `${css}|${alpha}`;
    let out = colours.get(key);
    if (out === undefined) {
      paint.fillStyle = '#000000';
      paint.fillStyle = css;
      const seen = paint.fillStyle as string;
      const rgba = /^rgba?\(([^)]*)\)$/.exec(seen)?.[1]!.split(',').map(Number);
      if (rgba) out = `rgba(${rgba[0]},${rgba[1]},${rgba[2]},${(rgba[3] ?? 1) * alpha})`;
      else {
        const n = parseInt(seen.slice(1), 16);
        out = `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${alpha})`;
      }
      colours.set(key, out);
    }
    return out;
  };

  const view = tree.box;
  const size = (raw: string | undefined, whole: number, otherwise = 0): number => {
    const pct = /^\s*([-+]?[\d.]+)%\s*$/.exec(raw ?? '');
    const n = pct ? (Number(pct[1]) / 100) * whole : length(raw);
    return n !== null && Number.isFinite(n) ? n : otherwise;
  };
  const diagonal = Math.sqrt((view.w ** 2 + view.h ** 2) / 2);

  /** Any shape as path data, so there is one way to draw, clip and measure. */
  const shapes = new Map<SvgNode, string>();
  const outline = (n: SvgNode): string => {
    let d = shapes.get(n);
    if (d !== undefined) return d;
    const a = n.attrs;
    const [X, Y] = [(k: string, z?: number) => size(a[k], view.w, z), (k: string, z?: number) => size(a[k], view.h, z)];
    const round = (cx: number, cy: number, rx: number, ry: number) => (rx > 0 && ry > 0 ? `M${cx - rx} ${cy}A${rx} ${ry} 0 0 1 ${cx + rx} ${cy}A${rx} ${ry} 0 0 1 ${cx - rx} ${cy}Z` : '');
    d = '';
    if (n.name === 'path') d = a.d ?? '';
    else if (n.name === 'line') d = `M${X('x1')} ${Y('y1')}L${X('x2')} ${Y('y2')}`;
    else if (n.name === 'circle') d = round(X('cx'), Y('cy'), size(a.r, diagonal), size(a.r, diagonal));
    else if (n.name === 'ellipse') d = round(X('cx'), Y('cy'), X('rx', Y('ry')), Y('ry', X('rx')));
    else if (n.name === 'rect') {
      const [x, y, w, h] = [X('x'), Y('y'), X('width'), Y('height')];
      if (w > 0 && h > 0) {
        const rx = Math.min(w / 2, Math.max(0, X('rx', Y('ry'))));
        const ry = Math.min(h / 2, Math.max(0, Y('ry', X('rx'))));
        const arc = (ex: number, ey: number) => `A${rx} ${ry} 0 0 1 ${ex} ${ey}`;
        d = rx && ry
          ? `M${x + rx} ${y}H${x + w - rx}${arc(x + w, y + ry)}V${y + h - ry}${arc(x + w - rx, y + h)}H${x + rx}${arc(x, y + h - ry)}V${y + ry}${arc(x + rx, y)}Z`
          : `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
      }
    } else {
      const points = (a.points ?? '').trim();
      if (points) d = `M${points}${n.name === 'polygon' ? 'Z' : ''}`;
    }
    shapes.set(n, d);
    return d;
  };
  const boxes = new Map<string, Box | null>();
  const boxOf = (d: string): Box | null => {
    if (!boxes.has(d)) {
      spend(d.length / 500);
      boxes.set(d, pathBox(d));
    }
    return boxes.get(d)!;
  };

  const inherit = (from: Style, n: SvgNode): Style => {
    const s: Style = {};
    for (const k of INHERITED) if (from[k] !== undefined) s[k] = from[k];
    for (const [k, v] of Object.entries(n.style)) if (v !== 'inherit') s[k] = v;
    return s;
  };
  /** What a `use` shows, or null for a loop or nothing. */
  const using: SvgNode[] = [];
  const target = (n: SvgNode): SvgNode | null => {
    const to = /^#(.+)$/.exec(imageHref(n))?.[1];
    const found = to === undefined ? undefined : tree.byId.get(to);
    return found && !using.includes(found) && using.length < 50 ? found : null;
  };

  /** Where the inside of an element is, seen from outside it. */
  const placeOf = (n: SvgNode): Matrix => {
    const own = transformOf(n.attrs.transform);
    return n.name === 'use' ? times(own, [1, 0, 0, 1, size(n.attrs.x, view.w), size(n.attrs.y, view.h)]) : own;
  };
  const windowOf = (n: SvgNode, by?: SvgNode): { m: Matrix; clip: Box } | null => {
    const from = viewBox(n.attrs.viewBox);
    if (!from) return null;
    const to = { x: size(n.attrs.x, view.w), y: size(n.attrs.y, view.h), w: size(by?.attrs.width ?? n.attrs.width, view.w, by ? from.w : view.w), h: size(by?.attrs.height ?? n.attrs.height, view.h, by ? from.h : view.h) };
    return to.w > 0 && to.h > 0 ? { m: fitted(from, to, n.attrs.preserveAspectRatio), clip: from } : null;
  };

  /** The box round an element, in the units its own attributes use. */
  const measure = (n: SvgNode): Box | null => {
    spend();
    if (SHAPES.has(n.name)) return boxOf(outline(n));
    if (n.name === 'image') return { x: size(n.attrs.x, view.w), y: size(n.attrs.y, view.h), w: size(n.attrs.width, view.w), h: size(n.attrs.height, view.h) };
    let inside: readonly SvgNode[] = GROUPS.has(n.name) || n.name === 'symbol' ? n.children : [];
    if (n.name === 'use') {
      const t = target(n);
      inside = t ? [t] : [];
      if (t) using.push(t);
    }
    let all: Box | null = null;
    for (const c of inside) all = join(all, moved(measure(c), placeOf(c)));
    if (n.name === 'use' && inside.length) using.pop();
    return all;
  };

  // ── Clips ──
  const clipShape = (ctx: Context, id: string, n: SvgNode): void => {
    const clip = tree.byId.get(id);
    if (clip?.name !== 'clipPath') return;
    const box = clip.attrs.clipPathUnits === 'objectBoundingBox' ? measure(n) : null;
    if (clip.attrs.clipPathUnits === 'objectBoundingBox' && !box) return;
    const sum = new Path2D();
    let rule: CanvasFillRule = 'nonzero';
    const add = (c: SvgNode, m: Matrix, style: Style) => {
      spend();
      const s = inherit(style, c);
      if (c.style.display === 'none') return;
      const at = times(m, placeOf(c));
      if (SHAPES.has(c.name)) {
        const d = outline(c);
        spend(d.length / 500);
        sum.addPath(new Path2D(d), init(at));
        if (clip.children.length === 1 && s['clip-rule'] === 'evenodd') rule = 'evenodd';
      } else if (c.name === 'use') {
        const t = target(c);
        if (!t) return;
        using.push(t);
        add(t, at, s);
        using.pop();
      } else if (c.name === 'g') for (const x of c.children) add(x, at, s);
    };
    const base = times(transformOf(clip.attrs.transform), box ? unitOf(box) : ONE);
    for (const c of clip.children) add(c, base, clip.style);
    ctx.clip(sum, rule);
  };

  // ── Layers: what is drawn apart first, and then put down as one ──
  let depth = 0;
  const layer = (ctx: Context, draw: (on: Context) => void, finish?: (on: Context) => void): Canvas | null => {
    if (++layers > MOST_LAYERS || depth >= DEEPEST_LAYER) return null;
    spend(500);
    const c = o.canvas(o.width, o.height);
    const on = context(c);
    on.setTransform(ctx.getTransform());
    depth++;
    try {
      draw(on);
      finish?.(on);
    } finally {
      depth--;
    }
    return c;
  };
  const putDown = (ctx: Context, c: Canvas, alpha = 1) => {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = alpha;
    ctx.drawImage(c, 0, 0);
    ctx.restore();
    c.width = c.height = 0;
  };

  // ── Paint ──
  interface Gradient {
    fill: CanvasGradient;
    m: Matrix;
  }
  const gradient = (ctx: Context, id: string, box: Box | null, alpha: number, current: string): Gradient | string | null => {
    const chain: SvgNode[] = [];
    for (let n = tree.byId.get(id); n && chain.length < 10 && !chain.includes(n); n = tree.byId.get(imageHref(n).slice(1))) chain.push(n);
    const first = chain[0];
    if (!first) return null;
    if (first.name === 'pattern') o.notes.add(NOTES.pattern);
    if (first.name !== 'linearGradient' && first.name !== 'radialGradient') return null;
    const get = (k: string) => chain.find((n) => n.attrs[k] !== undefined)?.attrs[k];
    const own = get('gradientUnits') !== 'userSpaceOnUse';
    if (own && !(box && box.w > 0 && box.h > 0)) return null;
    const at = (k: string, otherwise: string, whole: number) => size(get(k) ?? otherwise, own ? 1 : whole);
    let fill: CanvasGradient;
    if (first.name === 'linearGradient') fill = ctx.createLinearGradient(at('x1', '0%', view.w), at('y1', '0%', view.h), at('x2', '100%', view.w), at('y2', '0%', view.h));
    else {
      const [cx, cy, r] = [at('cx', '50%', view.w), at('cy', '50%', view.h), Math.max(0, at('r', '50%', diagonal))];
      let [fx, fy] = [size(get('fx'), own ? 1 : view.w, cx), size(get('fy'), own ? 1 : view.h, cy)];
      const off = Math.hypot(fx - cx, fy - cy);
      if (off > r * 0.99) [fx, fy] = [cx + ((fx - cx) * r * 0.99) / off, cy + ((fy - cy) * r * 0.99) / off];
      fill = ctx.createRadialGradient(fx, fy, 0, cx, cy, r);
    }
    const stops = (chain.find((n) => n.children.some((c) => c.name === 'stop'))?.children ?? []).filter((c) => c.name === 'stop').slice(0, 500);
    if (stops.length === 0) return null;
    const shade = (s: SvgNode) => colour(s.style['stop-color'] ?? '#000000', part01(s.style['stop-opacity']) * alpha, s.style.color ?? current);
    if (stops.length === 1) return shade(stops[0]!);
    let last = 0;
    for (const s of stops) fill.addColorStop((last = Math.max(last, part01(s.attrs.offset ?? '0'))), shade(s));
    const m = times(own ? unitOf(box!) : ONE, transformOf(get('gradientTransform')));
    return { fill, m };
  };
  const paintFor = (ctx: Context, raw: string, alpha: number, s: Style, box: () => Box | null): Gradient | string | null => {
    if (/^\s*none\b/.test(raw) || alpha <= 0) return null;
    const id = idOf(raw);
    const current = s.color ?? '#000000';
    if (id === null) return colour(raw, alpha, current);
    const other = raw.slice(raw.indexOf(')') + 1).trim();
    return (tree.byId.has(id) ? gradient(ctx, id, box(), alpha, current) : null) ?? (other && !/^none/.test(other) ? colour(other, alpha, current) : null);
  };

  const pen = (ctx: Context, s: Style): boolean => {
    const width = size(s['stroke-width'], diagonal, 1);
    if (!(width > 0)) return false;
    ctx.lineWidth = width;
    ctx.lineCap = (/^(butt|round|square)$/.exec(s['stroke-linecap'] ?? '')?.[0] ?? 'butt') as CanvasLineCap;
    ctx.lineJoin = (/^(miter|round|bevel)$/.exec(s['stroke-linejoin'] ?? '')?.[0] ?? 'miter') as CanvasLineJoin;
    ctx.miterLimit = Math.max(1, size(s['stroke-miterlimit'], 1, 4));
    const dashes = /none/.test(s['stroke-dasharray'] ?? 'none') ? [] : s['stroke-dasharray']!.trim().split(/[\s,]+/).slice(0, 100).map((d) => size(d, diagonal, NaN));
    const t = ctx.getTransform();
    // Dashes too fine to be seen would only take time.
    const seen = dashes.reduce((a, b) => a + b, 0) * Math.sqrt(Math.abs(t.a * t.d - t.b * t.c)) > 0.5;
    ctx.setLineDash(seen && dashes.every((d) => d >= 0) ? dashes : []);
    ctx.lineDashOffset = size(s['stroke-dashoffset'], diagonal);
    return true;
  };

  const shape = (ctx: Context, n: SvgNode, s: Style, alpha: number) => {
    const d = outline(n);
    if (!d || s.visibility === 'hidden' || s.visibility === 'collapse') return;
    spend(d.length / 500);
    if (['marker-start', 'marker-mid', 'marker-end'].some((k) => idOf(n.style[k]))) o.notes.add(NOTES.marker);
    const path = new Path2D(d);
    const rule: CanvasFillRule = s['fill-rule'] === 'evenodd' ? 'evenodd' : 'nonzero';
    const inside = () => {
      const p = n.name === 'line' ? null : paintFor(ctx, s.fill ?? '#000000', part01(s['fill-opacity']) * alpha, s, () => boxOf(d));
      if (!p) return;
      if (typeof p === 'string') {
        ctx.fillStyle = p;
        ctx.fill(path, rule);
        return;
      }
      // The gradient has units of its own: draw in those, with the shape brought back into them.
      const back = inverse(p.m);
      if (!back) return;
      const same = new Path2D();
      same.addPath(path, init(back));
      ctx.save();
      ctx.transform(...p.m);
      ctx.fillStyle = p.fill;
      ctx.fill(same, rule);
      ctx.restore();
    };
    const line = () => {
      const p = paintFor(ctx, s.stroke ?? 'none', part01(s['stroke-opacity']) * alpha, s, () => boxOf(d));
      if (!p || !pen(ctx, s)) return;
      if (typeof p === 'string') {
        ctx.strokeStyle = p;
        ctx.stroke(path);
        return;
      }
      const c = layer(
        ctx,
        (on) => {
          pen(on, s);
          on.strokeStyle = '#000000';
          on.stroke(path);
        },
        (on) => {
          const back = inverse(p.m);
          if (!back) return;
          on.globalCompositeOperation = 'source-in';
          on.transform(...p.m);
          on.fillStyle = p.fill;
          // All of the canvas, whatever the gradient's units are.
          const t = inverse(((m) => [m.a, m.b, m.c, m.d, m.e, m.f] as Matrix)(on.getTransform()));
          const all = t && moved({ x: 0, y: 0, w: o.width, h: o.height }, t);
          if (all) on.fillRect(all.x, all.y, all.w, all.h);
        },
      );
      if (c) putDown(ctx, c);
    };
    if (/^\s*stroke/.test(s['paint-order'] ?? '')) {
      line();
      inside();
    } else {
      inside();
      line();
    }
  };

  const words = (ctx: Context, n: SvgNode, s: Style, alpha: number, at: { x: number; y: number }) => {
    spend();
    const first = (k: string) => n.attrs[k]?.trim().split(/[\s,]+/)[0];
    at.x = size(first('x'), view.w, at.x) + size(first('dx'), view.w);
    at.y = size(first('y'), view.h, at.y) + size(first('dy'), view.h);
    const text = n.text.replace(/\s+/g, ' ').slice(0, 10_000);
    if (text.trim() && s.visibility !== 'hidden') {
      o.notes.add(NOTES.text);
      const px = Math.min(10_000, Math.max(0.01, size(s['font-size'], 16, 16)));
      ctx.font = '16px sans-serif';
      ctx.font = `${/^(italic|oblique)$/.exec(s['font-style'] ?? '')?.[0] ?? ''} ${/^(bold|bolder|lighter|[1-9]00)$/.exec(s['font-weight'] ?? '')?.[0] ?? ''} ${px}px ${(s['font-family'] ?? 'sans-serif').replace(/[^\w\s,'"-]/g, '').slice(0, 200) || 'sans-serif'}`;
      const width = ctx.measureText(text).width;
      const from = at.x - (s['text-anchor'] === 'middle' ? width / 2 : s['text-anchor'] === 'end' ? width : 0);
      const box = () => ({ x: from, y: at.y - px, w: width, h: px * 1.2 });
      const p = paintFor(ctx, s.fill ?? '#000000', part01(s['fill-opacity']) * alpha, s, box);
      if (typeof p === 'string') {
        ctx.fillStyle = p;
        ctx.fillText(text, from, at.y);
      }
      const q = paintFor(ctx, s.stroke ?? 'none', part01(s['stroke-opacity']) * alpha, s, box);
      if (typeof q === 'string' && pen(ctx, s)) {
        ctx.strokeStyle = q;
        ctx.strokeText(text, from, at.y);
      }
      at.x = from + width;
    }
    for (const c of n.children) if (c.name === 'tspan') words(ctx, c, inherit(s, c), alpha, at);
  };

  const picture = (ctx: Context, n: SvgNode, alpha: number) => {
    const got = o.images.get(imageHref(n));
    if (!got) return void o.notes.add(NOTES.outside);
    spend(200);
    const from = { x: 0, y: 0, w: got.w, h: got.h };
    const to = { x: size(n.attrs.x, view.w), y: size(n.attrs.y, view.h), w: size(n.attrs.width, view.w, got.w), h: size(n.attrs.height, view.h, got.h) };
    if (!(to.w > 0 && to.h > 0)) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(to.x, to.y, to.w, to.h);
    ctx.clip();
    ctx.globalAlpha = alpha;
    ctx.transform(...fitted(from, to, n.attrs.preserveAspectRatio));
    ctx.drawImage(got.image, 0, 0, got.w, got.h);
    ctx.restore();
  };

  /** Everything of an element but its transparency, its clip and its mask. */
  const inner = (ctx: Context, n: SvgNode, s: Style, alpha: number, by?: SvgNode) => {
    if (SHAPES.has(n.name)) shape(ctx, n, s, alpha);
    else if (n.name === 'text') words(ctx, n, s, alpha, { x: 0, y: 0 });
    else if (n.name === 'image') picture(ctx, n, alpha);
    else if (n.name === 'use') {
      const t = target(n);
      if (!t) return;
      using.push(t);
      element(ctx, t, s, alpha, n);
      using.pop();
    } else {
      const w = n.name === 'svg' || n.name === 'symbol' ? windowOf(n, by) : null;
      if (w) {
        ctx.transform(...w.m);
        ctx.beginPath();
        ctx.rect(w.clip.x, w.clip.y, w.clip.w, w.clip.h);
        ctx.clip();
      } else if (n.name === 'svg') ctx.translate(size(n.attrs.x, view.w), size(n.attrs.y, view.h));
      const inside = n.name === 'switch' ? n.children.filter((c) => !c.attrs.requiredExtensions).slice(0, 1) : n.children;
      for (const c of inside) element(ctx, c, s, alpha);
    }
  };

  const element = (ctx: Context, n: SvgNode, from: Style, alpha: number, by?: SvgNode) => {
    spend();
    if (MOVING.has(n.name)) return void o.notes.add(NOTES.moving);
    if (!(SHAPES.has(n.name) || GROUPS.has(n.name) || n.name === 'text' || n.name === 'image' || n.name === 'use' || (n.name === 'symbol' && by))) return;
    const s = inherit(from, n);
    if (n.style.display === 'none') return;
    if (n.children.some((c) => MOVING.has(c.name))) o.notes.add(NOTES.moving);
    if (n.style.filter && !/^none/.test(n.style.filter)) o.notes.add(NOTES.effect);
    const faint = part01(n.style.opacity);
    if (faint === 0) return;
    ctx.save();
    ctx.transform(...placeOf(n));
    const clip = idOf(n.style['clip-path']);
    if (clip) clipShape(ctx, clip, n);
    const maskId = idOf(n.style.mask);
    const mask = maskId === null ? undefined : tree.byId.get(maskId);
    // One thing drawn once can simply be fainter; several that overlap have to be put together first.
    const once = n.name === 'image' || (SHAPES.has(n.name) && (/^\s*none/.test(s.stroke ?? 'none') || /^\s*none/.test(s.fill ?? '')));
    if (mask?.name === 'mask' && !using.includes(mask)) {
      const c = layer(ctx, (on) => inner(on, n, s, 1, by), (on) => {
        const box = mask.attrs.maskContentUnits === 'objectBoundingBox' ? measure(n) : null;
        using.push(mask);
        const m = layer(on, (over) => {
          if (box) over.transform(...unitOf(box));
          for (const x of mask.children) element(over, x, mask.style, 1);
        });
        using.pop();
        if (!m) return;
        const g = context(m);
        const seen = g.getImageData(0, 0, o.width, o.height);
        const px = seen.data;
        if (!/alpha/.test(mask.attrs['mask-type'] ?? ''))
          for (let i = 0; i < px.length; i += 4) px[i + 3] = ((px[i]! * 0.2126 + px[i + 1]! * 0.7152 + px[i + 2]! * 0.0722) * px[i + 3]!) / 255;
        g.putImageData(seen, 0, 0);
        on.setTransform(1, 0, 0, 1, 0, 0);
        on.globalCompositeOperation = 'destination-in';
        on.drawImage(m, 0, 0);
        m.width = m.height = 0;
      });
      if (c) putDown(ctx, c, faint * alpha);
    } else if (faint < 1 && !once) {
      const c = layer(ctx, (on) => inner(on, n, s, 1, by));
      if (c) putDown(ctx, c, faint * alpha);
      else inner(ctx, n, s, alpha * faint, by);
    } else inner(ctx, n, s, alpha * faint, by);
    ctx.restore();
  };

  const canvas = o.canvas(o.width, o.height);
  const ctx = context(canvas);
  ctx.setTransform(o.width / o.part.w, 0, 0, o.height / o.part.h, (-o.part.x * o.width) / o.part.w, (-o.part.y * o.height) / o.part.h);
  // The root's own window is what `part` was taken from.
  const root = { ...tree.root, name: 'g', attrs: { ...tree.root.attrs, transform: '' } };
  element(ctx, root, {}, 1);
  o.onTime();
  return canvas;
}
