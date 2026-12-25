/**
 * A handoff people can read: one overview, then one page for each site (building, floor, room,
 * zone or saved view), each with its title, a legend, and for every link that leaves it the page
 * it goes on on. Pure; `buildPagedPdf` prints what this plans, and the window previews it.
 *
 * Every device on the diagram is on exactly one of the detail pages, and gear that is only in
 * the racks is in a list at the end, so nothing can be missed without a word about it.
 */
import { GRID_SIZE } from '@/canvas/viewport';
import { deviceVisual } from '@/canvas/deviceVisuals';
import { isoProjectPx } from '@/canvas/iso';
import { ISO_TILE } from '@/canvas/isoFloor';
import { placeDevice, type SpriteData } from '@/canvas/sprites';
import { CARD_H, CARD_W, overviewLayout } from '@/lib/overviewLayout';
import { arrange } from '@/lib/siteLayout';
import { carriedVlans } from '@/canvas/linkArt';
import { defaultDeviceName } from '@/model/schema';
import { isParked } from '@/model/parked';
import { NO_SITE, SITE_LEVELS, frameOf, type SiteLevel } from '@/model/sites';
import type { Device, Link, NexMapDocument, Severity, Vlan } from '@/model/types';
import { vlanLooks } from '@/model/vlanLook';
import { escapeXml } from './escape';
import { MIN_LEGIBLE_PT, drawingArea, pageFit, type PageSize, type PageTag, type PdfPage } from './pdf';
import { areasBy, type Area, type SplitBy } from './pdfPages';

type Orientation = 'portrait' | 'landscape';
export interface HandoffScene {
  devices: Device[];
  links: Link[];
  objects: NexMapDocument['objects'];
  doc: Pick<NexMapDocument, 'vlans' | 'subnets' | 'locations' | 'racks' | 'views'>;
  issues?: readonly { severity: Severity; message: string; objectIds: readonly string[] }[];
}

export interface HandoffOptions {
  by: SplitBy;
  pageSize: PageSize;
  /** `best` turns each page the way its drawing is largest. */
  orientation: Orientation | 'best';
  /** Arrange a page anew, on paper only, where its names would print too small to read. */
  arrange: boolean;
  /** Pages to leave out, by key. */
  skip?: ReadonlySet<string>;
  iso?: boolean;
  sprites?: SpriteData;
  /** The drawing of these devices, links and notes, as every other export draws it. */
  draw: (part: Pick<Area, 'devices' | 'links' | 'objects'>) => string;
}

export interface HandoffPage extends PdfPage {
  /** 'overview', 'whole', 'racks 1', or the area's own key. */
  key: string;
  kind: 'overview' | 'detail' | 'racks' | 'whole';
  devices: number;
  /** Arranged anew for paper: the design itself is as it was. */
  arranged?: boolean;
  /** Left out by the person: listed, not printed. */
  skipped?: boolean;
}

/** The ways this design can be split, with how many pages each makes. */
export function waysToSplit(scene: HandoffScene): { by: SplitBy; label: string; areas: Area[] }[] {
  const out: { by: SplitBy; label: string; areas: Area[] }[] = [];
  const offer = (by: SplitBy, label: string) => {
    const areas = areasBy(scene, scene.doc, by);
    if (!areas) return;
    // A design with sites only has the same pages by building: offer them once.
    const same = (a: Area[]) => a.length === areas.length && a.every((x, i) => x.devices.length === areas[i]!.devices.length && x.devices[0]?.id === areas[i]!.devices[0]?.id);
    if (SITE_LEVELS.some((l) => l.key === by) && out.some((o) => o.by !== 'zones' && same(o.areas))) return;
    out.push({ by, label, areas });
  };
  offer('zones', 'zone');
  for (const l of SITE_LEVELS) offer(l.key, l.one.toLowerCase());
  offer('views', 'saved view');
  return out;
}

export const isSplit = (v: string): v is Exclude<SplitBy, 'zones'> => v === 'views' || SITE_LEVELS.some((l) => l.key === (v as SiteLevel));

const middle = (d: Device, iso: boolean) => {
  const c = { x: d.x + d.width / 2, y: d.y + d.height / 2 };
  return iso ? isoProjectPx(c.x, c.y, GRID_SIZE, ISO_TILE) : c;
};

const ways = (o: Orientation | 'best'): Orientation[] => (o === 'best' ? ['landscape', 'portrait'] : [o]);

/** The way a page prints largest. */
function turned(page: HandoffPage, opts: HandoffOptions): HandoffPage {
  const fits = ways(opts.orientation).map((orientation) => ({ orientation, ratio: pageFit({ ...page, orientation }, { pageSize: opts.pageSize, orientation }).ratio }));
  // Landscape unless the other way is clearly better: a stack that turns at every page is a nuisance.
  const best = fits.reduce((a, b) => (b.ratio > a.ratio * 1.08 ? b : a));
  return { ...page, orientation: best.orientation };
}

/** The devices of one page in rows that suit the paper, and the links between them straight. */
function forPaper(area: Area, opts: HandoffOptions): Pick<Area, 'devices' | 'links' | 'objects'>[] {
  const nodes = area.devices.map((d) => {
    const { box } = placeDevice(d, 'hero', d.x + d.width / 2, d.y + d.height / 2);
    // On paper a name stands under its device.
    const w = Math.max(box.w, d.name.length * 6.6 + 6);
    return { ...d, covers: { x: d.x + d.width / 2 - w / 2, y: box.y, width: w, height: box.h + 20 } };
  });
  const own = new Set(area.devices.map((d) => d.id));
  const links = area.links.map((l) => ({ ...l, waypoints: undefined }));
  const rooms = ways(opts.orientation).map((orientation) => drawingArea({ pageSize: opts.pageSize, orientation }));
  // Several widths. Cheap: it only moves boxes.
  const tried = [420, 560, 640, 720, 800, 900, 1000, 1100, 1250, 1400, 1800, 2400].map((max) => {
    const at = arrange(nodes, links, max, { hGap: 32, vGap: 74 });
    const devices = area.devices.map((d) => ({ ...d, ...at.get(d.id) }));
    const [x0, x1] = [Math.min(...devices.map((d) => d.x)), Math.max(...devices.map((d) => d.x + d.width))];
    const [y0, y1] = [Math.min(...devices.map((d) => d.y)), Math.max(...devices.map((d) => d.y + d.height))];
    return { devices, at, ratio: Math.max(...rooms.map((r) => Math.min(r.w / (x1 - x0 + 110), (r.h - 50) / (y1 - y0 + 110)))) };
  });
  tried.sort((a, b) => b.ratio - a.ratio);
  // The likeliest few, for the drawing itself to decide: labels and legends take room too.
  return tried.slice(0, 4).map(({ devices, at }) => {
    const bottom = Math.max(...devices.map((d) => d.y + d.height)) + 60;
    const left = Math.min(...devices.map((d) => d.x));
    let x = left;
    // Notes at a device go with it, the others in a row below. Zones say nothing about a new arrangement.
    const objects = area.objects.flatMap((o) => {
      if (o.kind !== 'text') return [];
      const to = o.anchor?.type === 'device' && own.has(o.anchor.id) ? o.anchor.id : null;
      if (to) {
        const was = area.devices.find((d) => d.id === to)!;
        const beside = { x: o.x + at.get(to)!.x - was.x, y: o.y + at.get(to)!.y - was.y, width: o.width, height: o.height };
        const free = devices.every((d) => beside.x > d.x + d.width + 8 || beside.x + beside.width < d.x - 8 || beside.y > d.y + d.height + 24 || beside.y + beside.height < d.y - 8);
        if (free) return [{ ...o, x: beside.x, y: beside.y }];
      }
      const note = { ...o, x, y: bottom };
      x += o.width + 30;
      return [note];
    });
    return { devices, links, objects };
  });
}

/** What the signs and colours of a page stand for. In points, as wide as the drawing. */
export function pageLegend(area: Pick<Area, 'devices' | 'links' | 'crossings'>, vlans: readonly Vlan[], width: number, sprites?: SpriteData): string {
  interface Item {
    w: number;
    draw: (x: number, y: number) => string;
  }
  const items: Item[] = [];
  const word = (text: string, x: number, y: number) => `<text x="${x}" y="${y + 3.4}" fill="#334155" font-size="9.5">${escapeXml(text)}</text>`;
  const wide = (text: string) => text.length * 5.1 + 16;
  const types = new Map<string, number>();
  for (const d of area.devices) types.set(d.type, (types.get(d.type) ?? 0) + 1);
  for (const [type, n] of types) {
    const known: unknown = defaultDeviceName(type as Device['type']);
    const text = `${typeof known === 'string' ? known : 'Device'} ${n}`;
    const uri = sprites?.get(type as Device['type']);
    const { accent } = deviceVisual(type as Device['type']);
    items.push({
      w: 24 + wide(text),
      draw: (x, y) =>
        (uri
          ? `<image href="${escapeXml(uri)}" x="${x}" y="${y - 9}" width="20" height="18"/>`
          : `<rect x="${x + 2}" y="${y - 7}" width="16" height="14" rx="3" fill="${accent}"/>`) + word(text, x + 24, y),
    });
  }
  const line = (text: string, color: string, dash = '') =>
    items.push({
      w: 30 + wide(text),
      draw: (x, y) => `<path d="M${x} ${y}h24" stroke="${color}" stroke-width="2.25"${dash ? ` stroke-dasharray="${dash}"` : ''}/>` + word(text, x + 30, y),
    });
  const looks = vlanLooks([...vlans], area.links);
  const used = new Set(area.links.flatMap((l) => carriedVlans(l, looks).ids));
  const listed = [...looks.values()].filter((v) => used.has(v.id));
  for (const v of listed.slice(0, 12)) line(`VLAN ${v.id}${v.name ? ` ${v.name}` : ''}`, v.color);
  if (listed.length > 12) line(`${listed.length - 12} more VLANs`, '#64748b');
  if (area.links.some((l) => carriedVlans(l, looks).ids.length !== 1)) line('Link', '#4a5a72');
  if (area.links.some((l) => l.style === 'dashed' || l.inferred)) line('Drawn dashed, or not confirmed', '#4a5a72', '6 4');
  if (area.crossings.length > 0) {
    const text = 'Link continues on that page';
    items.push({
      w: 32 + wide(text),
      draw: (x, y) =>
        `<rect x="${x}" y="${y - 7}" width="26" height="14" rx="7" fill="#1d4ed8"/><text x="${x + 13}" y="${y + 3.4}" fill="#fff" font-size="9" font-weight="700" text-anchor="middle">p. 2</text>` + word(text, x + 32, y),
    });
  }
  let [x, y] = [0, 12];
  const out: string[] = [];
  for (const i of items) {
    if (x > 0 && x + i.w > width) {
      x = 0;
      y += 20;
    }
    out.push(i.draw(x, y));
    x += i.w;
  }
  const h = y + 10;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${h}" viewBox="0 0 ${width} ${h}" font-family="sans-serif"><rect width="${width}" height="${h}" fill="#ffffff"/>${out.join('')}</svg>`;
}

const RANK: Record<Severity, number> = { info: 0, warn: 1, error: 2, critical: 3 };
const SEVERITY: Record<Severity, { word: string; ink: string }> = {
  info: { word: 'Note', ink: '#2f6bff' },
  warn: { word: 'Warning', ink: '#b45309' },
  error: { word: 'Error', ink: '#dc2626' },
  critical: { word: 'Critical', ink: '#a21d6f' },
};
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** Every page as one card, with the links between them. */
function overviewPage(areas: readonly Area[], scene: HandoffScene): Pick<HandoffPage, 'svg' | 'tags'> {
  // A finding about something that is left out of this file is not told here.
  const shown = new Set([...scene.devices, ...scene.links].map((e) => e.id));
  const areaOf = new Map(areas.flatMap((a) => [...a.devices, ...a.links].map((e): [string, Area] => [e.id, a])));
  const worst = new Map<Area, { severity: Severity; message: string }>();
  for (const i of scene.issues ?? []) {
    if (!i.objectIds.every((id) => shown.has(id))) continue;
    for (const a of new Set(i.objectIds.flatMap((id) => areaOf.get(id) ?? []))) {
      const w = worst.get(a);
      if (!w || RANK[i.severity] > RANK[w.severity]) worst.set(a, i);
    }
  }
  const byName = new Map(areas.map((a) => [a.name, a]));
  const cards = areas.map((a) => {
    const to = new Map<string, number>();
    for (const c of a.crossings) if (c.page && byName.has(c.page)) to.set(byName.get(c.page)!.key, (to.get(byName.get(c.page)!.key) ?? 0) + 1);
    return { key: a.key, links: [...to].map(([key, count]) => ({ key, count })) };
  });
  const plan = overviewLayout(cards);
  const pad = 14;
  const [W, H] = [plan.width + pad * 2, plan.height + pad * 2];
  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${-pad} ${-pad} ${W} ${H}" font-family="sans-serif">`,
    `<rect x="${-pad}" y="${-pad}" width="${W}" height="${H}" fill="#ffffff"/>`,
    ...plan.edges.map((e) => `<path d="${e.d}" fill="none" stroke="#64748b" stroke-width="${(1.2 + Math.min(4, e.count) * 0.6).toFixed(1)}"/>`),
    ...plan.edges
      .filter((e) => e.count > 1)
      .map((e) => `<rect x="${e.mid.x - 13}" y="${e.mid.y - 8}" width="26" height="16" rx="8" fill="#fff" stroke="#94a3b8"/><text x="${e.mid.x}" y="${e.mid.y + 4}" font-size="10.5" font-weight="700" fill="#334155" text-anchor="middle">${e.count}×</text>`),
  ];
  const tags: PageTag[] = [];
  for (const a of areas) {
    const p = plan.at.get(a.key)!;
    const w = worst.get(a);
    const row = (n: number, text: string, more = '') => `<text x="${p.x + 13}" y="${p.y + n}" font-size="11.5" fill="#475569"${more}>${text}</text>`;
    const links = a.crossings.length;
    out.push(
      `<rect x="${p.x}" y="${p.y}" width="${CARD_W}" height="${CARD_H}" rx="10" fill="#f8fafc" stroke="#94a3b8" stroke-width="1.2"${a.key === NO_SITE ? ' stroke-dasharray="5 4"' : ''}/>`,
      `<text x="${p.x + 13}" y="${p.y + 24}" font-size="14" font-weight="700" fill="#1c2733">${escapeXml(cut(a.name, 22))}</text>`,
      row(45, `${a.devices.length} device${a.devices.length === 1 ? '' : 's'}`),
      row(64, links ? `${links} link${links === 1 ? '' : 's'} to other pages` : 'No links to other pages'),
      row(85, w ? `<tspan font-weight="700" fill="${SEVERITY[w.severity].ink}">${SEVERITY[w.severity].word}</tspan> ${escapeXml(cut(w.message, 30 - SEVERITY[w.severity].word.length))}` : 'Nothing found'),
    );
    tags.push({ x: p.x + CARD_W - 44, y: p.y + 19, pages: [a.name] });
  }
  out.push('</svg>');
  return { svg: out.join(''), tags };
}

const ROWS = 30;
/** Gear that is in the racks and not on the diagram, as a list. */
function rackPages(devices: readonly Device[], doc: HandoffScene['doc']): Pick<HandoffPage, 'title' | 'svg' | 'devices'>[] {
  const racks = new Map(doc.racks.map((r) => [r.id, r.name]));
  const of = (d: Device) => racks.get(d.rackId ?? '') ?? 'In no rack';
  const sorted = [...devices].sort((a, b) => of(a).localeCompare(of(b), undefined, { numeric: true }) || (b.ru ?? 0) - (a.ru ?? 0));
  const cols = [0, 230, 380, 470, 620];
  const parts = Array.from({ length: Math.ceil(sorted.length / ROWS) }, (_, i) => sorted.slice(i * ROWS, (i + 1) * ROWS));
  return parts.map((part, i) => {
    const h = 26 + part.length * 15;
    const cells = (v: string[], y: number, more = '') => v.map((t, k) => `<text x="${cols[k]}" y="${y}"${more}>${escapeXml(cut(t, k === 0 ? 34 : 24))}</text>`).join('');
    return {
      title: parts.length > 1 ? `Only in the racks, part ${i + 1} of ${parts.length}` : 'Only in the racks',
      devices: part.length,
      svg:
        `<svg xmlns="http://www.w3.org/2000/svg" width="780" height="${h}" viewBox="0 0 780 ${h}" font-family="sans-serif" font-size="11" fill="#1c2733"><rect width="780" height="${h}" fill="#ffffff"/>` +
        cells(['Device', 'Rack', 'Position', 'Kind', 'Model'], 12, ' font-weight="700"') +
        `<path d="M0 19H780" stroke="#94a3b8"/>` +
        part.map((d, k) => cells([d.name || 'Unnamed', of(d), d.mount === 'rail' ? 'Side rail' : d.ru ? `U${d.ru}` : '', String(defaultDeviceName(d.type) ?? 'Device'), [d.vendor, d.model].filter(Boolean).join(' ')], 34 + k * 15)).join('') +
        '</svg>',
    };
  });
}

/** All pages, those left out included (`skipped`), in the order they print. */
export function planHandoff(scene: HandoffScene, opts: HandoffOptions): HandoffPage[] {
  const areas = areasBy(scene, scene.doc, opts.by);
  if (!areas) return [];
  const iso = !!opts.iso;
  const area = drawingArea({ pageSize: opts.pageSize, orientation: opts.orientation === 'portrait' ? 'portrait' : 'landscape' });
  const legendW = opts.orientation === 'best' ? drawingArea({ pageSize: opts.pageSize, orientation: 'portrait' }).w : area.w;
  const skip = opts.skip ?? new Set<string>();

  const detail = areas.map((a): HandoffPage => {
    const legend = pageLegend(a, scene.doc.vlans, legendW, opts.sprites);
    const make = (part: Pick<Area, 'devices' | 'links' | 'objects'>, arranged = false): HandoffPage => {
      const goesOn = new Map<string, Set<string>>();
      for (const c of a.crossings) if (c.page && c.device) (goesOn.get(c.device) ?? goesOn.set(c.device, new Set()).get(c.device)!).add(c.page);
      const tags = part.devices.flatMap((d): PageTag[] => {
        const pages = goesOn.get(d.id);
        if (!pages) return [];
        const m = middle(d, iso);
        const { box } = placeDevice(d, iso ? 'iso' : 'hero', m.x, m.y);
        return [{ x: box.x + box.w * 0.72, y: box.y + 2, pages: [...pages] }];
      });
      return turned(
        { key: a.key, kind: 'detail', title: a.name, svg: opts.draw(part), crossings: a.crossings, legend, tags, devices: a.devices.length, ...(arranged ? { arranged } : {}) },
        opts,
      );
    };
    const drawn = make(a);
    const pt = (p: HandoffPage) => pageFit(p, { pageSize: opts.pageSize, orientation: p.orientation! }).pt;
    if (!opts.arrange || pt(drawn) >= MIN_LEGIBLE_PT || a.devices.length < 2) return drawn;
    const anew = forPaper(a, opts).map((p) => make(p, true));
    const best = anew.sort((p, q) => pt(q) - pt(p))[0];
    return best && pt(best) > pt(drawn) * 1.1 ? best : drawn;
  });

  const drawnDevices = areas.reduce((n, a) => n + a.devices.length, 0);
  const parked = scene.devices.filter(isParked);
  const racks = rackPages(parked, scene.doc).map((p, i): HandoffPage => ({ ...p, key: `racks ${i + 1}`, kind: 'racks', orientation: 'landscape' }));
  const pages: HandoffPage[] = [
    turned({ key: 'overview', kind: 'overview', title: 'Overview', devices: drawnDevices, ...overviewPage(areas, scene) }, opts),
    ...detail,
    ...racks,
    turned({ key: 'whole', kind: 'whole', title: 'The whole diagram', picture: true, devices: drawnDevices, svg: opts.draw({ devices: scene.devices.filter((d) => !isParked(d)), links: scene.links, objects: scene.objects }) }, opts),
  ];
  return pages.map((p) => (skip.has(p.key) ? { ...p, skipped: true } : p));
}

/** Frames that tidying by site drew are the sites themselves: a page has no need of one. */
export const withoutFrames = (objects: NexMapDocument['objects']): NexMapDocument['objects'] => objects.filter((o) => frameOf(o) === null);

/** What somebody should know before printing: which pages can't be read, and what helps. */
export function readable(pages: readonly HandoffPage[], opts: Pick<HandoffOptions, 'pageSize' | 'arrange'>): { small: HandoffPage[]; advice: string | null } {
  const small = pages.filter((p) => !p.skipped && p.kind !== 'whole' && pageFit(p, { pageSize: opts.pageSize, orientation: p.orientation ?? 'landscape' }).pt < MIN_LEGIBLE_PT);
  if (small.length === 0) return { small, advice: null };
  const names = small.length > 3 ? `${small.length} pages` : small.map((p) => p.title).join(small.length === 2 ? ' and ' : ', ');
  const help = [!opts.arrange && 'let pages be arranged for paper', opts.pageSize !== 'a3' && 'choose A3', 'split by a smaller place, such as a room'].filter(Boolean);
  return { small, advice: `The text on ${names} prints smaller than ${MIN_LEGIBLE_PT} pt, too small to read. You can ${help.length > 1 ? `${help.slice(0, -1).join(', ')}, or ${help[help.length - 1]}` : help[0]}.` };
}

