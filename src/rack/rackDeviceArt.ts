/**
 * Realistic rack device art (schema v3, "Studio Realism" — design-shotgun direction A).
 *
 * THE shared device renderer. One source of truth for how every device looks, consumed by
 * the live editor (RackCanvas), the multi-rack canvas (RackRow), and the export
 * (buildRackSvg). It emits LITERAL-HEX SVG element strings (real gear is black/grey
 * regardless of app theme) so the same output renders identically in the DOM and when
 * rasterized — gradients DO rasterize (only CSS var() doesn't), so the gloss/metal/LED glow
 * survive PNG/PDF export.
 *
 * Geometry comes from rackLayout (`portLayout` for jacks) so drawn jacks line up exactly
 * with cable endpoints (`portCenter`). Pure + deterministic. Every consumer includes
 * RACK_ART_DEFS once at its SVG root; the gradient ids are shared (not per-device), so there
 * are no id collisions.
 */
import type { Device } from '@/model/types';
import { escapeXml } from '@/io/export/buildSvg';
import { type Rect } from './rackLayout';
import {
  applianceFaceZones,
  fanCircles,
  labelRoom,
  patchPanelRows,
  serverFaceZones,
  switchFaceZones,
  upsFaceZones,
} from './faceZones';
import { isCableManager, panelKindFor } from './panelKind';
import { isFullDepth, slotOf } from './rackModel';
import { rackPhotoSkinParts } from './rackPhotoSkins';
import { devicePortLayout } from './portLayouts';
import {
  FACE_PART_DEFS,
  REAR_LABEL_INSET,
  drivePart,
  fanPart,
  jackPart,
  labelPart,
  lcdPart,
  ledPart,
  outletPart,
  platePart,
  sfpPart,
  ventPart,
} from './faceParts';

// Re-exported: callers have always imported this from here.
export { devicePortLayout };

/** Shared gradient defs. Include ONCE per SVG document (root). */
export const RACK_ART_DEFS = [
  '<defs>',
  '<linearGradient id="rkRackFrame" x1="0" y1="0" x2="0" y2="1">',
  '<stop offset="0" stop-color="#202832"/><stop offset="0.18" stop-color="#111821"/>',
  '<stop offset="0.72" stop-color="#0c1118"/><stop offset="1" stop-color="#252d37"/></linearGradient>',
  '<linearGradient id="rkRackBay" x1="0" y1="0" x2="1" y2="0">',
  '<stop offset="0" stop-color="#0b1017"/><stop offset="0.08" stop-color="#1c2430"/>',
  '<stop offset="0.5" stop-color="#111821"/><stop offset="0.92" stop-color="#1c2430"/><stop offset="1" stop-color="#0b1017"/></linearGradient>',
  '<linearGradient id="rkRail" x1="0" y1="0" x2="1" y2="0">',
  '<stop offset="0" stop-color="#4b5561"/><stop offset="0.35" stop-color="#8a95a2"/>',
  '<stop offset="0.7" stop-color="#75808d"/><stop offset="1" stop-color="#3b444f"/></linearGradient>',
  '<linearGradient id="rkMetal" x1="0" y1="0" x2="0" y2="1">',
  '<stop offset="0" stop-color="#4a5360"/><stop offset="0.1" stop-color="#262f3a"/>',
  '<stop offset="0.48" stop-color="#151d27"/><stop offset="0.52" stop-color="#2f3946"/><stop offset="1" stop-color="#111821"/></linearGradient>',
  '<linearGradient id="rkBrushed" x1="0" y1="0" x2="1" y2="0">',
  '<stop offset="0" stop-color="#111821"/><stop offset="0.18" stop-color="#3b4653"/>',
  '<stop offset="0.5" stop-color="#202936"/><stop offset="0.82" stop-color="#465260"/><stop offset="1" stop-color="#141b24"/></linearGradient>',
  '<linearGradient id="rkSheen" x1="0" y1="0" x2="0" y2="1">',
  '<stop offset="0" stop-color="#ffffff" stop-opacity="0.18"/><stop offset="0.28" stop-color="#ffffff" stop-opacity="0"/></linearGradient>',
  '<linearGradient id="rkPatch" x1="0" y1="0" x2="0" y2="1">',
  '<stop offset="0" stop-color="#d8e0ea"/><stop offset="0.14" stop-color="#84909d"/>',
  '<stop offset="0.52" stop-color="#aeb8c4"/><stop offset="1" stop-color="#66717f"/></linearGradient>',
  '<linearGradient id="rkLCD" x1="0" y1="0" x2="1" y2="1">',
  '<stop offset="0" stop-color="#0f766e"/><stop offset="0.5" stop-color="#042f2e"/><stop offset="1" stop-color="#14b8a6"/></linearGradient>',
  '<radialGradient id="rkLedG" cx="0.5" cy="0.4" r="0.6">',
  '<stop offset="0" stop-color="#b6ffce"/><stop offset="0.4" stop-color="#34d399"/><stop offset="1" stop-color="#0f7a4d"/></radialGradient>',
  '<radialGradient id="rkLedA" cx="0.5" cy="0.4" r="0.6">',
  '<stop offset="0" stop-color="#ffe9a8"/><stop offset="0.5" stop-color="#f59e0b"/><stop offset="1" stop-color="#a25c04"/></radialGradient>',
  '</defs>',
  FACE_PART_DEFS,
].join('');

const C = {
  chassisBd: '#0a0e12',
  text: '#e7edf4',
  textMut: '#9fb0c2',
  badge: '#111827',
  badgeBd: '#334155',
  jack: '#0a1119',
  jackBd: '#566372',
  notch: '#05080c',
  cage: '#161c24',
  cageBd: '#3a4654',
  drive: '#1a212a',
  driveBd: '#3a4654',
  driveRail: '#2c3744',
  patchText: '#3a4654',
  vent: '#11161d',
  // opposite-face "ghost" (back of a chassis seen from the other side)
  ghostFill: '#161b22',
  ghostBd: '#39424f',
  ghostHatch: '#2c343f',
  ghostText: '#6b7787',
  rackBolt: '#647282',
  rackBoltCore: '#111827',
} as const;

const n = (v: number) => v.toFixed(1);

export interface RackShellOptions {
  rackName: string;
  ruHeight: number;
  face: 'front' | 'rear';
  x: number;
  y: number;
  width: number;
  height: number;
  bayX: number;
  bayY: number;
  bayW: number;
  bayH: number;
  active?: boolean;
  title?: boolean;
}

/** Photo-style rack cabinet shell shared by live SVG and export. */
export function rackShellParts({
  rackName,
  ruHeight,
  face,
  x,
  y,
  width,
  height,
  bayX,
  bayY,
  bayW,
  bayH,
  active = false,
  title = true,
}: RackShellOptions): string[] {
  const out: string[] = [];
  if (title) {
    out.push(`<text x="${n(bayX)}" y="${n(Math.max(10, y - 5))}" font-family="ui-sans-serif,system-ui,sans-serif" font-size="13" font-weight="800" fill="#111827">${escapeXml(rackName)} · ${ruHeight}U · ${face}</text>`);
  }
  // Shadows are stacked translucent shapes, never SVG filters: a blur is recomputed on every
  // repaint, and a row of racks had hundreds of them — panning ran at single-digit fps.
  for (const [grow, o] of [[9, 0.05], [5, 0.07], [2, 0.1]] as const) {
    out.push(`<rect x="${n(x - grow + 2)}" y="${n(y - grow + 9)}" width="${n(width + grow * 2 - 4)}" height="${n(height + grow * 2 - 6)}" rx="${12 + grow}" fill="#0f172a" fill-opacity="${o}"/>`);
  }
  out.push(`<rect x="${n(x + 10)}" y="${n(y + height - 9)}" width="${n(width - 20)}" height="11" rx="5.5" fill="#020617" fill-opacity="0.16"/>`);
  out.push(`<rect x="${n(x + 1)}" y="${n(y + 1)}" width="${n(width - 2)}" height="${n(height - 2)}" rx="12" fill="url(#rkRackFrame)" stroke="${active ? '#2563eb' : '#243142'}" stroke-width="${active ? '2.4' : '1.6'}"/>`);
  out.push(`<rect x="${n(x + 8)}" y="${n(y + 9)}" width="${n(width - 16)}" height="${n(height - 18)}" rx="8" fill="#05080c" opacity="0.72"/>`);
  out.push(`<rect x="${n(bayX)}" y="${n(bayY)}" width="${n(bayW)}" height="${n(bayH)}" rx="4" fill="url(#rkRackBay)" stroke="#283442" stroke-width="1"/>`);

  const railW = 16;
  for (const railX of [bayX - railW + 2, bayX + bayW - 2]) {
    out.push(`<rect x="${n(railX)}" y="${n(bayY - 3)}" width="${railW}" height="${n(bayH + 6)}" rx="4" fill="url(#rkRail)" stroke="#05080c" stroke-width="0.9"/>`);
    // Three square cage-nut holes per U, as on any EIA-310 rail.
    const u = bayH / Math.max(1, ruHeight);
    let holes = '';
    for (let i = 0; i < ruHeight; i++) {
      for (const f of [0.18, 0.5, 0.82]) holes += `M${n(railX + railW / 2 - 1.7)} ${n(bayY + u * (i + f) - 1.7)}h3.4v3.4h-3.4z`;
    }
    out.push(`<path d="${holes}" fill="#05070a"/>`);
  }

  const screwPoints: Array<[number, number]> = [
    [x + 11, y + 11],
    [x + width - 11, y + 11],
    [x + 11, y + height - 11],
    [x + width - 11, y + height - 11],
  ];
  for (const [cx, cy] of screwPoints) {
    out.push(`<circle cx="${n(cx)}" cy="${n(cy)}" r="4.1" fill="#111827" stroke="#3b4654" stroke-width="1"/>`);
    out.push(`<path d="M ${n(cx - 2)} ${n(cy)} h 4" stroke="#657286" stroke-width="0.7"/>`);
  }

  // Small feet like the reference cabinets, only visible at the bottom.
  out.push(`<rect x="${n(x + 18)}" y="${n(y + height - 2)}" width="12" height="6" rx="1.5" fill="#05080c"/>`);
  out.push(`<rect x="${n(x + width - 30)}" y="${n(y + height - 2)}" width="12" height="6" rx="1.5" fill="#05080c"/>`);
  return out;
}

/** Shared visible port layout so drawn ports and cable endpoints stay aligned. */

/**
 * A vertical 0U PDU: a narrow tall strip with a breaker/switch at the top and a
 * column of C13 outlets down its length, drawn from devicePortLayout.
 */
function pduStripParts(device: Device, p: Rect): string[] {
  const out: string[] = [];
  out.push(
    `<rect x="${n(p.x)}" y="${n(p.y)}" width="${n(p.w)}" height="${n(p.h)}" rx="2.5" fill="url(#rkMetal)" stroke="${C.chassisBd}" stroke-width="0.9"/>`,
  );
  // Breaker rocker + power LED at the top.
  out.push(`<rect x="${n(p.x + p.w / 2 - 3)}" y="${n(p.y + 4)}" width="6" height="8" rx="1.2" fill="${C.cage}" stroke="${C.jackBd}" stroke-width="0.6"/>`);
  out.push(`<circle cx="${n(p.x + p.w / 2)}" cy="${n(p.y + 16)}" r="1.6" fill="url(#rkLedG)"/>`);
  // The feed it's on, as the strip's silkscreen letter (only when there's room for it).
  const feed = device.powerFeed === 'A' || device.powerFeed === 'B' ? device.powerFeed : null;
  if (feed && p.h >= 60) {
    out.push(`<text data-feed="${feed}" x="${n(p.x + p.w / 2)}" y="${n(p.y + 29)}" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="8" font-weight="800" fill="${C.text}">${feed}</text>`);
  }
  // Outlets come from devicePortLayout, so every drawn outlet is exactly a cable
  // target. The old loop computed its own column and could drift from hit-testing.
  for (const o of devicePortLayout(device, p)) out.push(outletPart(o.x, o.y, o.w, o.h));
  return out;
}

/**
 * A vertical 0U cable manager: a dark channel with a finger duct at every U, so cords
 * read as dressed into it beside the gear they leave.
 */
function verticalManagerParts(device: Device, p: Rect): string[] {
  const out: string[] = [
    `<rect x="${n(p.x)}" y="${n(p.y)}" width="${n(p.w)}" height="${n(p.h)}" rx="2.5" fill="#1a1f26" stroke="#04070a" stroke-width="0.9"/>`,
    `<rect x="${n(p.x + 3)}" y="${n(p.y + 2)}" width="${n(p.w - 6)}" height="${n(p.h - 4)}" rx="1.5" fill="#0b0e12"/>`,
  ];
  const fingers = Math.max(1, device.ruSpan ?? 1);
  const pitch = p.h / fingers;
  for (let i = 0; i < fingers; i++) {
    const fy = p.y + i * pitch + pitch / 2 - 2;
    out.push(`<rect x="${n(p.x + 1)}" y="${n(fy)}" width="${n(p.w - 2)}" height="4" rx="2" fill="#2b343f" stroke="${C.cageBd}" stroke-width="0.5"/>`);
  }
  return out;
}

/** Steel front + printed marking + status LED, shared by all kinds. */
function chassis(
  device: Device,
  p: Rect,
  opts: { faceplate?: string; led?: string; hideLabel?: boolean; darkText?: boolean; roomLess?: number; inset?: number } = {},
): string {
  const room = labelRoom(panelKindFor(device.type), p) - (opts.roomLess ?? 0);
  const ink = opts.darkText
    ? { model: '#111a26', maker: '#4b5868' }
    : { model: C.text, maker: C.textMut };
  return [
    ...platePart(p, opts.faceplate ?? '#262e38', C.chassisBd),
    ...(opts.hideLabel ? [] : labelPart(device, p, room, ink, opts.inset)),
    ledPart(p.x + p.w - 4, p.y + 5, opts.led),
  ].join('');
}

/**
 * "Ghost" art for a device mounted on the OPPOSITE face — drawn on the face you're viewing
 * so a full-depth chassis on the back still reads as occupying its U from the front (you see
 * its back panel, not empty space). Muted, hatched, non-glossy, labeled with the real face.
 * `viewingFace` is the face being rendered; the device actually lives on the other one.
 */
export function deviceGhostParts(device: Device, panel: Rect, viewingFace: 'front' | 'rear'): string[] {
  const realFace = viewingFace === 'front' ? 'rear' : 'front';
  const { x, y, w, h } = panel;
  const out: string[] = [
    // recessed back-panel slab
    `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="3" fill="${C.ghostFill}" stroke="${C.ghostBd}" stroke-width="1" stroke-dasharray="4 3"/>`,
  ];
  // diagonal hatch so it reads as "behind", not a real faceplate
  const step = 9;
  for (let gx = x - h; gx < x + w; gx += step) {
    const x1 = Math.max(x, gx);
    const y1 = gx < x ? y + (x - gx) : y;
    const x2 = Math.min(x + w, gx + h);
    const y2 = gx + h > x + w ? y + (x + w - gx) : y + h;
    if (x2 > x1) out.push(`<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke="${C.ghostHatch}" stroke-width="0.75"/>`);
  }
  // back-of-chassis hints: a couple of fan grilles + a PSU block on the right
  const fanR = Math.min(h * 0.32, 9);
  const cy = y + h / 2;
  for (let i = 0; i < 2; i++) {
    const fx = x + w - 16 - i * (fanR * 2 + 5);
    out.push(`<circle cx="${n(fx)}" cy="${n(cy)}" r="${n(fanR)}" fill="none" stroke="${C.ghostHatch}" stroke-width="0.9"/>`);
    out.push(`<circle cx="${n(fx)}" cy="${n(cy)}" r="${n(fanR * 0.32)}" fill="${C.ghostHatch}"/>`);
  }
  // label: "rear · name" so it's unambiguous which side the gear is really on
  out.push(`<text x="${n(x + 7)}" y="${n(y + h / 2 + 3.5)}" font-family="ui-monospace,Menlo,monospace" font-size="9" fill="${C.ghostText}">${realFace} · ${escapeXml(device.name)}</text>`);
  return out;
}

/**
 * Art for a rack-mounted device seen from the opposite aisle.
 * Full-depth devices get their real rear panel; shallow gear falls back to the muted
 * occupancy ghost because it does not physically span the cabinet depth.
 */
export function deviceOppositeFaceParts(device: Device, panel: Rect, viewingFace: 'front' | 'rear'): string[] {
  if (!isFullDepth(device.type)) return deviceGhostParts(device, panel, viewingFace);
  return deviceFaceParts(device, panel, 'rear');
}

/**
 * Front-panel art for one device in ABSOLUTE coords (panel rect already positioned).
 * Returns SVG element strings; the consumer joins + wraps them.
 */
export function deviceFaceParts(
  device: Device,
  panel: Rect,
  face: 'front' | 'rear' = 'front',
  hideLabel = false,
): string[] {
  // Rail-mounted power (a vertical 0U PDU) is a narrow tall strip — a column of
  // outlets down its length, not any horizontal faceplate. Keyed on MOUNT, not
  // type (a PDU is stored as type 'ups', same as a rack UPS), and checked before vendor
  // skins: an APC strip is still a strip. No name label.
  if (slotOf(device).mount === 'rail') {
    const strip = isCableManager(device) ? verticalManagerParts(device, panel) : pduStripParts(device, panel);
    return [...strip, ...statusOverlay(device, panel)];
  }

  const photoSkin = rackPhotoSkinParts(device, panel, face, hideLabel);
  if (photoSkin.length > 0) return [...photoSkin, ...statusOverlay(device, panel)];

  // The rear of a full-depth chassis is power + cooling, not a mirror of the front jacks.
  if (face === 'rear' && isFullDepth(device.type)) {
    return [...rearFaceParts(device, panel, hideLabel), ...statusOverlay(device, panel)];
  }
  const kind = isCableManager(device) ? 'cable-mgr' : panelKindFor(device.type);
  // Faceplate drawer that folds in the hide-name flag for every kind branch.
  const plate = (opts: { faceplate?: string; led?: string; darkText?: boolean; roomLess?: number } = {}) =>
    chassis(device, panel, { ...opts, hideLabel });
  const out: string[] = [];

  if (kind === 'switch' || kind === 'firewall') {
    out.push(plate());
    const z = switchFaceZones(panel);
    out.push(ventPart(z.vents.x, z.vents.y, z.vents.w, z.vents.h));
    for (const j of devicePortLayout(device, panel)) out.push(jackPart(j.x, j.y, j.w, j.h));
    // SFP+ uplink cages, inside their reserved zone. Previously drawn at
    // `panel.w - cageW - 6` while ports ran to `panel.w - 10`, so the last two
    // jack columns sat underneath them.
    const cages = z.cages!;
    for (let i = 0; i < 2; i++) {
      out.push(sfpPart(cages.x, cages.y + cages.h / 2 - 10.5 + i * 11, cages.w, 10));
    }
    if (kind === 'firewall') {
      // a couple of zone ticks under the name
      out.push(`<rect x="${n(panel.x + 8)}" y="${n(panel.y + panel.h - 4.6)}" width="18" height="1.8" rx="0.9" fill="#dc2626"/>`);
      out.push(`<rect x="${n(panel.x + 30)}" y="${n(panel.y + panel.h - 4.6)}" width="18" height="1.8" rx="0.9" fill="#2563eb"/>`);
    }
  } else if (kind === 'appliance') {
    // Router / load-balancer / WLAN controller: a solid appliance body with a
    // console (light-blue) + management (amber) port pair on the left, a sparse
    // single row of data ports, an activity LED bar, and a type-colored accent
    // stripe — NO dense jack rows or SFP cages (the switch signature).
    const accent =
      device.type === 'router' ? '#2563eb'
      : device.type === 'load-balancer' ? '#ef4444'
      : '#14b8a6'; // wireless-controller / access-point
    out.push(plate({ led: accent }));
    const za = applianceFaceZones(panel);
    const cy = panel.y + panel.h / 2;
    // Console + mgmt ports, inside the aux zone (never the port band).
    for (const [i, ring] of ['#38bdf8', '#f59e0b'].entries()) {
      const ax = za.aux!.x + i * 14;
      out.push(jackPart(ax, cy - 4.5, 11, 10));
      out.push(`<rect x="${n(ax - 0.6)}" y="${n(cy - 5.1)}" width="12.2" height="11.2" rx="1.6" fill="none" stroke="${ring}" stroke-width="0.9"/>`);
    }
    out.push(ventPart(za.vents.x, za.vents.y, za.vents.w, za.vents.h));
    // Sparse data ports.
    for (const j of devicePortLayout(device, panel)) out.push(jackPart(j.x, j.y, j.w, j.h));
    // Activity LED bar + accent stripe under the name.
    for (let i = 0; i < 5; i++) {
      out.push(`<circle cx="${n(za.aux!.x + i * 5)}" cy="${n(panel.y + 4.5)}" r="1.4" fill="${i < 3 ? 'url(#rkLedG)' : C.vent}"/>`);
    }
    out.push(`<rect x="${n(panel.x + 8)}" y="${n(panel.y + panel.h - 4.6)}" width="18" height="1.8" rx="0.9" fill="${accent}"/>`);
  } else if (kind === 'patch') {
    out.push(plate({ faceplate: 'url(#rkPatch)', led: '#3a4654', darkText: true }));
    const jacks = devicePortLayout(device, panel);
    const patchRows = patchPanelRows(jacks.length);
    jacks.forEach((j, i) => {
      out.push(jackPart(j.x, j.y, j.w, j.h, true));
      // Number every port that has room. On a two-row panel the TOP row is numbered
      // above and the BOTTOM row below — numbering both above would print row 2's
      // labels on top of row 1's jacks (and is not how real panels are marked).
      if (j.w >= 12) {
        const isBottom = patchRows > 1 && i % patchRows === patchRows - 1;
        const ty = isBottom ? j.y + j.h + 5 : j.y - 1;
        out.push(`<text x="${n(j.x + j.w / 2)}" y="${n(ty)}" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="5" fill="${C.patchText}">${i + 1}</text>`);
      }
    });
  } else if (kind === 'server') {
    const low = panel.h < 44; // no height under the marking: controls go beside it
    out.push(plate({ roomLess: low ? 44 : 0 }));
    // Every element below is positioned from serverFaceZones, so none of them can
    // land on a port. The old free-floating magic numbers put jacks on top of the
    // vent slats at 1U and on top of the fans at 2U+ (measured: 405 collisions).
    const z = serverFaceZones(panel);
    const driveCols = z.tall ? 8 : 6;
    const driveRows = z.tall ? 2 : 1;
    const driveGap = 3;
    const bw = (z.drives.w - (driveCols - 1) * driveGap) / driveCols;
    const bh = Math.max(8, (z.drives.h - (driveRows - 1) * driveGap) / driveRows);
    for (let row = 0; row < driveRows; row++) {
      for (let col = 0; col < driveCols; col++) {
        const bx = z.drives.x + col * (bw + driveGap);
        const by = z.drives.y + row * (bh + driveGap);
        out.push(drivePart(bx, by, bw, bh));
      }
    }
    for (const f of fanCircles(z.fans, z.tall ? 2 : 1)) out.push(fanPart(f.cx, f.cy, f.r));
    // A 1U chassis has no room for a slat block outside the port band, and a real
    // 1U server's perforation belongs to the bezel anyway — so `vents` is null there.
    if (z.vents) out.push(ventPart(z.vents.x, z.vents.y, z.vents.w, z.vents.h));
    for (const j of devicePortLayout(device, panel)) out.push(jackPart(j.x, j.y, j.w, j.h));
    // Status LCD + power button.
    const lx = low ? panel.x + labelRoom(kind, panel) - 32 : panel.x + 9;
    const ly = low ? panel.y + panel.h / 2 - 4.5 : panel.y + panel.h - 14;
    out.push(lcdPart(lx, ly, 26, 9));
    out.push(`<circle cx="${n(lx + 34)}" cy="${n(ly + 4.5)}" r="3.6" fill="${C.chassisBd}"/><circle cx="${n(lx + 34)}" cy="${n(ly + 4.5)}" r="2.7" fill="#39434f" stroke="#2dd4bf" stroke-width="0.7"/>`);
  } else if (kind === 'ups') {
    // A rack UPS: a big battery module (left), a status LCD with a charge/load
    // bar, and a row of C13 outlets (right). Distinct from a PSU's fan grilles.
    out.push(plate());
    const zu = upsFaceZones(panel);
    const cy = panel.y + panel.h / 2;
    // Battery module, in its reserved zone.
    if (zu.battery.w > 12) {
      out.push(`<rect x="${n(zu.battery.x)}" y="${n(zu.battery.y)}" width="${n(zu.battery.w)}" height="${n(zu.battery.h)}" rx="2.5" fill="#0d1219" stroke="${C.cageBd}" stroke-width="0.8"/>`);
      const cells = Math.max(3, Math.round(zu.battery.w / 22));
      for (let i = 1; i < cells; i++) {
        const dx = zu.battery.x + (zu.battery.w / cells) * i;
        out.push(`<path d="M ${n(dx)} ${n(zu.battery.y + 2)} v ${n(zu.battery.h - 4)}" stroke="${C.chassisBd}" stroke-width="0.7"/>`);
      }
    }
    // Status LCD + charge bar (batteries full / online), in its reserved zone.
    if (zu.lcd.w > 16) {
      const lcdH = Math.min(18, zu.lcd.h);
      const lcdY = cy - lcdH / 2;
      out.push(`<rect x="${n(zu.lcd.x)}" y="${n(lcdY)}" width="${n(zu.lcd.w)}" height="${n(lcdH)}" rx="2" fill="url(#rkLCD)" stroke="#2dd4bf" stroke-width="0.7"/>`);
      const segs = 5;
      const segW = (zu.lcd.w - 8) / segs;
      for (let i = 0; i < segs; i++) {
        out.push(`<rect x="${n(zu.lcd.x + 4 + i * segW)}" y="${n(cy - 3)}" width="${n(Math.max(1, segW - 1.5))}" height="6" rx="0.8" fill="url(#rkLedG)" opacity="${(0.55 + i * 0.09).toFixed(2)}"/>`);
      }
    }
    // Outlets, drawn from the SAME layout that hit-testing uses.
    for (const o of devicePortLayout(device, panel)) out.push(outletPart(o.x, o.y, o.w, o.h));
  } else if (kind === 'psu') {
    out.push(plate());
    // fan grilles + vents (a raw PSU shelf, not a UPS)
    const cy = panel.y + panel.h / 2;
    for (let i = 0; i < 3; i++) {
      const cx = panel.x + panel.w - 18 - i * 18;
      out.push(`<rect x="${n(cx - 6)}" y="${n(cy - 6)}" width="12" height="12" rx="2" fill="${C.cage}" stroke="${C.jackBd}" stroke-width="0.75"/>`);
      out.push(`<circle cx="${n(cx)}" cy="${n(cy)}" r="2.2" fill="${C.notch}"/>`);
    }
    for (let i = 0; i < 6; i++) out.push(`<rect x="${n(panel.x + 70 + i * 5)}" y="${n(cy - 7)}" width="2" height="14" rx="1" fill="${C.vent}"/>`);
  } else if (kind === 'cable-mgr') {
    out.push(plate({ faceplate: '#20262e', led: '#20262e' }));
    // D-rings standing off the plate, clear of the marking.
    const x0 = panel.x + 84;
    const count = Math.max(1, Math.floor((panel.w - 100) / 84));
    for (let i = 0; i < count; i++) {
      const rx = x0 + (i + 0.5) * ((panel.x + panel.w - 12 - x0) / count);
      const ring = `<rect x="${n(rx - 7)}" y="${n(panel.y + 5)}" width="14" height="${n(panel.h - 10)}" rx="5" fill="none"`;
      out.push(`${ring} stroke="#05070a" stroke-opacity="0.6" stroke-width="4" transform="translate(1.2 1.8)"/>`);
      out.push(`${ring} stroke="#0d1116" stroke-width="3.6"/>${ring} stroke="#5b6675" stroke-width="1" transform="translate(-0.7 -0.7)"/>`);
    }
  } else {
    // blank / blade / unknown — a plain steel front; its screws are on the ears.
    out.push(plate({ led: '#3a4654' }));
    for (const j of devicePortLayout(device, panel)) out.push(jackPart(j.x, j.y, j.w, j.h));
  }
  out.push(...statusOverlay(device, panel));
  return out;
}

/** Per-status colors for the lifecycle marker. 'active' has none (the default live state). */
const STATUS_COLOR: Record<string, string> = {
  planned: '#3b82f6',
  maintenance: '#f59e0b',
  decommissioned: '#ef4444',
};

/**
 * Lifecycle tint drawn ON TOP of any device: a corner status dot, a dashed outline for
 * 'planned', and a faded scrim for 'decommissioned'. 'active'/absent → nothing. Hex-only,
 * so it rasterizes identically in the editor, the canvas, and the export.
 */
function statusOverlay(device: Device, p: Rect): string[] {
  const status = device.status;
  if (!status || status === 'active') return [];
  const color = STATUS_COLOR[status] ?? '#3b82f6';
  const out: string[] = [];
  if (status === 'decommissioned') {
    out.push(`<rect x="${n(p.x)}" y="${n(p.y)}" width="${n(p.w)}" height="${n(p.h)}" rx="3" fill="#0a0e12" fill-opacity="0.42"/>`);
  }
  if (status === 'planned') {
    out.push(`<rect x="${n(p.x + 0.75)}" y="${n(p.y + 0.75)}" width="${n(p.w - 1.5)}" height="${n(p.h - 1.5)}" rx="3" fill="none" stroke="${color}" stroke-width="1.5" stroke-dasharray="5 3"/>`);
  }
  // corner status dot (top-left, opposite the chassis status LED)
  out.push(`<circle cx="${n(p.x + 6)}" cy="${n(p.y + 6)}" r="3" fill="${color}" stroke="#0a0e12" stroke-width="0.6"/>`);
  return out;
}

/**
 * Rear faceplate for a full-depth chassis (schema v3): two redundant PSU modules with
 * C14 inlets on the right, fan grilles in the middle, and the escaped name — what you'd
 * actually see from the back of the rack. Hex-only, shared by editor/canvas/export.
 */
function rearFaceParts(device: Device, p: Rect, hideLabel = false): string[] {
  const out = [chassis(device, p, { led: 'url(#rkLedG)', hideLabel, inset: REAR_LABEL_INSET })];
  const x0 = p.x + labelRoom(panelKindFor(device.type), p) + 14; // clear of the printed name

  // redundant hot-swap PSU modules on the right, each with a power inlet + status LED
  const psuW = Math.min(52, p.w * 0.12);
  const gap = 6;
  const psuH = Math.min(p.h - 8, p.h >= 54 ? 34 : 26);
  const psuY = p.y + (p.h - psuH) / 2;
  for (let i = 0; i < 2; i++) {
    const px = p.x + p.w - 8 - (i + 1) * psuW - i * gap;
    out.push(`<rect x="${n(px)}" y="${n(psuY)}" width="${n(psuW)}" height="${n(psuH)}" rx="2" fill="${C.vent}" stroke="${C.cageBd}" stroke-width="0.8"/>`);
    out.push(`<rect x="${n(px + psuW / 2 - 7)}" y="${n(psuY + psuH / 2 - 5)}" width="14" height="10" rx="1" fill="${C.notch}" stroke="${C.jackBd}" stroke-width="0.6"/>`);
    out.push(`<path d="M ${n(px + psuW / 2 - 3.6)} ${n(psuY + psuH / 2 - 1)} h 7.2 M ${n(px + psuW / 2)} ${n(psuY + psuH / 2 - 4)} v 8" stroke="#475569" stroke-width="0.7"/>`);
    out.push(`<circle cx="${n(px + 6)}" cy="${n(psuY + 5)}" r="1.6" fill="url(#rkLedG)"/>`);
    out.push(ventPart(px + 5, psuY + psuH - 8, psuW - 10, 4));
  }

  // fan grilles and I/O bay (center/left), as seen from a real rear rack face.
  const fanR = Math.min(p.h * 0.34, p.h >= 54 ? 14 : 11);
  const cy = p.y + p.h / 2;
  const fanCount = p.h >= 54 ? 4 : 2;
  for (let i = 0; i < fanCount; i++) out.push(fanPart(x0 + 48 + i * (fanR * 2 + 7), cy, fanR));
  const ioX = x0;
  const ioY = p.y + Math.max(5, p.h * 0.18);
  out.push(`<rect x="${n(ioX)}" y="${n(ioY)}" width="34" height="${n(Math.max(14, p.h * 0.36))}" rx="2" fill="#0a1119" stroke="${C.cageBd}" stroke-width="0.8"/>`);
  out.push(`<rect x="${n(ioX + 5)}" y="${n(ioY + 4)}" width="11" height="8" rx="1.2" fill="${C.jack}" stroke="${C.jackBd}" stroke-width="0.6"/>`);
  out.push(`<rect x="${n(ioX + 19)}" y="${n(ioY + 4)}" width="10" height="8" rx="1.2" fill="${C.notch}" stroke="${C.jackBd}" stroke-width="0.6"/>`);
  out.push(`<path d="M ${n(ioX + 6)} ${n(ioY + Math.max(14, p.h * 0.36) - 5)} h 23" stroke="#64748b" stroke-width="1"/>`);
  return out;
}
