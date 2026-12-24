/**
 * Model-aware rack "photo skins" for known hardware.
 *
 * These are still deterministic SVG, not bundled manufacturer photos: live canvas,
 * thumbnails, SVG/PNG/PDF export, and local-first saves all stay portable. Exact approved
 * product photos can be supplied per device through `extra.rackPhotoFrontDataUri` /
 * `extra.rackPhotoRearDataUri` / `extra.rackPhotoDataUri` without a schema migration.
 */
import type { Device } from '@/model/types';
import { escapeXml } from '@/io/export/buildSvg';
import type { Rect } from './rackLayout';
import { panelKindFor, type PanelKind } from './panelKind';
import { devicePortLayout } from './portLayouts';
import {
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
import {
  applianceFaceZones,
  fanCircles,
  labelRoom,
  patchPanelRows,
  serverFaceZones,
  switchFaceZones,
  upsFaceZones,
} from './faceZones';
import { isRasterPhotoDataUri } from './rackPhotoUpload';

type RackFace = 'front' | 'rear';
type SkinFamily =
  | 'server-dell'
  | 'server-hpe'
  | 'storage-array'
  | 'switch-cisco'
  | 'switch-arista'
  | 'switch-juniper'
  | 'firewall-fortinet'
  | 'firewall-palo'
  | 'load-balancer'
  | 'patch-panduit'
  | 'ups-apc';

const n = (v: number) => v.toFixed(1);

function norm(v: unknown): string {
  return String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function haystack(device: Device): string {
  return norm([device.vendor, device.model, device.name, device.type].filter(Boolean).join(' '));
}

function hasAny(h: string, words: readonly string[]): boolean {
  return words.some((w) => h.includes(w));
}

function modelLabel(device: Device): string {
  return [device.vendor, device.model].filter(Boolean).join(' ') || device.name;
}

function safeText(value: string): string {
  return escapeXml(value.slice(0, 120)); // cut first: half an entity is not XML
}

function fitText(value: string, maxChars: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `${trimmed.slice(0, Math.max(1, maxChars - 3)).trimEnd()}...`;
}

function dataUriForFace(device: Device, face: RackFace): string | null {
  const extra = device.extra;
  if (!extra) return null;
  const keys = face === 'front'
    ? ['rackPhotoFrontDataUri', 'rackPhotoDataUri']
    : ['rackPhotoRearDataUri', 'rackPhotoDataUri'];
  for (const key of keys) {
    // Raster data-URIs only — svg+xml/gif are rejected so untrusted SVG never reaches the
    // export's Image() path (see rackPhotoUpload.ts; matches the upload validator).
    if (isRasterPhotoDataUri(extra[key])) return extra[key] as string;
  }
  return null;
}

/**
 * The panel kind each skin family is artwork FOR.
 *
 * A skin is chosen by vendor/model keywords, which say nothing about what the
 * device IS. Without this gate a device typed `switch` whose model reads
 * "PowerEdge R650" got the SERVER skin — drive bays, fans and all — and a Cisco
 * ISR typed `router` got a switch faceplate with SFP cages. A measured audit found
 * 405 port/furniture collisions, most of them caused by exactly this mismatch.
 *
 * The keyword decides WHICH skin; this decides WHETHER any skin applies at all.
 */
const FAMILY_KIND: Record<SkinFamily, PanelKind> = {
  'server-dell': 'server',
  'server-hpe': 'server',
  'storage-array': 'server',
  'switch-cisco': 'switch',
  'switch-arista': 'switch',
  'switch-juniper': 'switch',
  'firewall-fortinet': 'firewall',
  'firewall-palo': 'firewall',
  'load-balancer': 'appliance',
  'patch-panduit': 'patch',
  'ups-apc': 'ups',
};

/**
 * The keyword-matched family, or null when it does not suit the device's TYPE —
 * in which case the caller falls back to the generic parametric art, which is
 * already correct for every kind.
 */
function familyFor(device: Device): SkinFamily | null {
  const candidate = familyByKeyword(device);
  if (!candidate) return null;
  return FAMILY_KIND[candidate] === panelKindFor(device.type) ? candidate : null;
}

function familyByKeyword(device: Device): SkinFamily | null {
  const h = haystack(device);
  if (hasAny(h, ['panduit', 'patch panel', 'cat6 patch', 'fiber patch'])) return 'patch-panduit';
  if (hasAny(h, ['apc', 'smart ups', 'srt 2200'])) return 'ups-apc';
  if (hasAny(h, ['powervault', 'netapp', 'fas2750', 'synology', 'rs3621']) || device.type === 'storage') return 'storage-array';
  if (hasAny(h, ['poweredge', 'dell r650', 'dell r750'])) return 'server-dell';
  if (hasAny(h, ['proliant', 'dl360', 'dl380', 'hpe server'])) return 'server-hpe';
  if (hasAny(h, ['arista', '7050'])) return 'switch-arista';
  if (hasAny(h, ['juniper', 'ex4300', 'mx204'])) return 'switch-juniper';
  if (hasAny(h, ['fortinet', 'fortigate'])) return 'firewall-fortinet';
  if (hasAny(h, ['palo alto', 'pa 3220', 'pa3220'])) return 'firewall-palo';
  if (hasAny(h, ['big ip', 'f5'])) return 'load-balancer';
  if (hasAny(h, ['cisco', 'catalyst', 'nexus', 'isr', 'asr', 'firepower'])) return 'switch-cisco';
  return null;
}

/** Stable key for tests/UI feature detection. */
export function rackPhotoSkinKey(device: Device): string | null {
  if (dataUriForFace(device, 'front') || dataUriForFace(device, 'rear')) return 'custom-data-uri';
  return familyFor(device);
}

export function hasRackPhotoSkin(device: Device, face: RackFace = 'front'): boolean {
  return Boolean(dataUriForFace(device, face) || familyFor(device));
}

export function rackPhotoSkinParts(
  device: Device,
  panel: Rect,
  face: RackFace = 'front',
  hideLabel = false,
): string[] {
  const parts = rackPhotoSkinPartsRaw(device, panel, face);
  // The device NAME label carries data-facelabel; brand badges / port numbers do
  // not, so hiding the name keeps the realistic faceplate intact.
  return hideLabel ? parts.filter((s) => !s.includes('data-facelabel')) : parts;
}

function rackPhotoSkinPartsRaw(device: Device, panel: Rect, face: RackFace = 'front'): string[] {
  const dataUri = dataUriForFace(device, face);
  if (dataUri) return customPhotoParts(device, panel, dataUri);
  const family = familyFor(device);
  if (!family) return [];
  if (face === 'rear') {
    if (family.startsWith('server') || family === 'storage-array') return serverRearSkin(device, panel);
    if (family === 'ups-apc') return upsRearSkin(device, panel);
    if (family === 'patch-panduit') return patchPanelSkin(device, panel);
    return networkRearSkin(device, panel);
  }
  switch (family) {
    case 'server-dell':
      return serverFrontSkin(device, panel, { accent: '#1d4ed8', bezel: '#101820' });
    case 'server-hpe':
      return serverFrontSkin(device, panel, { accent: '#00b388', bezel: '#17212a' });
    case 'storage-array':
      return storageFrontSkin(device, panel);
    case 'switch-arista':
      return switchFrontSkin(device, panel, { faceplate: '#66737f', accent: '#2563eb' });
    case 'switch-juniper':
      return switchFrontSkin(device, panel, { faceplate: '#56636f', accent: '#16a34a' });
    case 'firewall-fortinet':
      return applianceFrontSkin(device, panel, { faceplate: '#7f1822', accent: '#f97316' });
    case 'firewall-palo':
      return applianceFrontSkin(device, panel, { faceplate: '#e5e7eb', accent: '#f97316', darkText: true });
    case 'load-balancer':
      return applianceFrontSkin(device, panel, { faceplate: '#242b38', accent: '#ef4444' });
    case 'patch-panduit':
      return patchPanelSkin(device, panel);
    case 'ups-apc':
      return upsFrontSkin(device, panel);
    case 'switch-cisco':
    default:
      return switchFrontSkin(device, panel, { faceplate: '#4f5b69', accent: '#22c55e' });
  }
}

function base(device: Device, p: Rect, opts: { fill?: string; stroke?: string; darkText?: boolean; roomLess?: number; inset?: number } = {}): string[] {
  // Capped against the reserved LABEL MARGIN, not the whole panel, so a model name can
  // never run through the vents and jacks on 1U gear.
  const room = labelRoom(panelKindFor(device.type), p) - (opts.roomLess ?? 0);
  return [
    ...platePart(p, opts.fill ?? 'url(#rkBrushed)', opts.stroke),
    ...labelPart(device, p, room, opts.darkText ? { model: '#111a26', maker: '#4b5868' } : { model: '#f3f7fc', maker: '#c3cedb' }, opts.inset),
    ledPart(p.x + p.w - 4, p.y + 5),
  ];
}

function customPhotoParts(device: Device, p: Rect, href: string): string[] {
  const fontSize = Math.max(7, Math.min(10, p.h * 0.19));
  const maxChars = Math.max(8, Math.floor((p.w - 18) / (fontSize * 0.58)));
  return [
    `<rect x="${n(p.x)}" y="${n(p.y + 1.2)}" width="${n(p.w)}" height="${n(p.h)}" rx="3" fill="#020617" fill-opacity="0.34"/>`,
    `<image href="${escapeXml(href)}" x="${n(p.x)}" y="${n(p.y)}" width="${n(p.w)}" height="${n(p.h)}" preserveAspectRatio="none"/>`,
    `<rect x="${n(p.x)}" y="${n(p.y)}" width="${n(p.w)}" height="${n(p.h)}" rx="3" fill="none" stroke="#0a0e12" stroke-width="1"/>`,
    `<rect x="${n(p.x + 1.3)}" y="${n(p.y + 1.2)}" width="${n(p.w - 2.6)}" height="${n(Math.min(p.h * 0.3, 12))}" rx="2.4" fill="#ffffff" fill-opacity="0.14"/>`,
    `<text x="${n(p.x + 8)}" y="${n(p.y + Math.min(p.h - 7, 16))}" font-family="ui-monospace,Menlo,monospace" font-size="${n(fontSize)}" font-weight="800" fill="#eef5ff">${safeText(fitText(modelLabel(device), maxChars))}</text>`,
  ];
}

function serverFrontSkin(device: Device, p: Rect, opts: { accent: string; bezel: string }): string[] {
  const out = base(device, p, { fill: '#222a33', roomLess: serverControlsRoom(p) });
  // All furniture derives from serverFaceZones so it cannot enter the port band.
  const z = serverFaceZones(p);
  const driveCols = z.tall ? 8 : 6;
  const driveRows = z.tall ? 2 : 1;
  const driveGap = 3;
  const bayH = Math.max(8, (z.drives.h - (driveRows - 1) * driveGap) / driveRows);
  const bayW = (z.drives.w - (driveCols - 1) * driveGap) / driveCols;
  out.push(`<rect x="${n(z.drives.x - 3)}" y="${n(z.drives.y - 1.5)}" width="${n(z.drives.w + 6)}" height="${n(z.drives.h + 3)}" rx="1.5" fill="${opts.bezel}"/>`);
  for (let r = 0; r < driveRows; r++) {
    for (let c = 0; c < driveCols; c++) {
      const x = z.drives.x + c * (bayW + driveGap);
      out.push(drivePart(x, z.drives.y + r * (bayH + driveGap), bayW, bayH));
    }
  }
  for (const f of fanCircles(z.fans, z.tall ? 3 : 2)) out.push(fanPart(f.cx, f.cy, f.r));
  if (z.vents) out.push(ventPart(z.vents.x, z.vents.y, z.vents.w, z.vents.h));
  for (const j of devicePortLayout(device, p)) out.push(jackPart(j.x, j.y, j.w, j.h));
  out.push(...serverControls(p, opts.accent));
  return out;
}

/** Status display and power button: under the marking on tall gear, beside it on 1U. */
const serverControlsRoom = (p: Rect) => (p.h < 44 ? 44 : 0);
function serverControls(p: Rect, accent: string): string[] {
  const tall = p.h >= 44;
  const x = tall ? p.x + 9 : p.x + labelRoom('server', p) - 32;
  const y = tall ? p.y + p.h - 14 : p.y + p.h / 2 - 4.5;
  return [
    lcdPart(x, y, 26, 9),
    `<circle cx="${n(x + 34)}" cy="${n(y + 4.5)}" r="3.6" fill="#0a0e12"/><circle cx="${n(x + 34)}" cy="${n(y + 4.5)}" r="2.7" fill="#39434f" stroke="${accent}" stroke-width="0.8"/>`,
  ];
}

function storageFrontSkin(device: Device, p: Rect): string[] {
  const out = base(device, p, { fill: '#18202b' });
  const cols = p.h >= 76 ? 12 : 10;
  const rows = p.h >= 76 ? 3 : 2;
  // A storage array is mostly bays, so they claim everything right of the reserved
  // port band — but never the band itself.
  const zs = serverFaceZones(p);
  const areaX = zs.fans.x;
  const areaW = zs.drives.x + zs.drives.w - zs.fans.x;
  const gap = 2.5;
  const bayW = (areaW - (cols - 1) * gap) / cols;
  const bayH = Math.max(10, (p.h - 16 - (rows - 1) * gap) / rows);
  out.push(`<rect x="${n(areaX - 5)}" y="${n(p.y + 6)}" width="${n(areaW + 10)}" height="${n(p.h - 12)}" rx="3" fill="#0d131b" stroke="#334155" stroke-width="0.8"/>`);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = areaX + c * (bayW + gap);
      out.push(drivePart(x, p.y + 8 + r * (bayH + gap), bayW, bayH));
    }
  }
  for (const j of devicePortLayout(device, p)) out.push(jackPart(j.x, j.y, j.w, j.h));
  return out;
}

function switchFrontSkin(device: Device, p: Rect, opts: { faceplate: string; accent: string }): string[] {
  const out = base(device, p, { fill: opts.faceplate, stroke: '#1f2937' });
  // Same reserved zones as the generic art (faceZones.ts), so the two paths cannot
  // drift and no jack can land under a vent slat or an SFP cage.
  const z = switchFaceZones(p);
  out.push(ventPart(z.vents.x, z.vents.y, z.vents.w, z.vents.h));
  for (const j of devicePortLayout(device, p)) out.push(jackPart(j.x, j.y, j.w, j.h));
  const cages = z.cages!;
  for (let i = 0; i < 2; i++) {
    out.push(sfpPart(cages.x, cages.y + cages.h / 2 - 10.5 + i * 11, cages.w, 10));
  }
  out.push(`<path d="M ${n(p.x + 7)} ${n(p.y + p.h - 3.2)} h ${n(Math.min(86, p.w * 0.22))}" stroke="${opts.accent}" stroke-width="1.4"/>`);
  return out;
}

function applianceFrontSkin(device: Device, p: Rect, opts: { faceplate: string; accent: string; darkText?: boolean }): string[] {
  const out = base(device, p, { fill: opts.faceplate, darkText: opts.darkText });
  // The old layout drew vents at `p.w - 80` while ports ran to `p.w - 10`, so the
  // right-hand jacks sat on the slats. Both now derive from the reserved zones.
  const z = applianceFaceZones(p);
  // Drawn from the hit-test layout itself: this skin also dresses firewalls, whose ports
  // are laid out like a switch's, and computing our own put the jacks where clicks weren't.
  for (const j of devicePortLayout(device, p)) out.push(jackPart(j.x, j.y, j.w, j.h));
  out.push(ventPart(z.vents.x, z.vents.y, z.vents.w, z.vents.h));
  out.push(`<rect x="${n(p.x + 8)}" y="${n(p.y + p.h - 4.6)}" width="18" height="1.8" rx="0.9" fill="${opts.accent}"/>`);
  return out;
}

function patchPanelSkin(device: Device, p: Rect): string[] {
  const out = base(device, p, { fill: 'url(#rkPatch)', darkText: true });
  const ports = devicePortLayout(device, p);
  ports.forEach((j, i) => {
    out.push(jackPart(j.x, j.y, j.w, j.h, true));
    // Top row numbered above, bottom row below — as real two-row panels are marked,
    // and so row 2's numbers don't print on row 1's jacks.
    if (j.w >= 12) {
      const rows = patchPanelRows(ports.length);
      const isBottom = rows > 1 && i % rows === rows - 1;
      const ty = isBottom ? j.y + j.h + 5 : j.y - 1;
      out.push(`<text x="${n(j.x + j.w / 2)}" y="${n(ty)}" text-anchor="middle" font-family="Inter Variable,Inter,ui-sans-serif,Helvetica,Arial,sans-serif" font-size="4.6" font-weight="600" fill="#27323f">${i + 1}</text>`);
    }
  });
  return out;
}

function upsFrontSkin(device: Device, p: Rect): string[] {
  const out = base(device, p, { fill: '#171d25' });
  // The vendor chip sits BELOW the model name, not over it. It used to be a
  // full-height panel drawn from p.y + 7, which covered the name `base()` had just
  // drawn at p.y + 18 — an APC UPS showed a red badge and an unreadable model.
  const badgeW = Math.min(72, p.w * 0.18);
  const chipH = 10;
  const chipY = Math.min(p.y + p.h - chipH - 5, p.y + p.h / 2 + 8);
  out.push(`<rect x="${n(p.x + 9)}" y="${n(chipY - 3)}" width="${n(badgeW)}" height="${n(chipH + 6)}" rx="2.5" fill="#111827" stroke="#475569" stroke-width="0.8"/>`);
  out.push(`<rect x="${n(p.x + 15)}" y="${n(chipY)}" width="${n(Math.max(26, badgeW - 12))}" height="${n(chipH)}" rx="1.8" fill="#7f1d1d" stroke="#ef4444" stroke-width="0.6"/>`);
  out.push(`<text x="${n(p.x + 15 + Math.max(26, badgeW - 12) / 2)}" y="${n(chipY + 7.6)}" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="6.5" font-weight="900" fill="#fee2e2">${safeText(device.vendor || 'UPS')}</text>`);
  // This skin previously drew a full-width vent block and NO outlets, so an APC UPS
  // read as a louvre panel and had nothing to plug into. Vents now stop where the
  // reserved outlet band begins, and the outlets are drawn from the same layout
  // hit-testing uses.
  const zu = upsFaceZones(p);
  // Vents occupy the battery zone — starting them at a fixed offset from the badge
  // let them clip the tail of the model name.
  const ventX = zu.battery.x;
  const ventW = Math.max(18, zu.outlets.x - 10 - ventX);
  out.push(ventPart(ventX, p.y + 8, ventW, Math.max(12, p.h - 16)));
  for (const o of devicePortLayout(device, p)) out.push(outletPart(o.x, o.y, o.w, o.h));
  return out;
}

/** Where rear hardware may begin: past the printed name, which used to sit under the fans. */
const rearStart = (device: Device, p: Rect) => p.x + labelRoom(panelKindFor(device.type), p) + 14;

function serverRearSkin(device: Device, p: Rect): string[] {
  const out = base(device, p, { fill: '#1b2430', inset: REAR_LABEL_INSET });
  const x0 = rearStart(device, p);
  const fanR = Math.min(p.h * 0.33, p.h >= 54 ? 13 : 10);
  const fanCount = p.h >= 54 ? 4 : 2;
  for (let i = 0; i < fanCount; i++) out.push(fanPart(x0 + 50 + i * (fanR * 2 + 7), p.y + p.h / 2, fanR));
  const ioX = x0;
  const ioY = p.y + Math.max(5, p.h * 0.18);
  out.push(`<rect x="${n(ioX)}" y="${n(ioY)}" width="36" height="${n(Math.max(15, p.h * 0.38))}" rx="2" fill="#08111a" stroke="#4b5563" stroke-width="0.75"/>`);
  out.push(jackPart(ioX + 5, ioY + 4, 11, 8));
  out.push(`<rect x="${n(ioX + 20)}" y="${n(ioY + 4)}" width="10" height="8" rx="1.2" fill="#020617" stroke="#64748b" stroke-width="0.6"/>`);
  const psuW = Math.min(54, p.w * 0.13);
  const psuH = Math.min(p.h - 8, p.h >= 54 ? 34 : 24);
  const psuY = p.y + (p.h - psuH) / 2;
  for (let i = 0; i < 2; i++) {
    const x = p.x + p.w - 8 - (i + 1) * psuW - i * 6;
    out.push(`<rect x="${n(x)}" y="${n(psuY)}" width="${n(psuW)}" height="${n(psuH)}" rx="2" fill="#101821" stroke="#64748b" stroke-width="0.75"/>`);
    out.push(`<rect x="${n(x + psuW / 2 - 7)}" y="${n(psuY + psuH / 2 - 5)}" width="14" height="10" rx="1" fill="#030712" stroke="#64748b" stroke-width="0.55"/>`);
    out.push(`<circle cx="${n(x + 6)}" cy="${n(psuY + 5)}" r="1.5" fill="url(#rkLedG)"/>`);
    out.push(ventPart(x + 5, psuY + psuH - 8, psuW - 10, 4));
  }
  return out;
}

function networkRearSkin(device: Device, p: Rect): string[] {
  const out = base(device, p, { fill: '#232d39', inset: REAR_LABEL_INSET });
  const x0 = rearStart(device, p);
  const psuW = Math.min(58, p.w * 0.14);
  out.push(`<rect x="${n(p.x + p.w - psuW - 9)}" y="${n(p.y + 6)}" width="${n(psuW)}" height="${n(p.h - 12)}" rx="2" fill="#101821" stroke="#64748b" stroke-width="0.8"/>`);
  out.push(`<rect x="${n(p.x + p.w - psuW / 2 - 8)}" y="${n(p.y + p.h / 2 - 5)}" width="16" height="10" rx="1" fill="#030712" stroke="#64748b" stroke-width="0.55"/>`);
  out.push(ventPart(x0 + 24, p.y + Math.max(5, p.h * 0.22), Math.max(70, p.w * 0.34), Math.max(8, p.h * 0.5)));
  out.push(fanPart(x0 + 8, p.y + p.h / 2, Math.min(9, p.h * 0.28)));
  return out;
}

function upsRearSkin(device: Device, p: Rect): string[] {
  const out = base(device, p, { fill: '#161d25', inset: REAR_LABEL_INSET });
  const cols = 6;
  const rows = p.h >= 54 ? 2 : 1;
  const outletW = Math.min(18, (p.w - (rearStart(device, p) - p.x) - 84) / cols - 5);
  const startX = rearStart(device, p);
  const startY = p.y + (p.h - rows * 14 - (rows - 1) * 4) / 2;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = startX + c * (outletW + 5);
      const y = startY + r * 18;
      out.push(`<rect x="${n(x)}" y="${n(y)}" width="${n(outletW)}" height="14" rx="2" fill="#0b1118" stroke="#64748b" stroke-width="0.65"/>`);
      out.push(`<path d="M ${n(x + outletW * 0.35)} ${n(y + 4)} v 6 M ${n(x + outletW * 0.65)} ${n(y + 4)} v 6" stroke="#94a3b8" stroke-width="0.75"/>`);
    }
  }
  out.push(ventPart(p.x + p.w - 72, p.y + 8, 52, Math.max(10, p.h - 16)));
  return out;
}
