/**
 * Pure rack-elevation SVG builder for EXPORT (schema v3).
 *
 * Eng-review A2: this is the export-side renderer. It emits LITERAL hex colors and
 * integer width/height (no CSS var(), no foreignObject, no CSS classes) so the string
 * rasterizes correctly out of document context via the existing rasterize()/
 * buildPagedPdf(). The live editor shares only the LAYOUT math (rackLayout.ts), never
 * this markup. Every user string is run through escapeXml.
 */
import type { Device, Location, Rack, RackCable, RackCableEnd, TextObject } from '@/model/types';
import { safeColor } from '@/model/schema';
import { escapeXml, safeTextObject, svgNum } from '@/io/export/buildSvg';
import { csvQuoted } from '@/lib/csv';
import { portPath } from '@/model/location';
import { calloutRowsOrPlaceholder, rowAnchor } from '@/model/callout';
import { DEFAULT_LEADER, leaderDashArray, leaderGeometry, type LeaderRect } from '@/model/leader';
import {
  AREA_TOP,
  bayOrigin,
  rowLayout,
  deviceRect,
  FLOOR_H,
  uLabelCenterY,
  BAY_W,
  U_PX,
  type Rect,
  type RackPlacement,
} from './rackLayout';
import { areaFacts, factLines, farLabel, groupRuns, rackAreas, runsOut, type AreaIndex, type RackArea } from './areas';
import { exitPath, pastSide, roomParts, sleevePart, throughAt, throughPath, throughRing, type RoomPaint } from './roomArt';
import { rackBudget } from './rackBudget';
import { isBracket, isOnWall, rackBuild, showsRear, standing } from './wall';
import { bracketParts, bracketView } from './bracketArt';
import { isFullDepth, slotOf, orderRacks, topU } from './rackModel';
import { cableFacts, cableModules, cableWords, CABLE_FAMILIES, FAMILIES, type CableFamily } from '@/model/cableKind';
import { cableColorName } from './cableColors';
import { deviceFaceParts, deviceOppositeFaceParts, devicePortLayout, rackShellParts, RACK_ART_DEFS } from './rackDeviceArt';
import { cablePath } from './cablePath';
import { cablePlug, cableRun, cableSign, cableSwatch, cableViews, SIGNS_UP_TO, type CableView } from './cableLook';
import { hasRearPorts } from './portLayouts';
import { clampLabel } from './faceZones';
import { cableLanes, routeLabel } from './cableLanes';
import { feedFailure, feedFailureSummary, planPowerCords, powerStripRows, type PowerStripRow } from './powerCords';
import { isPdu, isRackUps } from './rackPower';

/** Literal-hex export palette for labels, tables, and U numbers. */
const C = {
  uNum: '#0e7490',
  title: '#15212e',
  titleOnDark: '#e7edf4',
} as const;

/** The room on paper, and on a dark page (the PNG). */
const ROOM_LIGHT: RoomPaint = { wall: '#f4f3f0', line: '#c4c2bb', floor: '#67655f', metal: '#aab3be' };
const ROOM_DARK: RoomPaint = { wall: '#1a202a', line: '#333d4b', floor: '#7d8a9c', metal: '#566273' };

/** Headroom above each cabinet for its name. */
const TITLE_H = 26;
/** Left and right of racks that hang on a wall of their own. */
const WALL_PAD = 44;
/** Lines of an area's sign: its name, what it holds, then its cables out. */
/** One kind in the key under the racks. */
const KEY_W = 158;
const KEY_H = 22;
const SIGN = { name: 30, facts: 20, run: 18 } as const;
const UI_FONT = 'ui-sans-serif,system-ui,sans-serif';
/** Whether a `#rrggbb` background is dark enough to need light text. */
function isDark(hex: string | null | undefined): boolean {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex ?? '');
  return !!m && m.slice(1).reduce((sum, v) => sum + parseInt(v, 16), 0) < 384;
}

// Device front-panel art now lives in the shared rackDeviceArt.ts (Studio Realism), used
// identically by the live editor, the multi-rack canvas, and this export renderer.

/** Center point of a cabled port in ABSOLUTE row coords (offsetX shifts the cabinet). */
function portCenter(rack: Rack, device: Device, ifaceId: string, offsetX = 0, offsetY = 0, face: 'front' | 'rear' = 'front'): { x: number; y: number } | null {
  const panel = deviceRect(rack, device);
  const origin = bayOrigin(offsetX, offsetY);
  const layout = devicePortLayout(device, { x: origin.x + panel.x, y: origin.y + panel.y, w: panel.w, h: panel.h }, face);
  const p = layout.find((l) => l.ifaceId === ifaceId);
  if (!p) return null;
  return { x: p.x + p.w / 2, y: p.y + p.h / 2 };
}

export interface BuildRackSvgOptions {
  /** How each cable is drawn, by its id. Absent: by its kind, all of them shown. */
  cableViews?: ReadonlyMap<string, CableView>;
  /** Solid background color, or null/undefined for transparent. */
  background?: string | null;
  /** Which mounting face to render. Default 'front'. */
  side?: 'front' | 'rear';
  /**
   * Also draw opposite-face gear so the hidden side still reads as occupying its U.
   * Full-depth devices render as real rear hardware; shallow devices stay as muted hints.
   */
  ghostOpposite?: boolean;
  /** Draw only full-depth backs from the opposite face; used when both front/rear are shown. */
  showFullDepthBacks?: boolean;
  /** Rack-scoped callouts (objects with rackScope) to draw beside their rack. */
  callouts?: TextObject[];
  /** Every rack by area: a cable to another area is then drawn out of the room and named. */
  index?: AreaIndex;
  /** Draw these areas, each as a room of its own with what it holds. Absent: only the racks. */
  areas?: readonly RackArea[];
  /** Suppress the per-cable labels on the elevation (they live in the cable schedule). */
  hideCableLabels?: boolean;
}

/**
 * One rack-scoped callout → SVG (box + shared calloutRows text + leader). Mirrors
 * the live RackCalloutLayer so the elevation export matches the editor. `boxX` is
 * the callout's scene x (already includes the rack's row offset).
 */
function calloutSvgParts(o: TextObject, boxX: number, target: LeaderRect | null): string[] {
  const out: string[] = [];
  const style = o.leader ?? DEFAULT_LEADER;
  if (target) {
    const g = leaderGeometry({ x: boxX, y: o.y, width: o.width, height: o.height }, target);
    if (g) {
      const dash = leaderDashArray(style);
      out.push(
        `<line data-leader-for="${escapeXml(o.id)}" x1="${g.x1.toFixed(1)}" y1="${g.y1.toFixed(1)}" x2="${g.x2.toFixed(1)}" y2="${g.y2.toFixed(1)}" ` +
          `stroke="${safeColor(style.color, DEFAULT_LEADER.color)}" stroke-width="${svgNum(style.width, DEFAULT_LEADER.width, 0)}" fill="none" stroke-linecap="round"${dash ? ` stroke-dasharray="${escapeXml(dash)}"` : ''}/>`,
      );
    }
  }
  out.push(
    `<rect data-callout-id="${escapeXml(o.id)}" x="${boxX.toFixed(1)}" y="${o.y.toFixed(1)}" width="${svgNum(o.width, 0, 0)}" height="${svgNum(o.height, 0, 0)}" rx="4" fill="#ffffff" fill-opacity="0.94" stroke="#cbd5e1" stroke-width="1"/>`,
  );
  const fs = o.fontSize ?? 13;
  let y = o.y;
  for (const r of calloutRowsOrPlaceholder(o.blocks, fs)) {
    y += r.size * 1.25;
    const a = rowAnchor(r.align, boxX, o.width, 6);
    const fill = r.muted ? '#64748b' : safeColor(o.color, '#1c2733');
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
    out.push(
      `<text x="${a.x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${a.anchor}" font-size="${svgNum(r.size, 13, 0)}" font-weight="${svgNum(r.weight, 400)}" fill="${fill}"${fam}>${inner}</text>`,
    );
  }
  return out;
}

/** Render one cabinet (frame, bay, U labels, on-face devices) at its row offset. */
function renderCabinet(
  placement: RackPlacement,
  mounted: Device[],
  face: 'front' | 'rear',
  ghostOpposite = false,
  showFullDepthBacks = false,
  /** Down to the floor from the foot of the drawing. */
  below = 0,
): string[] {
  const { rack, offsetX, y: top, size } = placement;
  const origin = bayOrigin(offsetX, top);
  const left = offsetX;
  const { height } = size;
  const parts: string[] = [];

  const bayH = rack.ruHeight * U_PX;
  if (isBracket(rack)) parts.push(...bracketParts({ rack, devices: mounted, x: left, y: top, below }));
  else parts.push(...rackShellParts({
    rackName: rack.name,
    ruHeight: rack.ruHeight,
    face,
    x: left,
    y: top,
    width: size.width,
    height,
    bayX: origin.x,
    bayY: origin.y,
    bayW: BAY_W,
    bayH,
    title: false, // named in the headroom above, where the frame can't cover it
  }));

  // U-number gutter (top→bottom labels, U1 at the bottom); a bracket has its own
  for (let u = 1; !isBracket(rack) && u <= rack.ruHeight; u++) {
    const y = origin.y + uLabelCenterY(rack, u) + 3;
    parts.push(
      `<text x="${(origin.x - 23).toFixed(1)}" y="${y.toFixed(1)}" text-anchor="end" font-family="ui-monospace,Menlo,monospace" font-size="9" fill="${C.uNum}">${u}</text>`,
    );
  }

  // Opposite-face context first (behind), so the U doesn't read as empty. When both faces
  // are exported, only full-depth devices span into the opposite aisle.
  if (ghostOpposite || showFullDepthBacks) {
    for (const d of mounted) {
      if (d.rackId !== rack.id || d.ru == null) continue;
      const s = slotOf(d);
      if (s.side === face || s.mount === 'rail') continue;
      if (!ghostOpposite && !isFullDepth(d.type) && !hasRearPorts(d)) continue;
      const r = deviceRect(rack, d);
      const panel: Rect = { x: origin.x + r.x, y: origin.y + r.y, w: r.w, h: r.h };
      parts.push(...deviceOppositeFaceParts(d, panel, face));
    }
  }
  // devices on the requested face — realistic art from the shared generator
  for (const d of mounted) {
    if (d.rackId !== rack.id || d.ru == null) continue;
    if (slotOf(d).side !== face) continue;
    const r = deviceRect(rack, d);
    const panel: Rect = { x: origin.x + r.x, y: origin.y + r.y, w: r.w, h: r.h };
    // Mounted on this face, so its front faces the viewer (backs come via the opposite pass).
    parts.push(...deviceFaceParts(d, panel, 'front', rack.hideFaceplateText));
  }
  return parts;
}

/**
 * Build a rack-elevation SVG for a ROW of racks (one or many). Pure + total. Cabinets are
 * laid left-to-right (`rowLayout`); cables — intra- OR cross-rack — are drawn in one global
 * pass as bowed, haloed, color-coded curves. Endpoints on the other face are stubbed.
 * Cross-rack runs arc up and over the gap so they read as leaving the cabinet.
 */
export function buildRackRowSvg(
  racks: Rack[],
  devices: Device[],
  cables: RackCable[],
  opts: BuildRackSvgOptions = {},
): string {
  const face = opts.side ?? 'front';
  const index = opts.index ?? rackAreas(racks, []);
  const layout = rowLayout(racks, opts.areas ?? []);
  const { placements, zones, height: rowH } = layout;
  const paint = isDark(opts.background) ? ROOM_DARK : ROOM_LIGHT;
  const ink = isDark(opts.background) ? C.titleOnDark : C.title;
  const muted = isDark(opts.background) ? '#9aa7ba' : '#5b6675';
  const rooms = zones.length > 0 || placements.some((p) => isOnWall(p.rack));
  const left = zones.length === 0 && rooms ? WALL_PAD : 0;
  // Each area's sign, and with it how much room the signs take.
  const signs = zones.map(({ area }) => {
    const runs = groupRuns(index, area, runsOut(index, new Set(area.racks.map((r) => r.id)), devices, cables));
    return { facts: factLines(areaFacts(index, area, devices, cables)), runs: { left: runs.filter((g) => g.side === 'left'), right: runs.filter((g) => g.side === 'right') } };
  });
  const runLines = Math.max(0, ...signs.map((x) => Math.max(x.runs.left.length, x.runs.right.length)));
  const top = zones.length > 0 ? SIGN.name + SIGN.facts + runLines * SIGN.run + 8 + AREA_TOP : TITLE_H + (rooms ? 24 : 0);
  // A rack on its own says under it where its cables to other areas go.
  const away = zones.length > 0 ? [] : placements.flatMap((p) => {
    const home = index.areaOf(p.rack.id);
    return home ? groupRuns(index, home, runsOut(index, new Set([p.rack.id]), devices, cables)) : [];
  });
  const rowNames = zones.some((z) => z.rows.length > 0);
  const floorY = rowH + (rooms ? FLOOR_H + 4 : 0) + (rowNames ? 26 : 0);
  const width = Math.round(layout.width + left * 2 + (away.length > 0 && !rooms ? 40 : 0));
  // A key of the kinds of cable that are drawn, for paper and for black and white.
  const views = opts.cableViews ?? cableViews(cables, devices);
  const drawn = new Set(devices.filter((d) => d.ru != null && placements.some((p) => p.rack.id === d.rackId)).map((d) => d.id));
  const key = CABLE_FAMILIES.filter((f) => f !== 'unknown').flatMap((f) => {
    const first = cables.find((c) => views.get(c.id)?.family === f && !views.get(c.id)!.hide && (drawn.has(c.aEnd.deviceId) || drawn.has(c.bEnd.deviceId)));
    return first ? [views.get(first.id)!] : [];
  });
  const perLine = Math.max(1, Math.floor((width - 8) / KEY_W));
  const keyY = top + floorY + (away.length > 0 ? 12 + away.length * SIGN.run : 0);
  const keyLines = Math.ceil(key.length / perLine);
  const height = Math.round(keyY + (keyLines > 0 ? 12 + keyLines * KEY_H : 0));
  // deviceId → {device, placement} for every mounted device across all racks.
  const placeOf = new Map<string, RackPlacement>();
  const devOf = new Map<string, Device>();
  for (const p of placements) {
    for (const d of devices) {
      if (d.rackId === p.rack.id && d.ru != null) {
        placeOf.set(d.id, p);
        devOf.set(d.id, d);
      }
    }
  }

  const ghostOpposite = opts.ghostOpposite ?? false;
  const parts: string[] = [RACK_ART_DEFS];
  if (opts.background) parts.push(`<rect x="0" y="0" width="${width}" height="${height}" fill="${escapeXml(opts.background)}"/>`);
  parts.push(`<g transform="translate(${left},${top})">`);
  if (rooms) parts.push(roomParts(layout, paint, opts.background ?? '#ffffff'));
  zones.forEach((z, i) => parts.push(...signParts(z.area, z.x, z.w, signs[i]!, face, ink, muted)));
  for (const r of zones.flatMap((z) => z.rows)) {
    if (!r.name) continue;
    const y = rowH + FLOOR_H + 6;
    parts.push(`<path d="M${r.x.toFixed(1)} ${y}v5h${r.w.toFixed(1)}v-5" fill="none" stroke="${muted}" stroke-width="1.4"/>`);
    parts.push(`<text data-row-name="1" x="${(r.x + r.w / 2).toFixed(1)}" y="${y + 21}" text-anchor="middle" font-family="${UI_FONT}" font-size="14" font-weight="600" fill="${ink}">${escapeXml(clampLabel(r.name, Math.floor(r.w / 9)))}</text>`);
  }
  for (const p of placements) {
    const suffix = isBracket(p.rack)
      ? ` · ${p.rack.ruHeight}U · vertical bracket · ${bracketView(p.rack, face).toLowerCase()}`
      : ` · ${p.rack.ruHeight}U · ${face}${isOnWall(p.rack) ? ` · ${standing(p.rack).toLowerCase()}` : ''}`;
    const name = clampLabel(p.rack.name, Math.floor(p.size.width / 9) - suffix.length);
    parts.push(
      `<text data-rack-title="1" x="${(p.offsetX + 4).toFixed(1)}" y="${(p.y - 8).toFixed(1)}" font-family="ui-sans-serif,system-ui,sans-serif" font-size="14" font-weight="700" fill="${ink}">${escapeXml(name + suffix)}</text>`,
    );
  }
  const showFullDepthBacks = opts.showFullDepthBacks ?? false;
  for (const p of placements) parts.push(...renderCabinet(p, devices, face, ghostOpposite, showFullDepthBacks, rowH - p.y - p.size.height));

  // cables (global pass — both endpoints resolved with their own cabinet offset)
  const endPoint = (deviceId: string, ifaceId: string): { x: number; y: number } | null => {
    const d = devOf.get(deviceId);
    const p = placeOf.get(deviceId);
    if (!d || !p) return null;
    const own = slotOf(d).side === face;
    if (!own && !ghostOpposite && !showFullDepthBacks) return null;
    return portCenter(p.rack, d, ifaceId, p.offsetX, p.y, own ? 'front' : 'rear');
  };
  const rackOf = new Map(devices.map((d) => [d.id, d.rackId]));
  const draw = (d: string, v: CableView) => {
    parts.push(cableRun(d, v));
  };
  const sleeves = new Set<string>();
  /** One end of a cable to another area: out of the room, or past the side of a rack on its own. */
  const leave = (at: { x: number; y: number }, near: RackCableEnd, far: RackCableEnd, lane: number, v: CableView) => {
    const p = placeOf.get(near.deviceId)!;
    const [home, other] = [index.areaOf(rackOf.get(near.deviceId)), index.areaOf(rackOf.get(far.deviceId))];
    const zone = zones.find((z) => z.area.id === home?.id);
    if (!home || !other) return;
    if (!zone) {
      draw(pastSide(at, p), v);
      return;
    }
    const side = index.areas.indexOf(other) < index.areas.indexOf(home) ? 'left' : 'right';
    const wallX = side === 'left' ? zone.x : zone.x + zone.w;
    draw(exitPath(at, p, side, wallX, lane), v);
    sleeves.add(sleevePart(side, wallX, paint));
  };
  cables.forEach((c, i) => {
    const pa = endPoint(c.aEnd.deviceId, c.aEnd.ifaceId);
    const pb = endPoint(c.bEnd.deviceId, c.bEnd.ifaceId);
    const v = views.get(c.id);
    if (!v || v.hide) return;
    if (index.apart(rackOf.get(c.aEnd.deviceId), rackOf.get(c.bEnd.deviceId))) {
      if (pa) leave(pa, c.aEnd, c.bEnd, i, v);
      if (pb) leave(pb, c.bEnd, c.aEnd, i, v);
    } else if (pa && pb) {
      const crossRack = placeOf.get(c.aEnd.deviceId) !== placeOf.get(c.bEnd.deviceId);
      const { d, control } = cablePath(pa, pb, i, crossRack);
      draw(d, v);
      if (cables.length <= SIGNS_UP_TO) parts.push(cableSign(control.x, control.y + (c.label && !opts.hideCableLabels ? 12 : 0), v));
      if (c.label && !opts.hideCableLabels) {
        parts.push(`<rect x="${(control.x - 28).toFixed(1)}" y="${(control.y - 13).toFixed(1)}" width="56" height="18" rx="5" fill="#ffffff" stroke="#bfdbfe" stroke-width="1"/>`);
        parts.push(`<text x="${control.x.toFixed(1)}" y="${(control.y - 1).toFixed(1)}" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="8.5" font-weight="700" fill="#2563eb">${escapeXml(c.label)}</text>`);
      }
    } else {
      // One end is on the other side of the rack: up to where it goes through.
      const [at, near, far] = pa ? [pa, c.aEnd, c.bEnd] : [pb, c.bEnd, c.aEnd];
      const p = placeOf.get(near.deviceId);
      if (at && p && placeOf.has(far.deviceId)) {
        draw(throughPath(at, p), v);
        parts.push(throughRing(throughAt(at, p), v.color));
      }
    }
    for (const p of [pa, pb]) {
      if (p) {
        parts.push(cablePlug(p.x, p.y, v));
      }
    }
  });

  parts.push(...sleeves);
  key.forEach((v, i) => {
    const [x, y] = [4 + (i % perLine) * KEY_W, keyY - top + 14 + Math.floor(i / perLine) * KEY_H];
    parts.push(`<g data-cable-key="${v.family}"><g transform="translate(${x} ${y})">${cableSwatch(v)}${v.family === 'power' ? '' : cableSign(41, 7, v)}</g><text x="${x + 52}" y="${y + 11}" font-family="${UI_FONT}" font-size="12" fill="${ink}">${escapeXml(v.family === 'power' ? 'Power cord, with its feed' : FAMILIES[v.family].label)}</text></g>`);
  });
  away.forEach((g, i) => {
    parts.push(
      `<text x="4" y="${(floorY + 22 + i * SIGN.run).toFixed(1)}" font-family="${UI_FONT}" font-size="13" fill="${ink}">${escapeXml(`${g.runs.length} cable${g.runs.length === 1 ? '' : 's'} to ${farLabel(g)}`)}</text>`,
    );
  });

  // Rack-scoped callouts (+ leaders), drawn beside their cabinet. Export bounds
  // MUST grow to include the callout column or a margin note would be clipped out.
  let outW = width;
  let outH = height;
  // Finite numbers only (defence in depth; see safeTextObject).
  const callouts = (opts.callouts ?? []).map(safeTextObject);
  if (callouts.length > 0) {
    const placeById = new Map(placements.map((p) => [p.rack.id, p]));
    for (const o of callouts) {
      const p = o.rackScope ? placeById.get(o.rackScope) : undefined;
      if (!p) continue;
      const boxX = o.x + p.offsetX;
      let target: LeaderRect | null = null;
      if (o.anchor?.type === 'device') {
        const d = devOf.get(o.anchor.id);
        if (d && d.rackId === p.rack.id && slotOf(d).side === face) {
          const r = deviceRect(p.rack, d);
          const origin = bayOrigin(p.offsetX, p.y);
          target = { x: origin.x + r.x, y: origin.y + r.y, width: r.w, height: r.h };
        }
      } else if (o.anchor?.type === 'point') {
        target = { x: o.anchor.x + p.offsetX, y: o.anchor.y + p.y, width: 0, height: 0 };
      }
      parts.push(...calloutSvgParts({ ...o, y: o.y + p.y }, boxX, target));
      outW = Math.max(outW, left + boxX + o.width + 8);
      outH = Math.max(outH, o.y + p.y + o.height + 8 + top);
    }
  }

  parts.push('</g>');
  const w = Math.round(outW);
  const h = Math.round(outH);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
    parts.join('') +
    `</svg>`
  );
}

type AreaSign = { facts: string[]; runs: Record<'left' | 'right', ReturnType<typeof groupRuns>> };

/** An area's name, what it holds, and where its cables go, over its room. */
function signParts(area: RackArea, x: number, w: number, sign: AreaSign, face: 'front' | 'rear', ink: string, muted: string): string[] {
  const text = (at: number, y: number, size: number, fill: string, value: string, more = '') =>
    `<text x="${at.toFixed(1)}" y="${y.toFixed(1)}" font-family="${UI_FONT}" font-size="${size}" fill="${fill}"${more}>${escapeXml(value)}</text>`;
  const rows = Math.max(sign.runs.left.length, sign.runs.right.length);
  const y0 = -AREA_TOP - 8 - rows * SIGN.run - SIGN.facts;
  const name = clampLabel(area.name, Math.floor(w / 16));
  const where = clampLabel([area.within, face === 'rear' ? 'rear' : ''].filter(Boolean).join(' · '), Math.max(0, Math.floor((w - name.length * 13 - 20) / 8)));
  const out = [
    ...(area.color ? [`<rect x="${x.toFixed(1)}" y="${-AREA_TOP}" width="${w.toFixed(1)}" height="6" rx="3" fill="${area.color}"/>`] : []),
    `<text data-area-sign="1" x="${(x + 2).toFixed(1)}" y="${(y0 - 7).toFixed(1)}" font-family="${UI_FONT}" font-size="22" font-weight="700" fill="${ink}">${escapeXml(name)}` +
      `${where ? `<tspan dx="12" font-size="14" font-weight="400" fill="${muted}">${escapeXml(where)}</tspan>` : ''}</text>`,
    text(x + 2, y0 + 13, 14, muted, clampLabel(sign.facts.join(' · '), Math.floor(w / 7))),
  ];
  const half = Math.floor(w / (rows && sign.runs.left.length && sign.runs.right.length ? 15 : 7.5));
  sign.runs.left.forEach((g, i) => out.push(text(x + 2, y0 + SIGN.facts + 14 + i * SIGN.run, 13, ink, clampLabel(`← ${g.runs.length} to ${farLabel(g)}`, half))));
  sign.runs.right.forEach((g, i) =>
    out.push(text(x + w - 2, y0 + SIGN.facts + 14 + i * SIGN.run, 13, ink, clampLabel(`${g.runs.length} to ${farLabel(g)} →`, half), ' text-anchor="end"')),
  );
  return out;
}

/** Single-rack elevation SVG — thin wrapper over the row builder (back-compat). */
export function buildRackSvg(
  rack: Rack,
  devices: Device[],
  cables: RackCable[],
  opts: BuildRackSvgOptions = {},
): string {
  // A single focused rack shows one face → ghost the opposite side (matches the editor).
  return buildRackRowSvg([rack], devices, cables, { ghostOpposite: true, ...opts });
}

export interface CableScheduleRow {
  /** The family it is drawn as. */
  family: CableFamily;
  /** "OM4 fibre, LC to SC". */
  kind: string;
  /** Modules at its ends, and whether it is joined as it is; "" when there are none. */
  modules: string;
  color: string;
  label: string;
  from: string;
  to: string;
  /**
   * Fully-qualified endpoint paths, e.g. "HQ/28/RK001/SW01/Gi1/0/13" (schema v8).
   * Empty when no location tree exists. Kept SEPARATE from `from`/`to` on purpose:
   * the exported SVG table has fixed column widths tuned for "SW01:Gi1/0/13", and a
   * full path would overflow it. The CSV — which an installer actually works from —
   * gets both.
   */
  fromPath: string;
  toPath: string;
  /**
   * A cross-rack run's racks: "to IDF-2" when listed for one home rack (whose end is then
   * `from`), "MDF → IDF-2" otherwise; "" for a run within one rack.
   */
  crossRack: string;
  lengthFt: string;
  /** Port VLAN(s): a single id when both ends agree, "a/b" when they differ, "" when unset. */
  vlan: string;
  /** Cable manager(s) the cord is dressed through, e.g. "cm-01 (U22)"; "" when none. */
  route: string;
  /** The areas of the two ends, where the racks have places. */
  fromArea: string;
  toArea: string;
  /** Each end's rack and U ("Core", "U41-U42"); "" when that end isn't in a rack. */
  fromRack: string;
  fromU: string;
  toRack: string;
  toU: string;
}

export interface CableScheduleOptions {
  /** Every rack, so a cross-rack run can name the far end's rack. */
  racks?: readonly Rack[];
  /** The racks by area: a run between two areas names them, and its length is never guessed. */
  areas?: AreaIndex;
  /** List for these racks (an area): their end of each run goes first. */
  homeRackIds?: ReadonlySet<string>;
  /** List for this rack: its end of each run goes first, and the far rack is named. */
  homeRackId?: string;
  /** The location tree: each row then also carries fully-qualified endpoint paths. */
  locations?: readonly Location[];
}

/** For a cable between two areas that nobody has measured. */
export const LENGTH_UNKNOWN = 'not known';

/** Derive the installer-facing patch list from drawn cables (E3). */
export function cableScheduleRows(devices: Device[], cables: RackCable[], opts: CableScheduleOptions = {}): CableScheduleRow[] {
  const byId = new Map(devices.map((d) => [d.id, d]));
  const rackName = new Map((opts.racks ?? []).map((r) => [r.id, r.name]));
  const rackOf = (deviceId: string) => byId.get(deviceId)?.rackId;
  const nameOfRack = (id: string) => rackName.get(id) ?? id;
  const rackCol = (deviceId: string) => (rackOf(deviceId) == null ? '' : nameOfRack(rackOf(deviceId)!));
  const uCol = (deviceId: string): string => {
    const d = byId.get(deviceId);
    if (!d || d.rackId == null || d.ru == null) return '';
    const slot = slotOf(d);
    return slot.ruSpan > 1 ? `U${slot.ru}-U${topU(slot)}` : `U${slot.ru}`;
  };
  const lanes = cableLanes(devices, cables);
  const ifaceOf = (deviceId: string, ifaceId: string) =>
    byId.get(deviceId)?.interfaces?.find((i) => i.id === ifaceId);
  const endLabel = (deviceId: string, ifaceId: string): string => {
    const dev = byId.get(deviceId);
    const portName = ifaceOf(deviceId, ifaceId)?.name ?? ifaceId;
    return `${dev?.name ?? deviceId}:${portName}`;
  };
  const vlanCol = (near: RackCableEnd, far: RackCableEnd): string => {
    const va = ifaceOf(near.deviceId, near.ifaceId)?.vlan;
    const vb = ifaceOf(far.deviceId, far.ifaceId)?.vlan;
    if (va == null && vb == null) return '';
    if (va != null && vb != null) return va === vb ? String(va) : `${va}/${vb}`;
    return String(va ?? vb);
  };
  const qualified = (deviceId: string, ifaceId: string): string =>
    opts.locations?.length
      ? portPath([...opts.locations], [...(opts.racks ?? [])], devices, deviceId, ifaceId)
      : '';
  return cables.map((c) => {
    // The home rack's end reads first, so a technician at that rack starts from their side.
    const isHome = (id: string | undefined) => id != null && (id === opts.homeRackId || !!opts.homeRackIds?.has(id));
    const [near, far] = isHome(rackOf(c.bEnd.deviceId)) && !isHome(rackOf(c.aEnd.deviceId))
      ? [c.bEnd, c.aEnd]
      : [c.aEnd, c.bEnd];
    const ra = rackOf(near.deviceId);
    const rb = rackOf(far.deviceId);
    const cross = ra != null && rb != null && ra !== rb;
    const apart = !!opts.areas?.apart(ra, rb);
    const area = (id: string | undefined) => opts.areas?.areaOf(id)?.name ?? '';
    const farRack = !cross ? '' : apart ? farLabel({ farRack: { name: nameOfRack(rb) }, farArea: opts.areas!.areaOf(rb)! }) : nameOfRack(rb);
    const facts = cableFacts(c, (id) => byId.get(id));
    return {
      family: facts.family,
      kind: facts.family === 'unknown' && !facts.said ? '' : cableWords(facts),
      modules: [...cableModules(facts), ...(c.asIs ? ['joined as it is'] : [])].join('; '),
      color: c.color,
      label: c.label ?? '',
      from: endLabel(near.deviceId, near.ifaceId),
      to: endLabel(far.deviceId, far.ifaceId),
      crossRack: !cross ? '' : isHome(ra) && !isHome(rb) ? `to ${farRack}` : `${nameOfRack(ra)} → ${farRack}`,
      lengthFt: c.lengthFt != null ? String(c.lengthFt) : apart ? LENGTH_UNKNOWN : '',
      vlan: vlanCol(near, far),
      fromPath: qualified(near.deviceId, near.ifaceId),
      toPath: qualified(far.deviceId, far.ifaceId),
      route: routeLabel(lanes.routes.get(c.id) ?? []),
      fromArea: area(ra),
      toArea: area(rb),
      fromRack: rackCol(near.deviceId),
      fromU: uCol(near.deviceId),
      toRack: rackCol(far.deviceId),
      toU: uCol(far.deviceId),
    };
  });
}

/** CSV patch list, every cell quoted and guarded against formula injection. */
export function cableScheduleCsv(devices: Device[], cables: RackCable[], opts: CableScheduleOptions = {}): string {
  const rows = cableScheduleRows(devices, cables, opts);
  // Qualified paths only exist once the design has a location tree.
  const withPaths = rows.some((r) => r.fromPath !== '' || r.toPath !== '');
  const withAreas = rows.some((r) => r.fromArea !== '' || r.toArea !== '');
  const header = ['Color', 'Color name', 'Label', ...(withAreas ? ['From room'] : []), 'From rack', 'From U', 'From', ...(withAreas ? ['To room'] : []), 'To rack', 'To U', 'To', ...(withPaths ? ['From path', 'To path'] : []), 'Cross-rack', 'VLAN', 'Length (ft)', 'Route', 'Kind', 'Modules'];
  const body = rows.map((r) =>
    [r.color, cableColorName(r.color), r.label, ...(withAreas ? [r.fromArea] : []), r.fromRack, r.fromU, r.from, ...(withAreas ? [r.toArea] : []), r.toRack, r.toU, r.to, ...(withPaths ? [r.fromPath, r.toPath] : []), r.crossRack, r.vlan, r.lengthFt, r.route, r.kind, r.modules].map(csvQuoted).join(','),
  );
  return [header.join(','), ...body].join('\n');
}

/* ── connection table (export-safe SVG) ──────────────────────────────────────── */

const TBL = {
  pad: 10,
  rowH: 24,
  headH: 28,
  font: 12,
  bg: '#ffffff',
  headerBg: '#15212e',
  headerFg: '#ffffff',
  rowBg: '#ffffff',
  zebra: '#eef2f7',
  border: '#cdd6e0',
  text: '#15212e',
} as const;
/** A table column; the `color` column draws a swatch instead of text. */
interface TableCol<K extends string> {
  key: K;
  label: string;
  w: number;
}

// [swatch, From, To, Cross-rack, Label, VLAN, Length, Route] — fixed widths keep the literal-hex SVG simple.
const TBL_COLS: TableCol<'color' | 'from' | 'fromU' | 'to' | 'toU' | 'crossRack' | 'label' | 'kind' | 'vlan' | 'lengthFt' | 'route'>[] = [
  { key: 'color', label: '', w: 40 },
  { key: 'from', label: 'From', w: 170 },
  { key: 'fromU', label: 'U', w: 60 },
  { key: 'to', label: 'To', w: 170 },
  { key: 'toU', label: 'U', w: 60 },
  { key: 'crossRack', label: 'Cross-rack', w: 165 },
  { key: 'label', label: 'Label', w: 90 },
  { key: 'kind', label: 'Kind', w: 166 },
  { key: 'vlan', label: 'VLAN', w: 48 },
  { key: 'lengthFt', label: 'Length (ft)', w: 78 },
  { key: 'route', label: 'Route', w: 116 },
];

/**
 * Render the connection schedule as a literal-hex SVG table (header + zebra rows, color
 * swatch per row, escaped text, integer dims). Mirrors buildRackSvg's export-safety rules
 * so it rasterizes out of document context. Empty list still yields a valid header table.
 */
export function buildConnectionsTableSvg(rows: CableScheduleRow[], opts: { background?: string | null; title?: string } = {}): string {
  return buildTableSvg(TBL_COLS, rows.map((r) => ({ ...r, crossRack: clampLabel(r.crossRack, 21), kind: clampLabel(r.kind, 22), route: clampLabel(r.route, 15) })), opts);
}

/** One row of an area's own table: its racks, with what each holds. */
interface AreaRackRow {
  rack: string;
  stands: string;
  space: string;
  power: string;
  weight: string;
  gear: string;
}
const AREA_COLS: TableCol<keyof AreaRackRow>[] = [
  { key: 'rack', label: 'Rack', w: 190 },
  { key: 'stands', label: 'Where', w: 200 },
  { key: 'space', label: 'Space', w: 150 },
  { key: 'power', label: 'Power', w: 170 },
  { key: 'weight', label: 'Gear weight', w: 170 },
  { key: 'gear', label: 'Units', w: 80 },
];

/** The racks of an area with their space, power and weight, and its note under them. */
export function buildAreaTableSvg(area: RackArea, devices: Device[], opts: { background?: string | null; title?: string } = {}): string {
  const rows = area.racks.map((r): AreaRackRow => {
    const b = rackBudget(r, devices);
    return {
      rack: clampLabel(r.name, 24),
      stands: `${rackBuild(r)}, ${standing(r).toLowerCase()}`,
      space: `${b.usedU} of ${r.ruHeight}U in use`,
      power: `${b.watts} W${b.maxWatts != null ? ` of ${b.maxWatts} W` : ''}`,
      weight: `${Math.round(b.weightKg * 10) / 10} kg${b.maxWeightKg != null ? ` of ${b.maxWeightKg} kg` : ''}`,
      gear: String(devices.filter((d) => d.rackId === r.id && d.ru != null).length),
    };
  });
  return buildTableSvg(AREA_COLS, rows, { ...opts, ...(area.note ? { notes: [clampLabel(area.note, 130)] } : {}) });
}

/** One row of the install packet's power-cord table. */
export interface PowerCordRow {
  rack: string;
  device: string;
  u: string;
  /** The supply it goes into, on gear with parts. */
  supply?: string;
  feed: string;
  pdu: string;
  outlet: string;
}

const POWER_COLS: TableCol<keyof PowerCordRow>[] = [
  { key: 'rack', label: 'Rack', w: 130 },
  { key: 'device', label: 'Device', w: 180 },
  { key: 'u', label: 'U', w: 60 },
  { key: 'supply', label: 'Supply', w: 80 },
  { key: 'feed', label: 'Feed', w: 60 },
  { key: 'pdu', label: 'PDU', w: 150 },
  { key: 'outlet', label: 'Outlet', w: 100 },
];

/**
 * Where every power cord plugs in, for the racks that have PDUs (a rack without any has
 * no power drawn, so listing its cords as unplugged would only be noise).
 */
export function powerCordRows(racks: readonly Rack[], devices: readonly Device[]): PowerCordRow[] {
  const byId = new Map(devices.map((d) => [d.id, d]));
  const rows: PowerCordRow[] = [];
  for (const rack of orderRacks([...racks])) {
    if (!devices.some((d) => d.rackId === rack.id && d.ru != null && isPdu(d))) continue;
    for (const c of planPowerCords(rack, devices)) {
      const d = byId.get(c.deviceId)!;
      rows.push({
        rack: rack.name,
        device: d.name,
        u: `U${d.ru}`,
        ...(c.supply ? { supply: c.supply.name } : {}),
        feed: c.feed,
        pdu: c.pduId ? byId.get(c.pduId)?.name ?? c.pduId : 'no free outlet',
        outlet: c.outlet ?? '',
      });
    }
  }
  return rows;
}

/** The power-cord table, in the same export-safe style as the connection table. */
export function buildPowerCordsTableSvg(rows: PowerCordRow[], opts: { background?: string | null; title?: string } = {}): string {
  return buildTableSvg(rows.some((r) => r.supply) ? POWER_COLS : POWER_COLS.filter((c) => c.key !== 'supply'), rows, opts);
}

const STRIP_COLS: TableCol<keyof PowerStripRow>[] = [
  { key: 'rack', label: 'Rack', w: 120 },
  { key: 'pdu', label: 'PDU / UPS', w: 130 },
  { key: 'feed', label: 'Feed', w: 50 },
  { key: 'rating', label: 'Rating', w: 260 },
  { key: 'normal', label: 'Load', w: 110 },
  { key: 'failover', label: 'If other feed fails', w: 150 },
  { key: 'status', label: 'Status', w: 160 },
];

/**
 * Every PDU's and rated UPS's rating and load, now and if the other feed fails (for the
 * racks that have either), with the two feed-failure verdicts for all `racks` under it.
 */
export function buildPowerStripsTableSvg(
  racks: readonly Rack[],
  devices: readonly Device[],
  opts: { background?: string | null; title?: string } = {},
): string | null {
  const modelled = orderRacks([...racks]).filter((r) =>
    devices.some((d) => d.rackId === r.id && d.ru != null && (isPdu(d) || (isRackUps(d) && !!d.ratedWatts))),
  );
  if (modelled.length === 0) return null;
  // The verdicts cover every rack exported, as the row view's do.
  const notes = (['A', 'B'] as const).map((f) => feedFailureSummary(feedFailure(orderRacks([...racks]), devices, f), devices));
  return buildTableSvg(STRIP_COLS, powerStripRows(modelled, devices), { ...opts, notes });
}

/** The export-safe table the connection, power-cord and power-strip tables draw with. */
function buildTableSvg<K extends string>(
  cols: TableCol<K>[],
  rows: (Partial<Record<K, string>> & { family?: CableFamily })[],
  opts: { background?: string | null; title?: string; notes?: string[] },
): string {
  const innerW = cols.reduce((s, c) => s + c.w, 0);
  const width = innerW + TBL.pad * 2;
  const titleH = opts.title ? 26 : 0;
  const notes = opts.notes ?? [];
  const notesH = notes.length ? 8 + notes.length * 20 : 0;
  const height = TBL.pad * 2 + titleH + TBL.headH + rows.length * TBL.rowH + notesH;
  const parts: string[] = [];
  // A table is a paper document: on a dark export (the PNG) it sits on its own white card,
  // or its title, plain rows and notes would be dark ink on a dark page.
  if (opts.background) parts.push(`<rect x="0" y="0" width="${width}" height="${height}" rx="${opts.background === TBL.bg ? 0 : 6}" fill="${TBL.bg}"/>`);
  if (opts.title) {
    parts.push(`<text x="${TBL.pad}" y="${TBL.pad + 16}" font-family="ui-sans-serif,system-ui,sans-serif" font-size="14" font-weight="700" fill="${TBL.text}">${escapeXml(opts.title)}</text>`);
  }
  const x0 = TBL.pad;
  let y = TBL.pad + titleH;

  // header
  parts.push(`<rect x="${x0}" y="${y}" width="${innerW}" height="${TBL.headH}" fill="${TBL.headerBg}"/>`);
  let cx = x0;
  for (const col of cols) {
    if (col.label) {
      parts.push(`<text x="${cx + 6}" y="${y + TBL.headH / 2 + 4}" font-family="ui-sans-serif,system-ui,sans-serif" font-size="${TBL.font}" font-weight="700" fill="${TBL.headerFg}">${escapeXml(col.label)}</text>`);
    }
    cx += col.w;
  }
  y += TBL.headH;

  // rows
  rows.forEach((r, i) => {
    if (i % 2 === 1) parts.push(`<rect x="${x0}" y="${y}" width="${innerW}" height="${TBL.rowH}" fill="${TBL.zebra}"/>`);
    let colX = x0;
    for (const col of cols) {
      if (col.key === 'color') {
        // A piece of the cable as it is drawn, so that kinds tell apart in black and white too.
        if (r.family) parts.push(`<g transform="translate(${colX + 2} ${y + TBL.rowH / 2 - 7})">${cableSwatch({ family: r.family, color: safeColor(r[col.key], '#64748b'), sign: '' })}</g>`);
        else parts.push(`<rect x="${colX + 7}" y="${y + TBL.rowH / 2 - 6}" width="14" height="12" rx="2" fill="${safeColor(r[col.key], '#64748b')}" stroke="${TBL.border}" stroke-width="1"/>`);
      } else {
        const val = String(r[col.key] ?? '');
        if (val) parts.push(`<text x="${colX + 6}" y="${y + TBL.rowH / 2 + 4}" font-family="ui-monospace,Menlo,monospace" font-size="${TBL.font}" fill="${TBL.text}">${escapeXml(val)}</text>`);
      }
      colX += col.w;
    }
    parts.push(`<line x1="${x0}" y1="${y + TBL.rowH}" x2="${x0 + innerW}" y2="${y + TBL.rowH}" stroke="${TBL.border}" stroke-width="0.5"/>`);
    y += TBL.rowH;
  });
  // outer border
  parts.push(`<rect x="${x0}" y="${TBL.pad + titleH}" width="${innerW}" height="${TBL.headH + rows.length * TBL.rowH}" fill="none" stroke="${TBL.border}" stroke-width="1"/>`);
  // notes under the table (the power table's failure verdicts)
  notes.forEach((n, i) => {
    parts.push(`<text x="${x0}" y="${y + 22 + i * 20}" font-family="ui-sans-serif,system-ui,sans-serif" font-size="${TBL.font}" font-weight="600" fill="${TBL.text}">${escapeXml(n)}</text>`);
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${parts.join('')}</svg>`;
}

export type ExportMode = 'diagram' | 'diagram+table' | 'table-only';

function svgDims(svg: string): { w: number; h: number } {
  const m = svg.match(/width="(\d+)" height="(\d+)"/);
  return { w: m ? Number(m[1]) : 0, h: m ? Number(m[2]) : 0 };
}

/** Stack two SVGs (rack rows, or tables) vertically into one. De-dupes the shared art
 *  `<defs>` so the composed document has exactly one (ids must be unique per SVG document). */
export function vstackSvg(top: string, bottom: string, background?: string | null, gap = 28): string {
  const a = svgDims(top);
  const b = svgDims(bottom);
  const width = Math.max(a.w, b.w);
  const height = a.h + gap + b.h;
  const strip = (s: string) => s.replace(RACK_ART_DEFS, '');
  const bg = background ? `<rect x="0" y="0" width="${width}" height="${height}" fill="${escapeXml(background)}"/>` : '';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    RACK_ART_DEFS + bg +
    `<g>${strip(top)}</g>` +
    `<g transform="translate(0,${a.h + gap})">${strip(bottom)}</g>` +
    `</svg>`
  );
}

/**
 * Multi-rack elevation for export honoring the canvas's face setting. `showRear` stacks the
 * front row above the rear row (one de-duped `<defs>`); otherwise front only. Pure +
 * testable, so the both-faces composition isn't trapped in a component closure.
 */
export function buildRackRowFacesSvg(
  racks: Rack[],
  devices: Device[],
  cables: RackCable[],
  opts: { showRear: boolean } & Pick<BuildRackSvgOptions, 'background' | 'callouts' | 'index' | 'areas'>,
): string {
  const { index, areas } = opts;
  // Rear hidden → hint all rear gear on the front row. Rear shown → draw full-depth backs
  // on both rows so the rear aisle reads like physical hardware, without duplicating shallow gear.
  const front = buildRackRowSvg(racks, devices, cables, {
    index,
    areas,
    background: opts.background,
    side: 'front',
    ghostOpposite: !opts.showRear,
    showFullDepthBacks: opts.showRear,
    callouts: opts.callouts, // callouts anchor to front-face devices
  });
  const rears = racks.filter((r) => showsRear(r, devices));
  if (!opts.showRear || rears.length === 0) return front;
  const rearAreas = areas?.map((a) => ({ ...a, racks: a.racks.filter((r) => rears.includes(r)) })).filter((a) => a.racks.length > 0);
  const rear = buildRackRowSvg(rears, devices, cables, { background: opts.background, side: 'rear', showFullDepthBacks: true, index, areas: rearAreas });
  return vstackSvg(front, rear, opts.background);
}

/**
 * Compose the rack diagram and the connection table per the chosen export mode. For
 * 'diagram+table' the table is stacked below the diagram in one outer SVG (each inner
 * SVG is nested in a translated `<g>`, so they rasterize as one image).
 */
export function composeExport(rackSvg: string, tableSvg: string, mode: ExportMode, background?: string | null): string {
  if (mode === 'diagram') return rackSvg;
  if (mode === 'table-only') return tableSvg;
  const a = svgDims(rackSvg);
  const b = svgDims(tableSvg);
  const gap = 28;
  const width = Math.max(a.w, b.w);
  const height = a.h + gap + b.h;
  const bg = background ? `<rect x="0" y="0" width="${width}" height="${height}" fill="${escapeXml(background)}"/>` : '';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    bg +
    `<g>${rackSvg}</g>` +
    `<g transform="translate(0,${a.h + gap})">${tableSvg}</g>` +
    `</svg>`
  );
}
