/**
 * Visio drawings (.vsdx, .vsdm): a ZIP of XML parts. We read pages, shapes (position,
 * size, text, master, shape data) and connectors, and turn them into devices, links,
 * zones and notes laid out like the drawing.
 *
 * The file is hostile until proven otherwise: see zipRead (bombs) and miniXml (entities,
 * depth). Nothing in it is rendered as markup, no reference leaves the archive, macros
 * and embedded objects are never opened, and every string is clamped.
 *
 * What becomes what:
 *  - a shape from a stencil NexMap knows ("Router", "Workgroup switch") → a device;
 *  - anything a connector is glued to → a device too, since the drawing links it;
 *  - a frame drawn around devices → a zone; other text → a note;
 *  - a line whose end isn't glued but touches a device → a link, and we say how many.
 */
import {
  createDevice,
  createLink,
  createShapeObject,
  createTextObject,
  DEFAULT_DEVICE_SIZE,
  MAX_COORD,
} from '@/model/schema';
import { paragraphBlocks } from '@/model/callout';
import { isValidIp, isValidIpWithPrefix } from '@/lib/ipcidr';
import type { CanvasObject, Device, DeviceType, Link } from '@/model/types';
import { MAX_IMPORT_NAME } from './graphImport';
import { child, childrenOf, parseXml, XmlError, type XmlLimits, type XmlNode } from './miniXml';
import { guessDeviceType } from './showCommands';
import { openZip, ZipError, type ZipLimits } from './zipRead';

export const VISIO_ZIP_LIMITS: ZipLimits = {
  entries: 10_000,
  entryBytes: 60 * 1024 * 1024,
  totalBytes: 150 * 1024 * 1024,
};
const XML: XmlLimits = { depth: 64, nodes: 1_500_000, text: 4_000 };
export const MAX_VISIO_PAGES = 200;
/** Shapes read per page, and devices per import: past this the canvas isn't usable. */
export const MAX_VISIO_SHAPES = 10_000;
export const MAX_VISIO_DEVICES = 5_000;
const MAX_GROUP_DEPTH = 12;
const MAX_NOTES = 2_000;

export interface VisioShape {
  id: string;
  kind: 'device' | 'zone' | 'note';
  /** Stencil name for the type list; '' for a plain drawn shape. */
  master: string;
  /** What the stencil or, failing that, the text says it is; 'generic' when neither does. */
  type: DeviceType;
  /** The type came from the stencil, so every shape of that stencil has it. */
  known: boolean;
  name: string;
  /** Text after the first line. */
  more: string;
  /** Centre and size in inches, y down from the top of the page. */
  x: number;
  y: number;
  w: number;
  h: number;
  data: VisioData;
}

export interface VisioData {
  managementIp?: string;
  vendor?: string;
  model?: string;
  serial?: string;
  assetTag?: string;
  location?: string;
}

export interface VisioPage {
  id: string;
  name: string;
  background: boolean;
  shapes: VisioShape[];
  links: { a: string; b: string; text: string; loose: boolean }[];
  /** Connectors with an end that reaches nothing. */
  dangling: number;
  /** Shapes with no text, no stencil we know and no links: decoration. */
  ignored: number;
}

export interface VisioFile {
  pages: VisioPage[];
  warnings: string[];
}

export class VisioError extends Error {}

// ── Names → types ───────────────────────────────────────────────────────────────────────

/** Stencil names across Visio's network, Cisco and rack stencils. First match wins. */
const MASTER_TYPES: [RegExp, DeviceType][] = [
  [/patch ?panel/, 'patch-panel'],
  [/firewall|\bpix\b|\basa\b|firepower/, 'firewall'],
  [/load ?balancer|content (?:engine|switch)/, 'load-balancer'],
  [/(?:wlan|wireless(?: lan)?) controller|\bwlc\b/, 'wireless-controller'],
  [/access ?point|\bwap\b|wireless router/, 'access-point'],
  [/virtual machine|\bvm\b/, 'vm'],
  [/container host|docker|kubernetes/, 'container'],
  [/\bups\b|uninterruptible/, 'ups'],
  [/\bnas\b/, 'nas'],
  [/storage|disk array|\bsan\b|tape (?:array|library)|\bjbod\b/, 'storage'],
  [/switch|\bhub\b|\bbridge\b/, 'switch'],
  [/router|gateway/, 'router'],
  [/server|mainframe|\bhost\b/, 'server'],
  [/internet|\bcloud\b|\bwan\b/, 'cloud'],
  [/modem|\bcsu\b/, 'modem'],
  [/printer|plotter|copier|multi-?function|\bfax\b/, 'printer'],
  [/camera/, 'camera'],
  [/laptop|notebook/, 'laptop'],
  [/ip phone|telephone|\bphone\b/, 'ip-phone'],
  [/smart ?phone|cell(?:ular)? ?phone|tablet|\bpda\b|mobile/, 'mobile'],
  [/\bpc\b|workstation|desktop|terminal|\buser\b|computer|\blcd monitor\b|\bcrt monitor\b/, 'end-user'],
  [/\bsensor\b|\biot\b/, 'iot'],
  [/\brack\b|\bcabinet\b/, 'rack'],
];

export function typeFromMaster(name: string): DeviceType | undefined {
  const n = name.toLowerCase();
  if (/smart ?phone|cell/.test(n)) return 'mobile';
  for (const [re, type] of MASTER_TYPES) if (re.test(n)) return type;
  // Stencils named after a product: "Nexus 7000", "ASR 9010".
  const product = guessDeviceType('', name);
  return product === 'generic' ? undefined : product;
}

/** Drawing furniture that never is a device, whatever its text says. */
const FURNITURE = /title|legend|border|background|container|swimlane|call-?out|text box|\bnote\b|annotation/i;
const CONNECTOR = /connector|comm-?link|^line\b|\bcable\b|\bwire\b/i;

// ── Reading parts ───────────────────────────────────────────────────────────────────────

const KEEP_SECTIONS = new Set(['Property']);
/** Geometry, formatting and pictures are most of a drawing's bytes and none of our business. */
const skipPart = (name: string, attrs: Record<string, string>) =>
  (name === 'Section' && !KEEP_SECTIONS.has(attrs.N ?? '')) ||
  name === 'ForeignData' ||
  name === 'Icon' ||
  name === 'Trigger' ||
  name === 'RefBy';

const INLINE_MARKS = /<\/?(?:cp|pp|tp|fld)\b[^<>]*>/g;

function decodePart(bytes: Uint8Array): string {
  const utf16 = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);
  if (!utf16) return new TextDecoder('utf-8').decode(bytes);
  return new TextDecoder(bytes[0] === 0xff ? 'utf-16le' : 'utf-16be').decode(bytes);
}

/** "../masters/master1.xml" from "visio/pages/page1.xml", kept inside the archive. */
function resolvePart(base: string, target: string): string {
  const out = target.startsWith('/') ? [] : base.split('/').slice(0, -1);
  for (const part of target.split('/')) {
    if (part === '..') out.pop();
    else if (part && part !== '.') out.push(part);
  }
  return out.join('/');
}

const cellOf = (n: XmlNode | undefined, name: string): string | undefined =>
  n?.children.find((c) => c.name === 'Cell' && c.attrs.N === name)?.attrs.V;
function num(v: string | undefined): number | undefined {
  if (v === undefined || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) && Math.abs(n) < MAX_COORD ? n : undefined;
}

function tidy(s: string, max = MAX_IMPORT_NAME): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').replace(/[ \t]+/g, ' ').trim().slice(0, max);
}

/** All text of a <Text> element. Visio puts a line separator (U+2028) where a line was broken by hand. */
function textOf(shape: XmlNode): string {
  const t = child(shape, 'Text');
  return t ? tidy(t.text.replace(/\r\n?|[\u2028\u2029]/g, '\n'), 2_000) : '';
}

interface Master {
  name: string;
  w?: number;
  h?: number;
  oneD: boolean;
}

interface Raw {
  id: string;
  master: string;
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  data: Record<string, string>;
  oneD: boolean;
  begin?: { x: number; y: number };
  end?: { x: number; y: number };
  picture: boolean;
}

/** Shape data, by lower-cased label or row name with the punctuation dropped. */
function dataOf(shape: XmlNode): Record<string, string> {
  const out: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const row of childrenOf(childrenOf(shape, 'Section').find((s) => s.attrs.N === 'Property'), 'Row').slice(0, 200)) {
    const v = tidy(cellOf(row, 'Value') ?? '');
    if (!v) continue;
    for (const k of [row.attrs.N, cellOf(row, 'Label')]) {
      const key = (k ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
      if (key) out[key] ??= v;
    }
  }
  return out;
}

const pickData = (d: Record<string, string>, ...keys: string[]) => keys.map((k) => d[k]).find((v) => !!v);
const isAddress = (s: string) => isValidIp(s) || isValidIpWithPrefix(s);

export function readVisio(bytes: Uint8Array): VisioFile {
  try {
    return readParts(bytes);
  } catch (err) {
    if (err instanceof ZipError || err instanceof XmlError || err instanceof VisioError) {
      throw new VisioError(err.message);
    }
    throw new VisioError('The drawing could not be read.');
  }
}

function readParts(bytes: Uint8Array): VisioFile {
  // Compound File header: Visio 2010 and older, or a password-protected .vsdx.
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) {
    throw new VisioError(
      'This is an older .vsd drawing or a password-protected one. In Visio, save it as an unprotected .vsdx and import that.',
    );
  }
  const zip = openZip(bytes, VISIO_ZIP_LIMITS);
  const part = (name: string): XmlNode | undefined => {
    const b = zip.read(name);
    // Formatting marks and fields sit in the middle of a shape's text; drop the tags and
    // the words around them stay in order.
    return b ? parseXml(decodePart(b).replace(INLINE_MARKS, ''), XML, skipPart) : undefined;
  };
  const rels = (name: string): Map<string, string> => {
    const slash = name.lastIndexOf('/');
    const root = part(`${name.slice(0, slash)}/_rels/${name.slice(slash + 1)}.rels`);
    const out = new Map<string, string>();
    for (const r of childrenOf(root, 'Relationship')) {
      if (r.attrs.TargetMode === 'External' || !r.attrs.Id || !r.attrs.Target) continue;
      out.set(r.attrs.Id, resolvePart(name, r.attrs.Target));
    }
    return out;
  };
  const relOf = (n: XmlNode) => child(n, 'Rel')?.attrs['r:id'] ?? '';

  const index = part('visio/pages/pages.xml');
  if (!index) throw new VisioError('This file has no Visio pages in it.');

  const masters = new Map<string, Master>();
  const masterIndex = part('visio/masters/masters.xml');
  if (masterIndex) {
    const targets = rels('visio/masters/masters.xml');
    for (const m of childrenOf(masterIndex, 'Master').slice(0, 5_000)) {
      // A master's own size is what its instances inherit when they don't say.
      const file = targets.get(relOf(m));
      const body = file ? childrenOf(child(part(file), 'Shapes'), 'Shape')[0] : undefined;
      masters.set(m.attrs.ID ?? '', {
        name: tidy(m.attrs.NameU || m.attrs.Name || ''),
        w: num(cellOf(body, 'Width')),
        h: num(cellOf(body, 'Height')),
        oneD: cellOf(body, 'BeginX') !== undefined,
      });
    }
  }

  const warnings: string[] = [];
  const targets = rels('visio/pages/pages.xml');
  const pageNodes = childrenOf(index, 'Page');
  if (pageNodes.length > MAX_VISIO_PAGES) warnings.push(`Only the first ${MAX_VISIO_PAGES} pages were read.`);
  const pages: VisioPage[] = [];
  let cut = 0;
  for (const p of pageNodes.slice(0, MAX_VISIO_PAGES)) {
    const file = targets.get(relOf(p));
    const body = file ? part(file) : undefined;
    const name = tidy(p.attrs.Name || p.attrs.NameU || `Page ${pages.length + 1}`);
    if (!body) {
      warnings.push(`Page “${name}” is missing from the file.`);
      continue;
    }
    const { page, dropped } = readPage(body, masters, num(cellOf(child(p, 'PageSheet'), 'PageHeight')) ?? 0);
    cut += dropped;
    pages.push({ id: p.attrs.ID ?? String(pages.length), name, background: p.attrs.Background === '1', ...page });
  }
  if (cut > 0) warnings.push(`${cut.toLocaleString('en-US')} shapes were left out: the drawing is too large or grouped too deeply.`);
  if (!pages.length) throw new VisioError('This drawing has no pages NexMap can read.');
  return { pages, warnings };
}

// ── One page ────────────────────────────────────────────────────────────────────────────

function readPage(
  body: XmlNode,
  masters: Map<string, Master>,
  pageHeight: number,
): { page: Omit<VisioPage, 'id' | 'name' | 'background'>; dropped: number } {
  const raws: Raw[] = [];
  /** Any shape id, sub-shapes included → the shape it is drawn as part of. */
  const owner = new Map<string, string>();
  let dropped = 0;

  // Groups without a stencil are just things selected together: walk into them, turning
  // their children's coordinates into the page's. A stencil's own parts stay one shape.
  const todo: { node: XmlNode; ox: number; oy: number; depth: number }[] = childrenOf(child(body, 'Shapes'), 'Shape')
    .map((node) => ({ node, ox: 0, oy: 0, depth: 0 }))
    .reverse();
  while (todo.length) {
    const { node, ox, oy, depth } = todo.pop()!;
    if (raws.length >= MAX_VISIO_SHAPES || depth > MAX_GROUP_DEPTH) {
      dropped++;
      continue;
    }
    // Marked as deleted from its stencil's group.
    if (node.attrs.Del === '1') continue;
    const id = node.attrs.ID ?? '';
    const master = masters.get(node.attrs.Master ?? '');
    const w = Math.abs(num(cellOf(node, 'Width')) ?? master?.w ?? 1);
    const h = Math.abs(num(cellOf(node, 'Height')) ?? master?.h ?? 1);
    const pinX = num(cellOf(node, 'PinX')) ?? 0;
    const pinY = num(cellOf(node, 'PinY')) ?? 0;
    const locX = num(cellOf(node, 'LocPinX')) ?? w / 2;
    const locY = num(cellOf(node, 'LocPinY')) ?? h / 2;
    const left = ox + pinX - locX;
    const bottom = oy + pinY - locY;
    const kids = childrenOf(child(node, 'Shapes'), 'Shape');
    const text = textOf(node);
    const beginX = num(cellOf(node, 'BeginX'));
    const oneD = beginX !== undefined || !!master?.oneD;

    if (kids.length && !master && !oneD) {
      for (let i = kids.length - 1; i >= 0; i--) todo.push({ node: kids[i]!, ox: left, oy: bottom, depth: depth + 1 });
      if (!text) continue;
    }
    // Everything inside a stencil shape answers for the whole of it.
    const inner = master || oneD ? descendants(node) : [];
    for (const s of inner) if (s.attrs.ID) owner.set(s.attrs.ID, id);
    if (id) owner.set(id, id);
    const point = (x: string, y: string) => {
      const px = num(cellOf(node, x));
      const py = num(cellOf(node, y));
      return px === undefined || py === undefined ? undefined : { x: ox + px, y: pageHeight - (oy + py) };
    };
    raws.push({
      id,
      master: master?.name ?? '',
      text: text || inner.map(textOf).find((t) => !!t) || '',
      x: left + w / 2,
      y: pageHeight - (bottom + h / 2),
      w,
      h,
      data: dataOf(node),
      oneD,
      begin: point('BeginX', 'BeginY'),
      end: point('EndX', 'EndY'),
      picture: node.attrs.Type === 'Foreign',
    });
  }

  const byId = new Map(raws.map((r) => [r.id, r]));
  const glue = new Map<string, { begin?: string; end?: string }>();
  /** "Ethernet"-style shapes, and each device they reach. */
  const hubs: [string, string][] = [];
  for (const c of childrenOf(child(body, 'Connects'), 'Connect').slice(0, MAX_VISIO_SHAPES * 4)) {
    const from = owner.get(c.attrs.FromSheet ?? '');
    const to = owner.get(c.attrs.ToSheet ?? '');
    if (from === undefined || to === undefined || from === to) continue;
    const at = c.attrs.FromCell ?? '';
    const g = glue.get(from) ?? {};
    if (/^Begin/.test(at)) g.begin = to;
    else if (/^End/.test(at)) g.end = to;
    // The "Ethernet" and "Ring network" shapes reach out to devices with handles of their own.
    else hubs.push([from, to]);
    glue.set(from, g);
  }
  const hubIds = new Set(hubs.map(([h]) => h));
  const isLine = (r: Raw) => !hubIds.has(r.id) && (r.oneD || CONNECTOR.test(r.master));
  const linked = new Set<string>(hubIds);
  for (const [, to] of hubs) linked.add(to);
  for (const [from, g] of glue) {
    const line = byId.get(from);
    if (line && isLine(line)) for (const t of [g.begin, g.end]) if (t !== undefined) linked.add(t);
  }

  const typeOf = (r: Raw): { type: DeviceType; known: boolean } => {
    const m = r.master && !FURNITURE.test(r.master) ? typeFromMaster(r.master) : undefined;
    if (m) return { type: m, known: true };
    const line = r.text.split('\n')[0] ?? '';
    const guess = guessDeviceType(line);
    return { type: guess !== 'generic' ? guess : (typeFromMaster(line) ?? 'generic'), known: false };
  };

  const shapes: VisioShape[] = [];
  const devices: Raw[] = [];
  const others: Raw[] = [];
  for (const r of raws) {
    if (isLine(r)) continue;
    const known = !!r.master && !FURNITURE.test(r.master) && typeFromMaster(r.master) !== undefined;
    if (known || linked.has(r.id)) devices.push(r);
    else others.push(r);
  }
  for (const r of devices) shapes.push({ ...base(r), ...typeOf(r), kind: 'device' });

  let ignored = 0;
  const zones: Raw[] = [];
  for (const r of others) {
    const around = r.w * r.h > 1 && devices.some((d) => contains(r, d.x, d.y));
    if (around && !r.picture) zones.push(r);
    else if (r.text) shapes.push({ ...base(r), type: 'generic', known: false, kind: 'note' });
    else ignored++;
  }
  for (const r of zones) shapes.push({ ...base(r), type: 'generic', known: false, kind: 'zone' });

  // An unglued end that lies on a device was clearly meant for it.
  const deviceIds = new Set(devices.map((d) => d.id));
  const under = (p: { x: number; y: number } | undefined): string | undefined => {
    if (!p) return undefined;
    let best: Raw | undefined;
    for (const d of devices) if (contains(d, p.x, p.y, 0.06) && (!best || d.w * d.h < best.w * best.h)) best = d;
    return best?.id;
  };
  const links: VisioPage['links'] = hubs.map(([a, b]) => ({ a, b, text: '', loose: false }));
  let dangling = 0;
  for (const r of raws) {
    if (!isLine(r)) continue;
    const g = glue.get(r.id) ?? {};
    const ga = g.begin !== undefined && deviceIds.has(g.begin) ? g.begin : undefined;
    const gb = g.end !== undefined && deviceIds.has(g.end) ? g.end : undefined;
    const a = ga ?? under(r.begin);
    const b = gb ?? under(r.end);
    if (a === undefined || b === undefined || a === b) {
      if (a !== b || r.master) dangling++;
      else ignored++;
      continue;
    }
    links.push({ a, b, text: tidy(r.text.replace(/\n/g, ' ')), loose: ga === undefined || gb === undefined });
  }
  return { page: { shapes, links, dangling, ignored }, dropped };
}

/** Every shape inside `node`, without recursion (depth is already capped by the reader). */
function descendants(node: XmlNode): XmlNode[] {
  const out: XmlNode[] = [];
  const todo = childrenOf(child(node, 'Shapes'), 'Shape');
  for (let i = 0; i < todo.length && i < MAX_VISIO_SHAPES; i++) {
    out.push(todo[i]!);
    todo.push(...childrenOf(child(todo[i], 'Shapes'), 'Shape'));
  }
  return out;
}

function contains(r: { x: number; y: number; w: number; h: number }, x: number, y: number, slack = 0): boolean {
  return Math.abs(x - r.x) <= r.w / 2 + slack && Math.abs(y - r.y) <= r.h / 2 + slack;
}

function base(r: Raw): Omit<VisioShape, 'kind' | 'type' | 'known'> {
  const lines = r.text.split('\n').map((l) => l.trim()).filter(Boolean);
  const d = r.data;
  const data: VisioData = {
    managementIp: [pickData(d, 'ipaddress', 'managementip', 'ip'), ...lines].find((v) => !!v && isAddress(v)),
    vendor: pickData(d, 'manufacturer', 'vendor'),
    model: pickData(d, 'productnumber', 'model', 'modelnumber', 'partnumber'),
    serial: pickData(d, 'serialnumber', 'serial'),
    assetTag: pickData(d, 'assetnumber', 'assettag'),
    location: pickData(d, 'location', 'room', 'building'),
  };
  for (const k of Object.keys(data) as (keyof VisioData)[]) if (!data[k]) delete data[k];
  const named = lines.find((l) => !isAddress(l));
  const name = named ?? pickData(d, 'networkname', 'hostname', 'devicename') ?? lines[0] ?? '';
  return {
    id: r.id,
    master: r.master,
    name: name.slice(0, MAX_IMPORT_NAME),
    more: lines.filter((l) => l !== name && l !== data.managementIp).join('\n'),
    x: r.x,
    y: r.y,
    w: r.w,
    h: r.h,
    data,
  };
}

// ── Building ────────────────────────────────────────────────────────────────────────────

/** What to do with a stencil: a device type, 'auto' (its own guess) or 'skip'. */
export type StencilChoice = DeviceType | 'auto' | 'skip';

export interface VisioPlan {
  devices: Device[];
  links: Link[];
  objects: CanvasObject[];
  /** Links drawn to a device without being glued to it. */
  loose: number;
  dangling: number;
  cut: number;
}

export interface VisioOptions {
  pages: ReadonlySet<string>;
  stencils: Readonly<Record<string, StencilChoice>>;
  /** Bring in frames and free text as zones and notes. */
  notes: boolean;
  layerId: string;
  /** Top-left corner for the drawing, clear of what is already on the canvas. */
  origin: { x: number; y: number };
}

/** Icons are a fixed size on our canvas, so spacing, not the drawing's scale, decides. */
const ROOM = 120;

/** Pixels per inch that gives neighbouring devices room without scattering them. */
function scaleFor(shapes: VisioShape[]): number {
  const pts = shapes.filter((s) => s.kind === 'device').slice(0, 1_500);
  const near: number[] = [];
  for (const a of pts) {
    let best = Infinity;
    for (const b of pts) {
      if (a === b) continue;
      const d = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
      if (d > 0.05 && d < best) best = d;
    }
    if (best < Infinity) near.push(best);
  }
  if (!near.length) return 100;
  near.sort((a, b) => a - b);
  // The tightest tenth may overlap a little rather than blow up the whole drawing.
  return Math.min(320, Math.max(40, ROOM / near[Math.floor(near.length / 10)]!));
}

export function planVisio(file: VisioFile, o: VisioOptions): VisioPlan {
  const out: VisioPlan = { devices: [], links: [], objects: [], loose: 0, dangling: 0, cut: 0 };
  const pages = file.pages.filter((p) => o.pages.has(p.id));
  let left = o.origin.x;
  const px = (v: number) => Math.round(Math.max(-MAX_COORD, Math.min(MAX_COORD, v)));
  for (const page of pages) {
    const chosen = page.shapes.filter((s) => (s.kind === 'device' ? choice(o, s) !== 'skip' : o.notes));
    if (!chosen.length) continue;
    const scale = scaleFor(chosen);
    const minX = Math.min(...chosen.slice(0, 50_000).map((s) => s.x - s.w / 2));
    const minY = Math.min(...chosen.slice(0, 50_000).map((s) => s.y - s.h / 2));
    const top = o.origin.y + (pages.length > 1 ? 40 : 0);
    let right = left;
    if (pages.length > 1) {
      out.objects.push(createTextObject(px(left), px(o.origin.y), o.layerId, { blocks: paragraphBlocks(page.name), width: 240 }));
    }
    const ids = new Map<string, string>();
    for (const s of chosen) {
      const cx = left + (s.x - minX) * scale;
      const cy = top + (s.y - minY) * scale;
      const w = Math.max(24, s.w * scale);
      const h = Math.max(20, s.h * scale);
      right = Math.max(right, cx + w / 2);
      if (s.kind === 'device') {
        if (out.devices.length >= MAX_VISIO_DEVICES) {
          out.cut++;
          continue;
        }
        const pick = choice(o, s);
        const type = pick === 'auto' || pick === 'skip' ? s.type : pick;
        const { width, height } = DEFAULT_DEVICE_SIZE;
        const d = createDevice(type, px(cx - width / 2), px(cy - height / 2), o.layerId, {
          ...(s.name ? { name: s.name } : s.master && type === 'generic' ? { name: s.master } : {}),
          ...s.data,
          ...(s.more ? { notes: s.more } : {}),
        });
        ids.set(s.id, d.id);
        out.devices.push(d);
      } else if (out.objects.length >= MAX_NOTES) out.cut++;
      else if (s.kind === 'zone') {
        out.objects.push(
          createShapeObject(px(cx - w / 2), px(cy - h / 2), px(w), px(h), o.layerId, { label: s.name || undefined, z: -10 }),
        );
      } else {
        const text = [s.name, s.more].filter(Boolean).join('\n');
        out.objects.push(
          createTextObject(px(cx - w / 2), px(cy - h / 2), o.layerId, {
            blocks: text.split('\n').map((t) => paragraphBlocks(t)[0]!),
            width: px(Math.max(120, w)),
          }),
        );
      }
    }
    for (const l of page.links) {
      const a = ids.get(l.a);
      const b = ids.get(l.b);
      if (!a || !b) continue;
      if (l.loose) out.loose++;
      out.links.push(createLink(a, b, o.layerId, l.text ? { name: l.text } : {}));
    }
    out.dangling += page.dangling;
    left = right + 160;
  }
  return out;
}

/** Own keys only: a stencil may be called "constructor". */
const choice = (o: VisioOptions, s: VisioShape): StencilChoice =>
  (Object.hasOwn(o.stencils, s.master) ? o.stencils[s.master] : undefined) ?? 'auto';
