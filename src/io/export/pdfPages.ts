/**
 * How a diagram is laid out over PDF pages. Pure: pdf.ts draws what this plans.
 *
 *  - one:   everything on one page. Right until the names get too small to read.
 *  - sheets: at a readable size over as many pages as that takes, overlapping so every device
 *            is whole on at least one, with an index page showing which sheet is where.
 *  - areas: a page for each zone, or each site when no zones are drawn, plus an overview. Each
 *           page lists the connections that leave it and the page they continue on.
 */
import { isoProjectPx } from '@/canvas/iso';
import { ISO_TILE } from '@/canvas/isoFloor';
import { GRID_SIZE } from '@/canvas/viewport';
import { isParked } from '@/model/parked';
import { computeColourView, parseVlanList } from '@/model/colourBy';
import type { CanvasObject, Device, Link, NexMapDocument } from '@/model/types';

export type PdfPages = 'one' | 'sheets' | 'areas';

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
}

export interface Area {
  name: string;
  devices: Device[];
  links: Link[];
  objects: CanvasObject[];
  crossings: Crossing[];
}

type Scene = { devices: readonly Device[]; links: readonly Link[]; objects: readonly CanvasObject[] };

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/**
 * One area per labelled zone, else per site. Null when that says nothing: fewer than two.
 * A device in nested zones belongs to the innermost; whatever is in none comes last.
 */
export function planAreas(whole: Scene, doc: Pick<NexMapDocument, 'vlans' | 'subnets' | 'locations' | 'racks'>): Area[] | null {
  const scene = { ...whole, devices: whole.devices.filter((d) => !isParked(d)) };
  const zones = scene.objects
    .flatMap((o) => (o.kind === 'shape' && text(o.label) ? [o] : []))
    .sort((a, b) => a.width * a.height - b.width * b.height);
  const zoneOf = (d: Device) => {
    const [x, y] = [d.x + d.width / 2, d.y + d.height / 2];
    return zones.find((z) => x >= z.x && x <= z.x + z.width && y >= z.y && y <= z.y + z.height);
  };
  let keyOf = (d: Device): { key: string; name: string } | null => {
    const z = zoneOf(d);
    return z ? { key: z.id, name: text(z.label) } : null;
  };
  const distinct = () => new Set(scene.devices.map((d) => keyOf(d)?.key).filter(Boolean)).size;
  if (distinct() < 2) {
    const sites = computeColourView({ ...doc, devices: scene.devices, links: [] }, 'site').devices;
    keyOf = (d) => {
      const mark = sites.get(d.id);
      return mark?.marks[0] ? { key: mark.marks[0].key, name: mark.names } : null;
    };
    if (distinct() < 2) return null;
  }

  const areas = new Map<string, Area>();
  const areaOf = new Map<string, Area>();
  const rest: Area = { name: 'Everything else', devices: [], links: [], objects: [], crossings: [] };
  for (const d of scene.devices) {
    const k = keyOf(d);
    let area = rest;
    if (k) area = areas.get(k.key) ?? (areas.set(k.key, { name: k.name, devices: [], links: [], objects: [], crossings: [] }), areas.get(k.key)!);
    area.devices.push(d);
    areaOf.set(d.id, area);
  }
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const list = [...areas.values()].sort((a, b) => collator.compare(a.name, b.name));
  if (rest.devices.length) list.push(rest);
  // Two areas may share a name; a page reference must not be ambiguous.
  const used = new Map<string, number>();
  for (const a of list) {
    const n = (used.get(a.name) ?? 0) + 1;
    used.set(a.name, n);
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
    a.crossings.push({ from: s, to: t, about, page: b.name });
    b.crossings.push({ from: t, to: s, about, page: a.name });
  }
  for (const o of scene.objects) {
    // Zones, notes and pictures go with the area they lie on.
    const c = { x: o.x + o.width / 2, y: o.y + o.height / 2 };
    for (const a of list) {
      const x0 = Math.min(...a.devices.map((d) => d.x));
      const y0 = Math.min(...a.devices.map((d) => d.y));
      const x1 = Math.max(...a.devices.map((d) => d.x + d.width));
      const y1 = Math.max(...a.devices.map((d) => d.y + d.height));
      const own = o.kind === 'shape' && text(o.label) && areas.get(o.id) === a;
      const within = o.kind === 'text' && c.x >= x0 - 80 && c.x <= x1 + 80 && c.y >= y0 - 80 && c.y <= y1 + 80;
      if (own || within) {
        a.objects.push(o);
        break;
      }
    }
  }
  return list;
}

/** What suits this diagram: one page while its names can be read, else areas, else sheets. */
export function suggestPages(scene: { w: number; h: number }, page: { w: number; h: number }, areas: readonly Area[] | null): PdfPages {
  const pt = NAME_PX * Math.min(page.w / Math.max(1, scene.w), page.h / Math.max(1, scene.h));
  return pt >= SMALLEST_PT ? 'one' : areas ? 'areas' : 'sheets';
}
