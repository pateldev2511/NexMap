/**
 * How a diagram is laid out over PDF pages. Pure: pdf.ts draws what this plans.
 *
 *  - one:   everything on one page. Right until the names get too small to read.
 *  - sheets: at a readable size over as many pages as that takes, overlapping so every device
 *            is whole on at least one, with an index page showing which sheet is where.
 *  - the rest: a page for each zone, site, building, floor, room or saved view, plus an
 *           overview (see handoff.ts). Each page lists the connections that leave it and the
 *           page they continue on.
 */
import { isoProjectPx } from '@/canvas/iso';
import { ISO_TILE } from '@/canvas/isoFloor';
import { GRID_SIZE } from '@/canvas/viewport';
import { isParked } from '@/model/parked';
import { parseVlanList } from '@/model/colourBy';
import { frameOf, levelInfo, objectsWith, sitesOf, type SiteLevel } from '@/model/sites';
import { belongs } from '@/model/topologyRole';
import type { CanvasObject, Device, Link, NexMapDocument, View } from '@/model/types';

/** `areas` are the zones somebody drew. */
export type PdfPages = 'one' | 'sheets' | 'areas' | 'views' | SiteLevel;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Sheet extends Box {
  /** "B2": column letter, row number. */
  name: string;
}

/** Device-name size in the drawing, and the printed size worth aiming for (points). */
const NAME_PX = 11;
export const GOOD_PT = 8;
const SMALLEST_PT = 6;
/** Enough for a device with its name and labels to be whole on one of two neighbours. */
const OVERLAP = 130;
const MAX_SHEETS = 80;

const letter = (i: number): string => (i < 26 ? '' : letter(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));

/** Cut `scene` into page-sized sheets, leaving out those with no device on them. */
export function planSheets(scene: Box, page: { w: number; h: number }, points: readonly { x: number; y: number }[]): { sheets: Sheet[]; ratio: number } {
  const at = (pt: number) => {
    const ratio = pt / NAME_PX;
    const [w, h] = [page.w / ratio, page.h / ratio];
    const count = (total: number, size: number) => (total <= size ? 1 : Math.ceil((total - OVERLAP) / Math.max(1, size - OVERLAP)));
    const [cols, rows] = [count(scene.w, w), count(scene.h, h)];
    // Spread the slack instead of leaving a sliver on the last page.
    const step = (total: number, size: number, n: number) => (n === 1 ? 0 : (total - size) / (n - 1));
    const [sx, sy] = [step(scene.w, w, cols), step(scene.h, h, rows)];
    const start = (from: number, total: number, size: number, n: number) => (n === 1 ? from - (size - total) / 2 : from);
    const [x0, y0] = [start(scene.x, scene.w, w, cols), start(scene.y, scene.h, h, rows)];
    const sheets: Sheet[] = [];
    if (cols * rows > 20_000) return { sheets, ratio, many: true };
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const s = { x: x0 + c * sx, y: y0 + r * sy, w, h, name: `${letter(c)}${r + 1}` };
        if (points.some((p) => p.x >= s.x && p.x <= s.x + w && p.y >= s.y && p.y <= s.y + h)) sheets.push(s);
      }
    return { sheets, ratio, many: sheets.length > MAX_SHEETS };
  };
  for (const pt of [GOOD_PT, 7, SMALLEST_PT, 5, 4, 3, 2, 1]) {
    const plan = at(pt);
    if (!plan.many) return { sheets: plan.sheets, ratio: plan.ratio };
  }
  return { sheets: [], ratio: 1 };
}

/** Where a device is drawn. */
export function drawnAt(d: Device, iso: boolean): { x: number; y: number } {
  const c = { x: d.x + d.width / 2, y: d.y + d.height / 2 };
  return iso ? isoProjectPx(c.x, c.y, GRID_SIZE, ISO_TILE) : c;
}

export interface Crossing {
  from: string;
  to: string;
  /** "10G, VLAN 10, 20" */
  about: string;
  /** Where the other end is; absent when it isn't in this export at all. */
  page?: string;
  /** The device on this page it leaves from. */
  device?: string;
}

export interface Area {
  /** A zone's or place's own id; '' for what is in none. */
  key: string;
  name: string;
  devices: Device[];
  links: Link[];
  objects: CanvasObject[];
  crossings: Crossing[];
}

type Scene = { devices: readonly Device[]; links: readonly Link[]; objects: readonly CanvasObject[] };

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Which part each device belongs to; null for what is in none. */
type KeyOf = (d: Device) => { key: string; name: string } | null;
type AreaDoc = Pick<NexMapDocument, 'vlans' | 'subnets' | 'locations' | 'racks'>;

/** By the zones somebody drew. A device in nested zones belongs to the innermost. */
function byZone(scene: Scene): KeyOf {
  const zones = scene.objects
    // The frames that tidying by site draws are the sites, which are offered by themselves.
    .flatMap((o) => (o.kind === 'shape' && text(o.label) && frameOf(o) === null ? [o] : []))
    .sort((a, b) => a.width * a.height - b.width * b.height);
  return (d) => {
    const [x, y] = [d.x + d.width / 2, d.y + d.height / 2];
    const z = zones.find((o) => x >= o.x && x <= o.x + o.width && y >= o.y && y <= o.y + o.height);
    return z ? { key: z.id, name: text(z.label) } : null;
  };
}

function bySite(devices: readonly Device[], doc: AreaDoc, level: SiteLevel): KeyOf {
  const { sites, siteOf } = sitesOf({ devices: [...devices], racks: doc.racks, locations: doc.locations }, level);
  const names = new Map(sites.map((s) => [s.key, s.name]));
  return (d) => {
    const key = siteOf.get(d.id);
    return key ? { key, name: names.get(key)! } : null;
  };
}

/** By the saved views, in their order: a device is on the page of the first view that shows it. */
function byView(views: readonly View[]): KeyOf {
  const seen = views.map((v) => ({ v, hidden: new Set(v.hiddenLayers) }));
  return (d) => {
    const at = seen.find(({ v, hidden }) => !hidden.has(d.layerId) && !(v.hideRackOnly && belongs(d) === 'rack'));
    return at ? { key: `view:${at.v.id}`, name: text(at.v.name) || 'Unnamed view' } : null;
  };
}

/**
 * One area per labelled zone, else per site. Null when that says nothing: fewer than two.
 * Whatever is in none comes last.
 */
export function planAreas(whole: Scene, doc: AreaDoc): Area[] | null {
  return areasBy(whole, doc, 'zones') ?? areasBy(whole, doc, 'site');
}

export type SplitBy = 'zones' | 'views' | SiteLevel;

/** The drawing in parts, every device in exactly one. Null when there would be fewer than two. */
export function areasBy(whole: Scene, doc: AreaDoc & Partial<Pick<NexMapDocument, 'views'>>, by: SplitBy): Area[] | null {
  const scene = { ...whole, devices: whole.devices.filter((d) => !isParked(d)) };
  const keyOf = by === 'zones' ? byZone(scene) : by === 'views' ? byView(doc.views ?? []) : bySite(scene.devices, doc, by);

  const areas = new Map<string, Area>();
  const areaOf = new Map<string, Area>();
  const make = (key: string, name: string): Area => ({ key, name, devices: [], links: [], objects: [], crossings: [] });
  const rest = make('', by === 'zones' ? 'Everything else' : by === 'views' ? 'In no view' : levelInfo(by).none);
  for (const d of scene.devices) {
    const k = keyOf(d);
    const area = k ? (areas.get(k.key) ?? areas.set(k.key, make(k.key, k.name)).get(k.key)!) : rest;
    area.devices.push(d);
    areaOf.set(d.id, area);
  }
  if (areas.size < 2 && !(by === 'views' && areas.size + Number(rest.devices.length > 0) > 1)) return null;
  const list = [...areas.values()];
  // Views come in the order somebody gave them.
  if (by !== 'views') list.sort((a, b) => collator.compare(a.name, b.name));
  if (rest.devices.length) list.push(rest);
  // Two areas may share a name; a page reference must not be ambiguous.
  const used = new Map<string, number>([['overview', 1]]);
  for (const a of list) {
    const n = (used.get(a.name.toLowerCase()) ?? 0) + 1;
    used.set(a.name.toLowerCase(), n);
    if (n > 1) a.name = `${a.name} (${n})`;
  }

  const byId = new Map(scene.devices.map((d) => [d.id, d]));
  for (const l of scene.links) {
    const [a, b] = [areaOf.get(l.sourceId), areaOf.get(l.targetId)];
    if (!a || !b) continue;
    if (a === b) {
      a.links.push(l);
      continue;
    }
    const end = (id: string, port: unknown) => [byId.get(id)!.name, text(port)].filter(Boolean).join(' ');
    const [s, t] = [end(l.sourceId, l.sourceInterface), end(l.targetId, l.targetInterface)];
    const vlans = parseVlanList(typeof l.vlan === 'string' ? l.vlan : undefined);
    const about = [text(l.name), text(l.bandwidth), vlans.length ? `VLAN ${vlans.slice(0, 8).join(', ')}${vlans.length > 8 ? '…' : ''}` : ''].filter(Boolean).join(', ');
    a.crossings.push({ from: s, to: t, about, page: b.name, device: l.sourceId });
    b.crossings.push({ from: t, to: s, about, page: a.name, device: l.targetId });
  }
  // Zones, notes and pictures go with the area they lie on, once.
  const placed = new Set<string>();
  for (const a of list)
    for (const o of objectsWith(a.devices, scene.objects, a.key)) {
      if (placed.has(o.id) || o.kind === 'image') continue;
      // A zone with devices of other areas in it would frame an empty space here.
      if (o.kind === 'shape' && o.id !== a.key && frameOf(o) === null && scene.devices.some((d) => areaOf.get(d.id) !== a && inside(o, d))) continue;
      placed.add(o.id);
      a.objects.push(o);
    }
  return list;
}

const inside = (z: { x: number; y: number; width: number; height: number }, d: Device) => {
  const [x, y] = [d.x + d.width / 2, d.y + d.height / 2];
  return x >= z.x && x <= z.x + z.width && y >= z.y && y <= z.y + z.height;
};

/** What suits this diagram: one page while its names can be read, else areas, else sheets. */
export function suggestPages(scene: { w: number; h: number }, page: { w: number; h: number }, areas: readonly Area[] | null): PdfPages {
  const pt = NAME_PX * Math.min(page.w / Math.max(1, scene.w), page.h / Math.max(1, scene.h));
  return pt >= SMALLEST_PT ? 'one' : areas ? 'areas' : 'sheets';
}
