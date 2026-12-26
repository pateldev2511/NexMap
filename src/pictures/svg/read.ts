/**
 * Read an SVG as text into a plain tree. It is never given to the browser as an SVG, so nothing
 * in it can run, fetch or become part of the page: what NexMap doesn't know how to draw is only
 * a name it skips. Pure, so it works in a worker, where there is no DOM.
 */
import { parseXml, type XmlNode } from '@/io/import/miniXml';
import { PictureError } from '../error';
import type { Box } from './box';

export const SVG_LIMITS = { characters: 4_000_000, elements: 20_000, depth: 100 } as const;

export type Style = Record<string, string>;
export interface SvgNode {
  name: string;
  attrs: Record<string, string>;
  /** What the element itself says about its look, attributes and rules together. */
  style: Style;
  children: SvgNode[];
  text: string;
}
export interface SvgTree {
  root: SvgNode;
  byId: Map<string, SvgNode>;
  /** The part it shows, in its own units. */
  box: Box;
}

/** Presentation attributes this can draw with. */
const LOOKS = new Set(
  (
    'fill fill-opacity fill-rule stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset ' +
    'opacity clip-path clip-rule mask filter display visibility color stop-color stop-opacity font-family font-size font-weight font-style text-anchor paint-order marker-start marker-mid marker-end'
  ).split(' '),
);
/** Elements dropped as they are read, with everything in them. */
const NEVER = new Set(['script', 'foreignObject', 'iframe', 'object', 'embed', 'metadata', 'audio', 'video']);

interface Rule {
  match(n: XmlNode): boolean;
  weight: number;
  style: Style;
}

function declarations(css: string): Style {
  const out: Style = {};
  for (const part of css.split(';')) {
    const at = part.indexOf(':');
    const name = part.slice(0, at).trim().toLowerCase();
    if (at > 0 && LOOKS.has(name)) out[name] = part.slice(at + 1).replace(/!\s*important/i, '').trim();
  }
  return out;
}

/** `tag`, `.class`, `#id` and `tag.class.class`. Anything finer is rare in a logo, and skipped. */
function rules(css: string): Rule[] {
  const out: Rule[] = [];
  const plain = css.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, '');
  for (const block of plain.split('}').slice(0, 5000)) {
    const open = block.lastIndexOf('{');
    if (open < 0) continue;
    const style = declarations(block.slice(open + 1));
    const before = block.slice(0, open);
    for (const raw of before.slice(before.lastIndexOf('{') + 1).split(',')) {
      const m = /^([\w-]+|\*)?((?:[.#][\w-]+)*)$/.exec(raw.trim());
      if (!m || !raw.trim() || raw.trim().startsWith('@')) continue;
      const tag = m[1] === '*' ? undefined : m[1];
      const bits = m[2]!.match(/[.#][\w-]+/g) ?? [];
      out.push({
        style,
        weight: (tag ? 1 : 0) + bits.reduce((n, b) => n + (b[0] === '#' ? 100 : 10), 0),
        match: (n) => (!tag || n.name === tag) && bits.every((b) => (b[0] === '#' ? n.attrs.id === b.slice(1) : (n.attrs.class ?? '').split(/\s+/).includes(b.slice(1)))),
      });
    }
  }
  return out.sort((a, b) => a.weight - b.weight);
}

/** A length in px, or null for none, a percentage or nonsense. */
export function length(raw: string | undefined): number | null {
  const m = /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)\s*(px|pt|pc|mm|cm|in|em|ex)?\s*$/i.exec(raw ?? '');
  if (!m) return null;
  const unit = { px: 1, pt: 4 / 3, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96, em: 16, ex: 8 }[(m[2] ?? 'px').toLowerCase()]!;
  const px = Number(m[1]) * unit;
  return Number.isFinite(px) ? px : null;
}

export function viewBox(raw: string | undefined): Box | null {
  const v = (raw ?? '').trim().split(/[\s,]+/).map(Number);
  if (v.length !== 4 || !v.every((n) => Number.isFinite(n) && Math.abs(n) < 1e12)) return null;
  const [x, y, w, h] = v as [number, number, number, number];
  return w > 1e-9 && h > 1e-9 ? { x, y, w, h } : null;
}

const damaged = () => new PictureError('This SVG is damaged and could not be read. Save it again, or use a PNG.');

export function readSvg(source: string): SvgTree {
  if (source.length > SVG_LIMITS.characters) throw new PictureError('This SVG is too long to draw. Use a simpler one, or a PNG.');
  if (/<!ENTITY|<!DOCTYPE[^>]*\[/i.test(source))
    throw new PictureError('This SVG defines entities, which can hide far more than it shows, so NexMap does not read it. Save it as a plain SVG, or as PNG.');
  let xml: XmlNode;
  try {
    // A plain document type names a file on another server. It is stepped over, never read.
    xml = parseXml(source.replace(/<!DOCTYPE[^>]{0,1000}>/i, ''), { depth: SVG_LIMITS.depth, nodes: SVG_LIMITS.elements, text: 1_000_000, attr: 10_000_000 }, (name) => NEVER.has(name));
  } catch (e) {
    if (/large|deeply/.test((e as Error).message)) throw new PictureError('This SVG has too much in it to draw. Use a simpler one, or a PNG.');
    throw damaged();
  }
  if (xml.name !== 'svg') throw damaged();

  const sheets: string[] = [];
  const collect = (n: XmlNode) => {
    if (n.name === 'style') sheets.push(n.text);
    n.children.forEach(collect);
  };
  collect(xml);
  const all = rules(sheets.join('\n').slice(0, 500_000));
  const byId = new Map<string, SvgNode>();
  let looked = 0;
  const build = (n: XmlNode): SvgNode => {
    const style: Style = {};
    for (const [k, v] of Object.entries(n.attrs)) if (LOOKS.has(k)) style[k] = v;
    looked += all.length;
    if (looked > 20_000_000) throw new PictureError('This SVG has too much in it to draw. Use a simpler one, or a PNG.');
    for (const r of all) if (r.match(n)) Object.assign(style, r.style);
    if (n.attrs.style) Object.assign(style, declarations(n.attrs.style));
    const node: SvgNode = { name: n.name, attrs: n.attrs, style, text: n.text, children: n.children.filter((c) => c.name !== 'style').map(build) };
    if (n.attrs.id && !byId.has(n.attrs.id)) byId.set(n.attrs.id, node);
    return node;
  };
  const root = build(xml);

  const [w, h] = [length(root.attrs.width), length(root.attrs.height)];
  const box = viewBox(root.attrs.viewBox) ?? (w && h && w > 0 && h > 0 && w < 1e12 && h < 1e12 ? { x: 0, y: 0, w, h } : null);
  if (!box) throw new PictureError('This SVG does not say how large it is. Save it again with a size, or use a PNG.');
  return { root, byId, box };
}
