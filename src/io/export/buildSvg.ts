/**
 * Build an SVG document from the model (spec Export — "export from the internal
 * model, not screenshot"). Pure string output so it's unit-testable and is the
 * shared source for SVG download AND the PNG/JPG/PDF raster paths.
 *
 * Security (DA-S1): we EMIT our own SVG from trusted model data — no user SVG is
 * echoed back — and we escape all text, so the output carries no scripts or
 * external references by construction. Object IDs are preserved for round-trip.
 */
import {
  alongFrom,
  connectorIconPoints,
  orthogonalIconPoints,
  pathD,
  deriveLinkStroke,
  pairKey,
  EXPORT_DEFAULT_STROKE,
  type StrokeHealth,
} from '@/canvas/connector';
import { deviceVisual } from '@/canvas/deviceVisuals';
import { placeDevice, type SpriteData, type SpritePlacement, type SpriteView } from '@/canvas/sprites';
import { BLUEPRINT, deviceIconBlueprintGroup } from '@/canvas/blueprintArt';
import { clampIconScale } from '@/canvas/nodeCard';
import { isoProjectPx, DEFAULT_TILE } from '@/canvas/iso';
import { calloutRowsOrPlaceholder, clampFontSize, rowAnchor } from '@/model/callout';
import { isSafeImageHref, safeColor } from '@/model/schema';
import {
  DEFAULT_LEADER,
  leaderDashArray,
  leaderGeometry,
  resolveLeaderTarget,
  type LeaderRect,
} from '@/model/leader';
import type { CanvasObject, Device, Link, TextObject } from '@/model/types';
import { scopeColourView, type ColourView } from '@/model/colourBy';
import { colourInk, legendBlock, linkBandSvg, linkHue, plateSvg } from './colourLegend';
import { escapeXml } from './escape';

export interface ExportSvgOptions {
  background: string | null; // null = transparent
  includeLabels: boolean;
  padding?: number;
  /** Text notes + shapes/zones to include (shapes render under devices). */
  objects?: CanvasObject[];
  /**
   * Device artwork as data URIs (`loadSpriteData`). Building is synchronous and pure, so
   * the caller loads it; without it devices are drawn as plain lettered tiles.
   */
  sprites?: SpriteData;
  /** Render the isometric projection, or the blueprint drafting sheet, instead of the flat scene. */
  projection?: 'flat' | 'iso' | 'blueprint';
  /** Blueprint only: the sheet's title block (project name). Absent = no title block. */
  title?: string;
  /** Blueprint only: the date lettered in the title block (YYYY-MM-DD). Passed in so the build stays pure. */
  date?: string;
  /** Topology-health context to tint risky links (SPOF/conflict). Null = no tint. */
  health?: StrokeHealth | null;
  /**
   * Opt-in "modern" export styling: soft dot-grid background, rounded zone cards
   * with drop shadows + accent headers, device chips + label pills, callout cards.
   * Off by default so plain exports + canvas parity are untouched.
   */
  modern?: boolean;
  /** "Colour by" view to draw, with its legend. Null = the plain diagram. */
  colour?: ColourView | null;
}

/** Font stack for the modern theme (space-free names — safe inside SVG attrs). */
const MODERN_FONT =
  'ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,Roboto,Helvetica,Arial,sans-serif';

/** Shared defs for the modern theme: a soft card shadow + a faint dot grid. */
const MODERN_DEFS =
  `<defs>` +
  `<filter id="nexmap-shadow" x="-30%" y="-30%" width="160%" height="170%">` +
  `<feDropShadow dx="0" dy="2" stdDeviation="3" flood-color="#0f172a" flood-opacity="0.10"/></filter>` +
  `<filter id="nexmap-zone-shadow" x="-10%" y="-10%" width="120%" height="125%">` +
  `<feDropShadow dx="0" dy="6" stdDeviation="14" flood-color="#1e293b" flood-opacity="0.10"/></filter>` +
  `<pattern id="nexmap-dots" width="26" height="26" patternUnits="userSpaceOnUse">` +
  `<circle cx="1.4" cy="1.4" r="1.4" fill="#dfe5ee"/></pattern>` +
  `</defs>`;

/** Lighten/darken helpers not needed — modern zones tint via fill-opacity. */
function modernZoneParts(o: {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  shape?: string;
  fill?: string;
  stroke?: string;
  label?: string;
}): string {
  const accent = safeColor(o.stroke, '#2563eb');
  const fill = safeColor(o.fill, '#eef2ff');
  const parts: string[] = [];
  if (o.shape === 'ellipse') {
    parts.push(
      `<ellipse data-id="${escapeXml(o.id)}" cx="${o.x + o.width / 2}" cy="${o.y + o.height / 2}" rx="${o.width / 2}" ry="${o.height / 2}" fill="${fill}" fill-opacity="0.6" stroke="${accent}" stroke-opacity="0.5" stroke-width="1.5" filter="url(#nexmap-zone-shadow)"/>`,
    );
  } else {
    parts.push(
      `<rect data-id="${escapeXml(o.id)}" x="${o.x}" y="${o.y}" width="${o.width}" height="${o.height}" rx="18" fill="${fill}" fill-opacity="0.6" stroke="${accent}" stroke-opacity="0.45" stroke-width="1.5" filter="url(#nexmap-zone-shadow)"/>`,
    );
  }
  if (o.label) {
    // Accent header: a soft pill + bold label in the zone's color.
    const tw = o.label.length * 8.4 + 24;
    parts.push(
      `<rect x="${o.x + 16}" y="${o.y + 14}" width="${tw.toFixed(0)}" height="26" rx="13" fill="#ffffff" fill-opacity="0.75"/>` +
        `<circle cx="${o.x + 30}" cy="${o.y + 27}" r="4" fill="${accent}"/>` +
        `<text x="${o.x + 42}" y="${o.y + 32}" fill="${accent}" font-size="13" font-weight="700" font-family="${MODERN_FONT}">${escapeXml(o.label)}</text>`,
    );
  }
  return parts.join('');
}

/** A modern device node: soft rounded chip behind the icon + a label pill. */
function modernDeviceLabel(name: string, cx: number, y: number): string {
  const w = name.length * 6.4 + 14;
  return (
    `<rect x="${(cx - w / 2).toFixed(1)}" y="${(y - 11).toFixed(1)}" width="${w.toFixed(1)}" height="17" rx="8" fill="#ffffff" fill-opacity="0.88" filter="url(#nexmap-shadow)"/>` +
    `<text x="${cx}" y="${(y + 1).toFixed(1)}" fill="#0f172a" font-size="11" font-weight="600" text-anchor="middle" font-family="${MODERN_FONT}">${escapeXml(name)}</text>`
  );
}

interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function bounds(
  boxes: { x: number; y: number; width: number; height: number }[],
  padding: number,
): Bounds | null {
  if (boxes.length === 0) return null;
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const b of boxes) {
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height + 16 /* label headroom */);
  }
  return {
    minX: minX - padding,
    minY: minY - padding,
    maxX: maxX + padding,
    maxY: maxY + padding,
  };
}

export { escapeXml };

/**
 * A finite number for an SVG attribute. Anything else — above all a STRING from a
 * hand-edited file, which could close the attribute and inject markup into the
 * exported file — becomes `fallback`. Optionally clamped to [min, max].
 */
export function svgNum(v: unknown, fallback = 0, min = -Infinity, max = Infinity): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.min(max, Math.max(min, v));
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const boxOk = (b: { x: unknown; y: unknown; width: unknown; height: unknown }) =>
  isNum(b.x) && isNum(b.y) && isNum(b.width) && isNum(b.height);
const safeBox = (b: { x: unknown; y: unknown; width: unknown; height: unknown }) => ({
  x: svgNum(b.x),
  y: svgNum(b.y),
  width: svgNum(b.width, 0, 0),
  height: svgNum(b.height, 0, 0),
});

/*
 * Defence in depth (the load path already repairs these): every model value the
 * builders interpolate RAW into markup is forced to a finite number here, once,
 * at the entry points — so no `${o.x}`-style interpolation below can carry a
 * string. A clean entity is returned as-is (no copy).
 */
function safeDevice(d: Device): Device {
  const scaleOk = d.iconScale === undefined || isNum(d.iconScale);
  if (boxOk(d) && scaleOk) return d;
  return { ...d, ...safeBox(d), iconScale: scaleOk ? d.iconScale : undefined };
}

function safeLink(l: Link): Link {
  const widthOk = l.width === undefined || isNum(l.width);
  const pts = l.waypoints;
  const ptsOk =
    pts === undefined || (Array.isArray(pts) && pts.every((p) => p && isNum(p.x) && isNum(p.y)));
  if (widthOk && ptsOk) return l;
  return {
    ...l,
    width: widthOk ? l.width : undefined,
    waypoints: Array.isArray(pts) ? pts.filter((p) => p && isNum(p.x) && isNum(p.y)) : undefined,
  };
}

/** A callout whose every interpolated number is finite (shared with the rack export). */
export function safeTextObject(o: TextObject): TextObject {
  const leader = o.leader;
  const leaderOk = leader === undefined || (leader !== null && isNum(leader.width));
  const a = o.anchor;
  const anchorOk = a == null || a.type !== 'point' || (isNum(a.x) && isNum(a.y));
  const fsOk = o.fontSize === undefined || clampFontSize(o.fontSize) === o.fontSize;
  if (boxOk(o) && leaderOk && anchorOk && fsOk) return o;
  return {
    ...o,
    ...safeBox(o),
    fontSize: o.fontSize === undefined ? undefined : clampFontSize(o.fontSize),
    leader: leaderOk ? leader : undefined,
    anchor: anchorOk ? a : null,
  };
}

/** Objects safe to draw: unsafe-source images are dropped, numbers are finite. */
function safeObjects(objects: CanvasObject[] | undefined): CanvasObject[] {
  const out: CanvasObject[] = [];
  for (const o of objects ?? []) {
    if (o.kind === 'image') {
      // Never write a non-embedded image source into an export: opening the file
      // would fetch it from the network.
      if (!isSafeImageHref(o.href)) continue;
      out.push(boxOk(o) ? o : { ...o, ...safeBox(o) });
    } else if (o.kind === 'text') {
      out.push(safeTextObject(o));
    } else {
      out.push(boxOk(o) ? o : { ...o, ...safeBox(o) });
    }
  }
  return out;
}

/**
 * Stroke attributes for a link in static export. Honors manual color/width + bandwidth
 * thickness + inferred/style dash (health auto-tint is live-only, omitted from exports).
 */
function countPairs(links: Link[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const l of links) {
    if (l.sourceId === l.targetId) continue;
    const k = pairKey(l);
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

function linkStrokeAttrs(
  l: Link,
  health: StrokeHealth | null,
  sole: boolean,
  defaultStroke: string = EXPORT_DEFAULT_STROKE,
  /** A "Colour by" view is on: the group's colour stands in for the link's own. */
  group?: { hue: string | undefined },
): string {
  const s = deriveLinkStroke(group ? { ...l, color: undefined } : l, health, sole);
  if (group) s.color ??= group.hue ?? null;
  const dash = s.dashed ? ' stroke-dasharray="6 4"' : '';
  return `stroke="${safeColor(s.color, defaultStroke)}" stroke-width="${svgNum(s.width, 1.5, 0)}"${dash}`;
}

/**
 * The link direction arrowhead, mirroring the canvas marker (Canvas.tsx
 * `#nexmap-arrow`) so exports carry the arrows the editor shows. The canvas
 * fills it with `var(--chrome-fg-muted)`; CSS vars can't survive to non-browser
 * export consumers, so it's resolved to a literal neutral slate here.
 */
const EXPORT_ARROW_FILL = '#6b7785';
const ARROW_MARKER_DEF =
  `<defs><marker id="nexmap-arrow" viewBox="0 0 10 10" refX="9" refY="5" ` +
  `markerWidth="7" markerHeight="7" orient="auto-start-reverse">` +
  `<path d="M0 0 L10 5 L0 10 z" fill="${EXPORT_ARROW_FILL}"/></marker></defs>`;

/**
 * Endpoint interface labels (e.g. "Gbe04") drawn ~22px in from each end of a link,
 * matching the live canvas (Canvas.tsx .ifaceLabel). `project` maps a flat scene
 * point to output space (identity for flat export, the iso projection otherwise).
 */
function ifaceLabelsSvg(
  l: Link,
  pts: { x: number; y: number }[],
  project: (p: { x: number; y: number }) => { x: number; y: number } = (p) => p,
  ink = { fill: '#64748b', halo: '#ffffff' },
): string {
  if (pts.length < 2) return '';
  const out: string[] = [];
  const label = (text: string, at: { x: number; y: number }) => {
    const p = project(at);
    out.push(
      `<text x="${p.x.toFixed(1)}" y="${p.y.toFixed(1)}" text-anchor="middle" ` +
        `font-family="monospace" font-size="8" fill="${ink.fill}" paint-order="stroke" ` +
        `stroke="${ink.halo}" stroke-width="2.5">${escapeXml(text)}</text>`,
    );
  };
  if (l.sourceInterface) label(l.sourceInterface, alongFrom(pts[0]!, pts[1]!, 22));
  if (l.targetInterface)
    label(l.targetInterface, alongFrom(pts[pts.length - 1]!, pts[pts.length - 2]!, 22));
  return out.join('');
}

/** marker-start/-end attrs for a link, matching the canvas default (arrow: 'end'). */
function linkArrowAttrs(l: Link): string {
  const arrow = l.arrow ?? 'end';
  const end = arrow === 'end' || arrow === 'both' ? ' marker-end="url(#nexmap-arrow)"' : '';
  const start = arrow === 'both' ? ' marker-start="url(#nexmap-arrow)"' : '';
  return end + start;
}

/**
 * Callout → stacked, escaped SVG text. Layout comes from the shared calloutRows()
 * so flat/iso export match the live canvas exactly. `boxX`/`boxY` are the box's
 * top-left; per-row padding + alignment are applied here.
 */
function textObjectSvg(o: TextObject, boxX: number, boxY: number, ink?: string): string {
  const fs = o.fontSize ?? 14;
  const fill = ink ?? safeColor(o.color, '#1c2733');
  const rows = calloutRowsOrPlaceholder(o.blocks, fs);
  let y = boxY;
  return rows
    .map((r) => {
      y += r.size * 1.25;
      const a = rowAnchor(r.align, boxX, o.width, 4);
      const rowFill = r.muted ? (ink ? BLUEPRINT.inkDim : '#64748b') : fill;
      const fam = r.mono ? ' font-family="monospace"' : '';
      const inner = r.runs
        .map((run) => {
          const w = run.bold ? ' font-weight="700"' : '';
          const st = run.italic ? ' font-style="italic"' : '';
          const rf = run.mono ? ' font-family="monospace"' : '';
          return w || st || rf
            ? `<tspan${w}${st}${rf}>${escapeXml(run.text)}</tspan>`
            : escapeXml(run.text);
        })
        .join('');
      return `<text x="${a.x}" y="${y}" text-anchor="${a.anchor}" font-size="${svgNum(r.size, 14, 0)}" font-weight="${svgNum(r.weight, 400)}" fill="${rowFill}"${fam}>${inner}</text>`;
    })
    .join('');
}

export function buildSvg(
  devices: Device[],
  links: Link[],
  opts: ExportSvgOptions,
): string {
  const d = devices.map(safeDevice);
  const l = links.map(safeLink);
  const o: ExportSvgOptions = {
    ...opts,
    objects: safeObjects(opts.objects),
    padding: svgNum(opts.padding, 40),
    colour: opts.colour ? scopeColourView(opts.colour, d, l) : null,
  };
  return o.projection === 'iso' ? buildSvgIso(d, l, o) : buildSvgFlat(d, l, o);
}

function buildSvgFlat(devices: Device[], links: Link[], opts: ExportSvgOptions): string {
  const padding = opts.padding ?? 40;
  // Rack-scoped callouts render on the rack elevation, not the flat diagram export.
  const objects = (opts.objects ?? []).filter((o) => !(o.kind === 'text' && o.rackScope));
  const bp = opts.projection === 'blueprint';
  const b = bounds([...devices, ...objects], padding) ?? {
    minX: 0,
    minY: 0,
    maxX: 400,
    maxY: 300,
  };
  // A blueprint sheet reserves a strip along the bottom for its title block, so
  // the block never sits on the drawing.
  if (bp && opts.title !== undefined) {
    b.maxY += TITLE_BLOCK.h + 16;
    b.maxX = Math.max(b.maxX, b.minX + TITLE_BLOCK.w + 32);
  }
  const colour = opts.colour ?? null;
  const ink = colourInk(bp);
  const legend = colour && legendBlock(colour, b.maxY - b.minY - padding, ink);
  const legendAt = { x: b.maxX - padding + PLATE_ROOM + (legend?.gap ?? 0), y: b.minY + padding };
  if (legend) {
    b.maxX = legendAt.x + legend.w + padding;
    b.maxY = Math.max(b.maxY, legendAt.y + legend.h + padding + (bp && opts.title !== undefined ? TITLE_BLOCK.h : 0));
  }
  const w = Math.max(1, b.maxX - b.minX);
  const h = Math.max(1, b.maxY - b.minY);
  const byId = new Map(devices.map((d) => [d.id, d]));
  const health = opts.health ?? null;
  const pairCount = countPairs(links);

  const modern = !bp && (opts.modern ?? false);
  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" ` +
      `viewBox="${b.minX} ${b.minY} ${w} ${h}" font-family="${modern ? MODERN_FONT : bp ? 'monospace' : 'sans-serif'}">`,
  );
  parts.push(bp ? BLUEPRINT_DEFS : ARROW_MARKER_DEF);
  if (modern) parts.push(MODERN_DEFS);
  if (!bp) parts.push(spriteDefs(opts.sprites));
  if (bp) {
    // The paper is the drawing: ink is pale, so a blueprint is never transparent.
    parts.push(blueprintSheet(b.minX, b.minY, w, h));
  } else if (opts.background) {
    parts.push(
      `<rect x="${b.minX}" y="${b.minY}" width="${w}" height="${h}" fill="${escapeXml(modern ? '#f8fafc' : opts.background)}"/>`,
    );
    if (modern)
      parts.push(
        `<rect x="${b.minX}" y="${b.minY}" width="${w}" height="${h}" fill="url(#nexmap-dots)"/>`,
      );
  }

  // Image underlays render at the very back.
  for (const o of objects) {
    if (o.kind !== 'image') continue;
    parts.push(
      `<image href="${escapeXml(o.href)}" x="${o.x}" y="${o.y}" width="${o.width}" height="${o.height}" opacity="${svgNum(o.opacity, 1, 0, 1)}" preserveAspectRatio="none"/>`,
    );
  }

  // Shapes/zones render under links/devices.
  for (const o of objects) {
    if (o.kind !== 'shape') continue;
    if (modern) {
      parts.push(modernZoneParts(o));
      continue;
    }
    // Blueprint zones are outlined areas — a user fill would paint over the sheet.
    const fill = bp ? 'none' : safeColor(o.fill, '#e8effb');
    const stroke = bp ? BLUEPRINT.inkDim : safeColor(o.stroke, '#2563eb');
    const pen = bp ? ' stroke-width="1.25" stroke-dasharray="6 3"' : ' stroke-width="1.5"';
    if (o.shape === 'ellipse') {
      parts.push(
        `<ellipse data-id="${escapeXml(o.id)}" cx="${o.x + o.width / 2}" cy="${o.y + o.height / 2}" rx="${o.width / 2}" ry="${o.height / 2}" fill="${fill}" stroke="${stroke}"${pen}/>`,
      );
    } else {
      parts.push(
        `<rect data-id="${escapeXml(o.id)}" x="${o.x}" y="${o.y}" width="${o.width}" height="${o.height}" rx="6" fill="${fill}" stroke="${stroke}"${pen}/>`,
      );
    }
    if (o.label)
      parts.push(
        `<text x="${o.x + 8}" y="${o.y + 16}" fill="${bp ? BLUEPRINT.inkDim : '#64748b'}" font-size="11">${escapeXml(bp ? o.label.toUpperCase() : o.label)}</text>`,
      );
  }

  // Links (under devices).
  const flatIfaceLabels: string[] = [];
  for (const l of links) {
    const a = byId.get(l.sourceId);
    const t = byId.get(l.targetId);
    if (!a || !t) continue;
    const pts =
      l.routing === 'orthogonal' && (l.waypoints?.length ?? 0) === 0
        ? orthogonalIconPoints(a, t)
        : connectorIconPoints(l, a, t);
    const tag = colour?.links.get(l.id);
    parts.push(linkBandSvg(tag, pathD(pts), ink));
    parts.push(
      `<path data-id="${escapeXml(l.id)}" d="${pathD(pts)}" fill="none" ${linkStrokeAttrs(l, health, (pairCount.get(pairKey(l)) ?? 0) === 1, bp ? BLUEPRINT_LINK : undefined, colour ? { hue: linkHue(tag, ink) } : undefined)}${linkArrowAttrs(l)} stroke-linecap="round" stroke-linejoin="round"/>`,
    );
    flatIfaceLabels.push(
      ifaceLabelsSvg(l, pts, undefined, bp ? { fill: BLUEPRINT.inkDim, halo: BLUEPRINT.paper } : undefined),
    );
  }

  // Devices.
  for (const d of devices) {
    parts.push(`<g data-id="${escapeXml(d.id)}" transform="translate(${d.x} ${d.y})">`);
    // Modern: a soft rounded chip behind the artwork so nodes read as cards.
    const iconSize =
      Math.max(22, Math.min(d.width * 0.72, d.height * 0.82)) * clampIconScale(d.iconScale);
    const art = deviceArt(d, 'hero', d.width / 2, d.height / 2, opts.sprites);
    if (modern) {
      const pad = 7;
      const { x, y, w: aw, h: ah } = art.box;
      parts.push(
        `<rect x="${(x - pad).toFixed(1)}" y="${(y - pad).toFixed(1)}" width="${(aw + pad * 2).toFixed(1)}" height="${(ah + pad * 2).toFixed(1)}" rx="12" fill="#ffffff" stroke="#e2e8f0" stroke-width="1" filter="url(#nexmap-shadow)"/>`,
      );
    }
    const plate = colour && plateSvg(colour.devices.get(d.id), art.box, ink);
    if (plate) parts.push(plate.svg);
    // The blueprint sheet traces the line set in ink; everything else gets the render.
    parts.push(
      bp ? deviceIconBlueprintGroup(d.type, d.width / 2, d.height / 2 - 1, iconSize) : art.svg,
    );
    if (opts.includeLabels) {
      const labelY = plate ? plate.bottom + 12 : bp ? d.height + 12 : art.bottom + 14;
      parts.push(
        modern
          ? modernDeviceLabel(d.name, d.width / 2, labelY)
          : bp
            ? `<text x="${d.width / 2}" y="${labelY}" fill="${BLUEPRINT.ink}" font-size="10" font-weight="600" letter-spacing="0.6" text-anchor="middle" paint-order="stroke" stroke="${BLUEPRINT.paper}" stroke-width="3">${escapeXml(d.name.toUpperCase())}</text>`
            : `<text x="${d.width / 2}" y="${labelY}" ${NAME_STYLE} stroke="${escapeXml(opts.background ?? '#ffffff')}">${escapeXml(d.name)}</text>`,
      );
    }
    parts.push(`</g>`);
  }

  // Endpoint interface labels ride on top of links + devices (canvas parity).
  parts.push(...flatIfaceLabels);

  // Callout leader lines (under the boxes). Same leaderGeometry() as the canvas,
  // so an exported leader lands exactly where the on-screen one does.
  const objById = new Map(objects.map((o) => [o.id, o]));
  const leaderLookup = (id: string): LeaderRect | null => {
    const d = byId.get(id);
    if (d) return { x: d.x, y: d.y, width: d.width, height: d.height };
    const o = objById.get(id);
    return o ? { x: o.x, y: o.y, width: o.width, height: o.height } : null;
  };
  for (const o of objects) {
    if (o.kind !== 'text' || !o.anchor) continue;
    const target = resolveLeaderTarget(o.anchor, leaderLookup);
    if (!target) continue;
    const g = leaderGeometry({ x: o.x, y: o.y, width: o.width, height: o.height }, target);
    if (!g) continue;
    const style = o.leader ?? DEFAULT_LEADER;
    const dash = leaderDashArray(style);
    parts.push(
      `<line data-leader-for="${escapeXml(o.id)}" x1="${g.x1}" y1="${g.y1}" x2="${g.x2}" y2="${g.y2}" ` +
        `stroke="${bp ? BLUEPRINT.inkDim : safeColor(style.color, DEFAULT_LEADER.color)}" stroke-width="${svgNum(style.width, DEFAULT_LEADER.width, 0)}" fill="none" stroke-linecap="round"` +
        `${dash ? ` stroke-dasharray="${dash}"` : ''}/>`,
    );
  }

  // Text notes render on top.
  for (const o of objects) {
    if (o.kind !== 'text') continue;
    if (modern) {
      const fs = o.fontSize ?? 14;
      const ch = calloutRowsOrPlaceholder(o.blocks, fs).reduce((s, r) => s + r.size * 1.25, 0);
      parts.push(
        `<rect x="${(o.x - 12).toFixed(1)}" y="${(o.y - 6).toFixed(1)}" width="${(o.width + 20).toFixed(1)}" height="${(ch + 18).toFixed(1)}" rx="12" fill="#ffffff" stroke="#e2e8f0" stroke-width="1" filter="url(#nexmap-zone-shadow)"/>`,
      );
    }
    parts.push(
      `<g data-id="${escapeXml(o.id)}">${textObjectSvg(o, o.x, o.y, bp ? BLUEPRINT.ink : undefined)}</g>`,
    );
  }

  if (bp && opts.title !== undefined) {
    parts.push(
      titleBlock(b.maxX - TITLE_BLOCK.w - 16, b.maxY - TITLE_BLOCK.h - 16, opts.title, opts.date, {
        devices: devices.length,
        links: links.length,
      }),
    );
  }

  if (legend) parts.push(legend.svg(legendAt.x, legendAt.y));
  parts.push(`</svg>`);
  return parts.join('');
}

/** How far plates and their labels can reach past a device, so a legend stays clear of them. */
const PLATE_ROOM = 24;

/** Device names sit where links leave the device, so they carry a halo of the background. */
const NAME_STYLE =
  'fill="#1c2733" font-size="11" font-weight="600" text-anchor="middle" stroke-width="4" stroke-linejoin="round" paint-order="stroke"';

/**
 * Embed each needed render once, however many devices use it: a 200-switch diagram carries
 * one switch picture, not 200.
 */
function spriteDefs(sprites: SpriteData | undefined): string {
  if (!sprites?.size) return '';
  const images = [...sprites].map(
    // The type is text from the file: an unknown one is drawn as the generic device.
    ([type, uri]) => `<image id="dev-${escapeXml(type)}" href="${escapeXml(uri)}" width="1" height="1"/>`,
  );
  return `<defs>${images.join('')}</defs>`;
}

function deviceArt(
  d: Device,
  view: SpriteView,
  cx: number,
  cy: number,
  sprites: SpriteData | undefined,
): { svg: string; bottom: number; box: SpritePlacement['box'] } {
  const p = placeDevice(d, view, cx, cy);
  const { x, y, w, h } = p.box;
  if (sprites?.has(d.type)) {
    return {
      svg: `<use href="#dev-${escapeXml(d.type)}" transform="translate(${p.x.toFixed(2)} ${p.y.toFixed(2)}) scale(${p.size.toFixed(2)})"/>`,
      bottom: y + h,
      box: p.box,
    };
  }
  const { accent, glyph } = deviceVisual(d.type);
  return {
    svg:
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${accent}"/>` +
      `<text x="${cx}" y="${y + h / 2 + 4}" fill="#fff" font-size="12" font-weight="700" text-anchor="middle">${glyph}</text>`,
    bottom: y + h,
    box: p.box,
  };
}

// ── Blueprint sheet ────────────────────────────────────────────────────────

/** Unhealthy links keep their amber/red on the sheet; healthy ones are ink. */
const BLUEPRINT_LINK = '#b9cfe6';

const BLUEPRINT_DEFS =
  `<defs><marker id="nexmap-arrow" viewBox="0 0 10 10" refX="9" refY="5" ` +
  `markerWidth="7" markerHeight="7" orient="auto-start-reverse">` +
  `<path d="M0 0 L10 5 L0 10 z" fill="${BLUEPRINT.ink}"/></marker>` +
  `<pattern id="nexmap-bp-minor" width="16" height="16" patternUnits="userSpaceOnUse">` +
  `<path d="M16 0H0V16" fill="none" stroke="${BLUEPRINT.gridMinor}" stroke-width="1"/></pattern>` +
  `<pattern id="nexmap-bp-major" width="80" height="80" patternUnits="userSpaceOnUse">` +
  `<path d="M80 0H0V80" fill="none" stroke="${BLUEPRINT.gridMajor}" stroke-width="1"/></pattern>` +
  `</defs>`;

/** Paper, drafting grid, and the ruled border a sheet is framed by. */
function blueprintSheet(x: number, y: number, w: number, h: number): string {
  const m = 8;
  return (
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${BLUEPRINT.paper}"/>` +
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#nexmap-bp-minor)"/>` +
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#nexmap-bp-major)"/>` +
    `<rect x="${x + m}" y="${y + m}" width="${Math.max(0, w - m * 2)}" height="${Math.max(0, h - m * 2)}" fill="none" stroke="${BLUEPRINT.inkDim}" stroke-width="1"/>`
  );
}

const TITLE_BLOCK = { w: 248, h: 64 };

/** The drawing's title block: what it is, how big, when — lettered in ink. */
function titleBlock(
  x: number,
  y: number,
  title: string,
  date: string | undefined,
  count: { devices: number; links: number },
): string {
  const { w, h } = TITLE_BLOCK;
  const row = h / 2;
  const name = title.trim() || 'Untitled';
  const clipped = name.length > 30 ? name.slice(0, 29) + '…' : name;
  const cell = (cx: number, cy: number, label: string, value: string) =>
    `<text x="${cx}" y="${cy + 10}" fill="${BLUEPRINT.inkDim}" font-size="7" letter-spacing="0.8">${label}</text>` +
    `<text x="${cx}" y="${cy + 23}" fill="${BLUEPRINT.ink}" font-size="10" font-weight="600">${escapeXml(value)}</text>`;
  return (
    `<g data-title-block="1">` +
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${BLUEPRINT.paper}" stroke="${BLUEPRINT.ink}" stroke-width="1"/>` +
    `<path d="M${x} ${y + row}H${x + w}M${x + 120} ${y + row}V${y + h}M${x + 184} ${y + row}V${y + h}" stroke="${BLUEPRINT.inkDim}" stroke-width="0.75" fill="none"/>` +
    cell(x + 8, y, 'NETWORK DIAGRAM', clipped.toUpperCase()) +
    cell(x + 8, y + row, 'DATE', date ?? '—') +
    cell(x + 128, y + row, 'SCALE', 'NTS') +
    cell(x + 192, y + row, 'NODES', String(count.devices)) +
    `<text x="${x + w - 8}" y="${y + 10}" fill="${BLUEPRINT.inkDim}" font-size="7" letter-spacing="0.8" text-anchor="end">NEXMAP</text>` +
    `<text x="${x + w - 8}" y="${y + 23}" fill="${BLUEPRINT.inkDim}" font-size="8" text-anchor="end">${count.links} LINKS</text>` +
    `</g>`
  );
}

const ISO_GRID = 16;
const ISO_DEPTH = 12;

/**
 * Isometric variant of {@link buildSvg} (Phase 9.6). Floor elements (images,
 * shapes, links) render inside one matrix group that shears flat coords onto the
 * iso plane; device tiles and all labels render UPRIGHT at projected coordinates
 * (outside the matrix group), so glyphs/text stay readable — matching the editor.
 */
function buildSvgIso(devices: Device[], links: Link[], opts: ExportSvgOptions): string {
  const padding = opts.padding ?? 40;
  const objects = (opts.objects ?? []).filter((o) => !(o.kind === 'text' && o.rackScope));
  const tile = DEFAULT_TILE;
  const P = (x: number, y: number) => isoProjectPx(x, y, ISO_GRID, tile);
  const a = tile.w / (2 * ISO_GRID);
  const b = tile.h / (2 * ISO_GRID);
  const matrix = `matrix(${a} ${b} ${-a} ${b} 0 0)`;
  const byId = new Map(devices.map((d) => [d.id, d]));

  // Projected bounds: project the four corners of every box and both link ends.
  const pts: { x: number; y: number }[] = [];
  const addBox = (x: number, y: number, w: number, h: number) => {
    pts.push(P(x, y), P(x + w, y), P(x, y + h), P(x + w, y + h));
  };
  for (const d of devices) addBox(d.x, d.y, d.width, d.height);
  for (const o of objects) addBox(o.x, o.y, o.width, o.height);
  for (const l of links) {
    const s = byId.get(l.sourceId);
    const t = byId.get(l.targetId);
    if (s) pts.push(P(s.x + s.width / 2, s.y + s.height / 2));
    if (t) pts.push(P(t.x + t.width / 2, t.y + t.height / 2));
  }
  if (pts.length === 0) pts.push({ x: 0, y: 0 }, { x: 400, y: 300 });
  const minX = Math.min(...pts.map((p) => p.x)) - padding;
  const minY = Math.min(...pts.map((p) => p.y)) - padding;
  let maxX = Math.max(...pts.map((p) => p.x)) + padding;
  // Extra headroom for tile depth + the label that sits below each tile.
  let maxY = Math.max(...pts.map((p) => p.y)) + padding + ISO_DEPTH + 16;
  const colour = opts.colour ?? null;
  const ink = colourInk(false);
  const legend = colour && legendBlock(colour, maxY - minY - padding, ink);
  const legendAt = { x: maxX - padding + PLATE_ROOM + (legend?.gap ?? 0), y: minY + padding };
  if (legend) {
    maxX = legendAt.x + legend.w + padding;
    maxY = Math.max(maxY, legendAt.y + legend.h + padding);
  }
  const w = Math.max(1, maxX - minX);
  const h = Math.max(1, maxY - minY);
  const health = opts.health ?? null;
  const pairCount = countPairs(links);

  const modern = opts.modern ?? false;
  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" ` +
      `viewBox="${minX} ${minY} ${w} ${h}" font-family="${modern ? MODERN_FONT : 'sans-serif'}">`,
  );
  parts.push(ARROW_MARKER_DEF, spriteDefs(opts.sprites));
  if (modern) parts.push(MODERN_DEFS);
  if (opts.background) {
    parts.push(
      `<rect x="${minX}" y="${minY}" width="${w}" height="${h}" fill="${escapeXml(modern ? '#f8fafc' : opts.background)}"/>`,
    );
    if (modern)
      parts.push(`<rect x="${minX}" y="${minY}" width="${w}" height="${h}" fill="url(#nexmap-dots)"/>`);
  }

  // --- Floor layer (sheared by the iso matrix): images, shapes, links. ---
  parts.push(`<g transform="${matrix}">`);
  for (const o of objects) {
    if (o.kind !== 'image') continue;
    parts.push(
      `<image href="${escapeXml(o.href)}" x="${o.x}" y="${o.y}" width="${o.width}" height="${o.height}" opacity="${svgNum(o.opacity, 1, 0, 1)}" preserveAspectRatio="none"/>`,
    );
  }
  for (const o of objects) {
    if (o.kind !== 'shape') continue;
    const fill = safeColor(o.fill, '#e8effb');
    const stroke = safeColor(o.stroke, '#2563eb');
    if (o.shape === 'ellipse') {
      parts.push(
        `<ellipse cx="${o.x + o.width / 2}" cy="${o.y + o.height / 2}" rx="${o.width / 2}" ry="${o.height / 2}" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`,
      );
    } else {
      parts.push(
        `<rect x="${o.x}" y="${o.y}" width="${o.width}" height="${o.height}" rx="6" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`,
      );
    }
  }
  const isoIfaceLabels: string[] = [];
  for (const l of links) {
    const s = byId.get(l.sourceId);
    const t = byId.get(l.targetId);
    if (!s || !t) continue;
    const pts =
      l.routing === 'orthogonal' && (l.waypoints?.length ?? 0) === 0
        ? orthogonalIconPoints(s, t)
        : connectorIconPoints(l, s, t);
    const tag = colour?.links.get(l.id);
    parts.push(linkBandSvg(tag, pathD(pts), ink));
    parts.push(
      `<path d="${pathD(pts)}" fill="none" ${linkStrokeAttrs(l, health, (pairCount.get(pairKey(l)) ?? 0) === 1, undefined, colour ? { hue: linkHue(tag, ink) } : undefined)}${linkArrowAttrs(l)} stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`,
    );
    // Labels project upright (via P), drawn after the matrix group closes.
    isoIfaceLabels.push(ifaceLabelsSvg(l, pts, (p) => P(p.x, p.y)));
  }
  // Callout leaders — flat-scene lines inside the iso matrix group, so they project
  // with every other scene element (W5). Boxes render upright afterward.
  const isoObjById = new Map(objects.map((o) => [o.id, o]));
  const isoLeaderLookup = (id: string): LeaderRect | null => {
    const d = byId.get(id);
    if (d) return { x: d.x, y: d.y, width: d.width, height: d.height };
    const o = isoObjById.get(id);
    return o ? { x: o.x, y: o.y, width: o.width, height: o.height } : null;
  };
  for (const o of objects) {
    if (o.kind !== 'text' || !o.anchor) continue;
    const target = resolveLeaderTarget(o.anchor, isoLeaderLookup);
    if (!target) continue;
    const g = leaderGeometry({ x: o.x, y: o.y, width: o.width, height: o.height }, target);
    if (!g) continue;
    const style = o.leader ?? DEFAULT_LEADER;
    const dash = leaderDashArray(style);
    parts.push(
      `<line data-leader-for="${escapeXml(o.id)}" x1="${g.x1}" y1="${g.y1}" x2="${g.x2}" y2="${g.y2}" ` +
        `stroke="${safeColor(style.color, DEFAULT_LEADER.color)}" stroke-width="${svgNum(style.width, DEFAULT_LEADER.width, 0)}" fill="none" stroke-linecap="round" vector-effect="non-scaling-stroke"` +
        `${dash ? ` stroke-dasharray="${dash}"` : ''}/>`,
    );
  }
  parts.push(`</g>`);

  // --- Upright shape labels (at projected anchors). ---
  for (const o of objects) {
    if (o.kind !== 'shape' || !o.label) continue;
    if (modern) {
      // Header pill + colored dot + bold accent label, anchored at the plane's
      // top-left corner (projected) so it reads clearly over the tinted plane.
      const accent = safeColor(o.stroke, '#2563eb');
      const p = P(o.x, o.y);
      const tw = o.label.length * 7.2 + 34;
      parts.push(
        `<g transform="translate(${p.x.toFixed(1)},${(p.y + 4).toFixed(1)})">` +
          `<rect x="6" y="0" width="${tw.toFixed(1)}" height="24" rx="12" fill="#ffffff" fill-opacity="0.82" stroke="${accent}" stroke-opacity="0.35" stroke-width="1" filter="url(#nexmap-shadow)"/>` +
          `<circle cx="20" cy="12" r="4" fill="${accent}"/>` +
          `<text x="30" y="16" fill="${accent}" font-size="12" font-weight="700" font-family="${MODERN_FONT}">${escapeXml(o.label)}</text>` +
          `</g>`,
      );
    } else {
      const p = P(o.x + 8, o.y + 16);
      parts.push(
        `<text x="${p.x}" y="${p.y}" fill="#64748b" font-size="11">${escapeXml(o.label)}</text>`,
      );
    }
  }

  // Endpoint interface labels — upright, on top (canvas parity).
  parts.push(...isoIfaceLabels);

  // --- Device tiles (upright, painter's order by x+y). ---
  const sorted = [...devices].sort((d1, d2) => d1.x + d1.y - (d2.x + d2.y));
  for (const d of sorted) {
    const c = P(d.x + d.width / 2, d.y + d.height / 2);
    const art = deviceArt(d, 'iso', c.x, c.y, opts.sprites);
    const plate = colour && plateSvg(colour.devices.get(d.id), art.box, ink, c);
    if (plate) parts.push(plate.svg);
    parts.push(art.svg);
    const labelY = plate ? plate.bottom + 12 : art.bottom + 14;
    if (opts.includeLabels) {
      parts.push(
        modern
          ? modernDeviceLabel(d.name, c.x, labelY)
          : `<text x="${c.x}" y="${labelY}" ${NAME_STYLE} stroke="${escapeXml(opts.background ?? '#ffffff')}">${escapeXml(d.name)}</text>`,
      );
    }
  }

  // --- Text notes (upright, projected). ---
  for (const o of objects) {
    if (o.kind !== 'text') continue;
    const p = P(o.x, o.y);
    if (modern) {
      const fs = o.fontSize ?? 14;
      const ch = calloutRowsOrPlaceholder(o.blocks, fs).reduce((s, r) => s + r.size * 1.25, 0);
      parts.push(
        `<rect x="${(p.x - 12).toFixed(1)}" y="${(p.y - 6).toFixed(1)}" width="${(o.width + 20).toFixed(1)}" height="${(ch + 18).toFixed(1)}" rx="12" fill="#ffffff" stroke="#e2e8f0" stroke-width="1" filter="url(#nexmap-zone-shadow)"/>`,
      );
    }
    parts.push(textObjectSvg(o, p.x, p.y));
  }
  if (legend) parts.push(legend.svg(legendAt.x, legendAt.y));

  parts.push(`</svg>`);
  return parts.join('');
}
