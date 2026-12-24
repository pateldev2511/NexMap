/**
 * Faceplate parts shared by the generic art, the vendor skins, the exports and (as textures)
 * the 3D racks — pure, a leaf module so the two art paths never import each other.
 *
 * Small repeated hardware is drawn once as a unit-square shape in FACE_PART_DEFS and stamped
 * with <use>: a 48-port switch gets keyed jacks with gold contacts for one element per port.
 * Each stamp sits on a plain tagged rect (`data-fx`) carrying the real geometry, which is
 * what the overlap tests and rack3dGear.ts read.
 *
 * Literal hex only, like all rack art: it is rasterised for PNG/PDF, where CSS vars die.
 */
import type { Device } from '@/model/types';
import { escapeXml } from '@/io/export/buildSvg';
import { clampLabel, labelMaxChars } from './faceZones';
import type { Rect } from './rackLayout';

export const n = (v: number) => v.toFixed(1);
/** Place a unit-square shape on a rect. `extra` can carry a fill the shape inherits. */
export const stamp = (id: string, x: number, y: number, w: number, h: number, extra = '') =>
  `<use href="#${id}"${extra} transform="translate(${n(x)} ${n(y)}) scale(${w.toFixed(2)} ${h.toFixed(2)})"/>`;
/** Rects inside a unit shape: [x, y, w, h, fill, opacity?]. */
export const cells = (list: ReadonlyArray<readonly [number, number, number, number, string, number?]>) =>
  list
    .map(([x, y, w, h, f, o]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${f}"${o ? ` fill-opacity="${o}"` : ''}/>`)
    .join('');
export const range = (k: number) => Array.from({ length: k }, (_, i) => i);

/** Perforated steel. Also needed by the 3D face textures, which bring their own other defs. */
export const PERFORATION_DEF =
  '<pattern id="rkPerf" width="4.4" height="3.8" patternUnits="userSpaceOnUse">' +
  '<rect width="4.4" height="3.8" fill="#0b0f14" fill-opacity="0.28"/>' +
  '<circle cx="1.1" cy="0.95" r="0.86" fill="#05070a"/><circle cx="3.3" cy="2.85" r="0.86" fill="#05070a"/></pattern>';

// 8P8C mouth: wide where the contacts are, stepping down to the latch slot.
const MOUTH = 'M.1 .16H.9V.68H.74V.8H.63V.92H.37V.8H.26V.68H.1Z';
const jackShape = (id: string, shell: string, lights: string) =>
  `<g id="${id}"><rect width="1" height="1" fill="${shell}"/>` +
  cells([[0, 0, 1, 0.06, '#ffffff', 0.28], [0, 0.94, 1, 0.06, '#000000', 0.4]]) +
  `<path d="${MOUTH}" fill="#040609"/><path d="M.1 .16H.9V.26H.1Z" fill="#000"/>` +
  cells(range(8).map((i) => [0.185 + i * 0.083, 0.2, 0.046, 0.27, '#d6a23a'] as const)) +
  cells([[0.1, 0.62, 0.16, 0.06, '#4b5563', 0.7], [0.74, 0.62, 0.16, 0.06, '#4b5563', 0.7]]) +
  `${lights}</g>`;

export const FACE_PART_DEFS = [
  '<defs>',
  PERFORATION_DEF,
  // Light falling on a folded steel front: bright top edge, soft roll-off, shaded lip.
  '<linearGradient id="rkPlateShade" x1="0" y1="0" x2="0" y2="1">',
  '<stop offset="0" stop-color="#fff" stop-opacity="0.34"/><stop offset="0.05" stop-color="#fff" stop-opacity="0.12"/>',
  '<stop offset="0.45" stop-color="#fff" stop-opacity="0.02"/><stop offset="0.8" stop-color="#000" stop-opacity="0.12"/>',
  '<stop offset="1" stop-color="#000" stop-opacity="0.4"/></linearGradient>',
  '<pattern id="rkGrain" width="140" height="5" patternUnits="userSpaceOnUse">',
  '<path d="M0 .6H90M30 1.7H140M0 2.9H60M80 3.6H140M10 4.4H110" stroke="#fff" stroke-opacity="0.055" stroke-width="0.5"/>',
  '<path d="M50 1.1H140M0 2.3H75M20 4H70" stroke="#000" stroke-opacity="0.09" stroke-width="0.5"/></pattern>',
  '<linearGradient id="rkEar" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#7d8894"/>',
  '<stop offset="0.45" stop-color="#c3ccd6"/><stop offset="1" stop-color="#8d98a5"/></linearGradient>',
  '<linearGradient id="rkCaddy" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5a6675"/>',
  '<stop offset="0.12" stop-color="#3a444f"/><stop offset="0.88" stop-color="#2b333d"/><stop offset="1" stop-color="#1a2027"/></linearGradient>',
  '<radialGradient id="rkHub" cx="0.38" cy="0.32" r="0.8"><stop offset="0" stop-color="#8a96a5"/><stop offset="1" stop-color="#2c353f"/></radialGradient>',

  jackShape('rkJack', '#39424e', cells([[0.03, 0.05, 0.13, 0.08, '#1f7a4d'], [0.84, 0.05, 0.13, 0.08, '#8a5a12']])),
  jackShape('rkKeystone', '#20262e', ''),

  // Hot-swap drive: carrier, intake slots, ejector lever with its release button.
  '<g id="rkDrive"><rect width="1" height="1" fill="url(#rkCaddy)"/>',
  cells([
    [0, 0, 1, 0.035, '#fff', 0.25],
    [0, 0.965, 1, 0.035, '#000', 0.5],
    ...range(5).map((i) => [0.2, 0.2 + i * 0.105, 0.6, 0.052, '#070a0e'] as const),
    [0.12, 0.78, 0.76, 0.15, '#96a2b0'],
    [0.12, 0.78, 0.76, 0.03, '#dfe6ee'],
    [0.36, 0.82, 0.28, 0.08, '#1d6fd1'],
  ]),
  '</g>',

  // Three SFP cages side by side: bright stamped steel around deep square mouths.
  '<g id="rkSfp"><rect width="1" height="1" fill="#8e99a6"/>',
  cells([
    [0, 0, 1, 0.1, '#e8edf3'],
    [0, 0.9, 1, 0.1, '#4a5461'],
    ...range(3).flatMap((i) => [
      [0.03 + i * 0.327, 0.17, 0.286, 0.66, '#05070a'] as const,
      [0.03 + i * 0.327, 0.17, 0.286, 0.12, '#000'] as const,
      [0.08 + i * 0.327, 0.7, 0.186, 0.09, '#47525f'] as const,
    ]),
  ]),
  '</g>',

  // C13 outlet: chamfered body and three blade slots.
  '<g id="rkC13"><path d="M.14 .1H.86L.94 .3V.9H.06V.3Z" fill="#05070a"/>',
  '<path d="M.14 .1H.86L.94 .3H.06Z" fill="#000"/>',
  cells([[0.45, 0.26, 0.1, 0.22, '#8894a2'], [0.22, 0.52, 0.1, 0.24, '#8894a2'], [0.68, 0.52, 0.1, 0.24, '#8894a2']]),
  '</g>',

  // Fan, radius 1 around the origin.
  '<g id="rkFan"><circle r="1" fill="#07090d"/>',
  range(7).map((i) => `<path d="M.22 -.06C.5 -.42 .78 -.42 .93 -.2C.74 -.12 .5 .06 .27 .14Z" fill="${i % 2 ? '#3d4856' : '#465262'}" transform="rotate(${((i * 360) / 7).toFixed(1)})"/>`).join(''),
  '<circle r="0.27" fill="url(#rkHub)"/>',
  '<g fill="none" stroke="#a9b4c1"><circle r="0.97" stroke-width="0.06"/><circle r="0.72" stroke-width="0.04"/><circle r="0.48" stroke-width="0.04"/>',
  '<path d="M-.97 0H-.27M.27 0H.97M0 -.97V-.27M0 .27V.97" stroke-width="0.045"/></g></g>',
  '</defs>',
].join('');

/** The steel front itself: body, brushed grain, folded-edge light, and rack ears. */
export function platePart(p: Rect, fill: string, stroke = '#0a0e12'): string[] {
  const at = `x="${n(p.x)}" y="${n(p.y)}" width="${n(p.w)}" height="${n(p.h)}" rx="1.6"`;
  const out = [
    `<rect ${at} fill="#020617" fill-opacity="0.5" transform="translate(0 1.6)"/>`,
    ...[p.x - 10, p.x + p.w].map((x) => earPart(x, p)),
    `<rect ${at} fill="${fill}" stroke="${stroke}" stroke-width="1"/>`,
    `<rect ${at} fill="url(#rkGrain)"/>`,
    `<rect ${at} fill="url(#rkPlateShade)"/>`,
  ];
  return out;
}

/** A mounting flange in the 10px between chassis and rail, one screw per rack-unit hole. */
function earPart(x: number, p: Rect): string {
  const screws = p.h > 34 ? [p.y + 8, p.y + p.h - 8] : [p.y + p.h / 2];
  return (
    `<rect x="${n(x)}" y="${n(p.y + 0.6)}" width="10" height="${n(p.h - 1.2)}" rx="1" fill="url(#rkEar)" stroke="#2a323c" stroke-width="0.5"/>` +
    screws
      .map(
        (y) =>
          `<circle cx="${n(x + 5)}" cy="${n(y)}" r="2.6" fill="#59636f"/><circle cx="${n(x + 5)}" cy="${n(y - 0.3)}" r="2.1" fill="#dbe2ea"/>` +
          `<path d="M ${n(x + 3.7)} ${n(y - 0.3)} h 2.6 M ${n(x + 5)} ${n(y - 1.6)} v 2.6" stroke="#4b5563" stroke-width="0.7"/>`,
      )
      .join('')
  );
}

/** How far a 0U strip in the rail channel reaches over a full-width rear panel. */
export const REAR_LABEL_INSET = 11;

/**
 * Printed marking: the device's own name, then its model (its maker if no model is set), then
 * the maker if there is height. The name leads because the cable schedule, the labels and the
 * site call the unit by it; two identical switches differ in nothing else.
 * One string per line, each tagged, so "hide names" can drop them all.
 */
export function labelPart(
  device: Device,
  p: Rect,
  room: number,
  ink: { model: string; maker: string },
  /** Extra left margin: rear faces keep clear of a 0U strip in the rail channel. */
  inset = 0,
): string[] {
  const line = (t: string, size: number, y: number, fill: string, extra = '') =>
    `<text data-facelabel="1" x="${n(p.x + 9 + inset)}" y="${n(y)}" font-family="Inter Variable,Inter,ui-sans-serif,system-ui,Helvetica,Arial,sans-serif" font-size="${n(size)}" fill="${fill}" ${extra}>` +
    `${escapeXml(clampLabel(t.trim(), labelMaxChars(room - inset, size)))}</text>`;
  const tall = p.h >= 44;
  const size = tall ? 9.4 : 8.4;
  const maker = device.vendor?.trim() ?? '';
  const model = device.model?.trim() ?? '';
  const [main = '', second, third] = [device.name.trim(), model, maker].filter(Boolean);
  const y = tall ? p.y + 14 : p.y + p.h / 2 + (second ? -0.5 : 3);
  const out = [line(main, size, y, ink.model, 'font-weight="700"')];
  if (second) out.push(line(second, 6.8, y + (tall ? 10 : 8.4), ink.maker, 'font-weight="600"'));
  if (tall && third) out.push(line(third, 6.4, y + 19, ink.maker, 'font-weight="500" letter-spacing="0.3"'));
  return out;
}

export function ledPart(cx: number, cy: number, fill = 'url(#rkLedG)', r = 1.7): string {
  return `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r + 0.9)}" fill="#0a0e12" fill-opacity="0.7"/><circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="${fill}"/>`;
}

/** An RJ45 jack at exactly the rect hit-testing uses. `keystone` = patch-panel module. */
export function jackPart(x: number, y: number, w: number, h: number, keystone = false): string {
  return (
    `<rect data-fx="jack" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="1" fill="#0b0f14"/>` +
    stamp(keystone ? 'rkKeystone' : 'rkJack', x, y, w, h)
  );
}

export function outletPart(x: number, y: number, w: number, h: number): string {
  return (
    `<rect data-fx="outlet" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="1.5" fill="#2b333d" stroke="#5f6b79" stroke-width="0.6"/>` +
    stamp('rkC13', x, y, w, h)
  );
}

export function ventPart(x: number, y: number, w: number, h: number): string {
  return `<rect data-fx="vent" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="1.4" fill="url(#rkPerf)" stroke="#000" stroke-opacity="0.25" stroke-width="0.4"/>`;
}

export function fanPart(cx: number, cy: number, r: number): string {
  return (
    `<circle data-fx="fan" cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="#07090d"/>` +
    `<use href="#rkFan" transform="translate(${n(cx)} ${n(cy)}) scale(${r.toFixed(2)})"/>`
  );
}

export function sfpPart(x: number, y: number, w: number, h: number): string {
  return (
    `<rect data-fx="cage" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="0.8" fill="#8e99a6"/>` +
    stamp('rkSfp', x, y, w, h)
  );
}

export function drivePart(x: number, y: number, w: number, h: number): string {
  if (w < 3 || h < 3) return ''; // a thumbnail with no room for the bay
  return (
    `<rect data-fx="drive" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="1" fill="#2b333d" stroke="#05070a" stroke-width="0.7"/>` +
    stamp('rkDrive', x + 0.4, y + 0.4, w - 0.8, h - 0.8) +
    ledPart(x + w - 3, y + Math.min(3, h * 0.12), 'url(#rkLedG)', 0.95)
  );
}

/** A small backlit status display with a few characters' worth of segments. */
export function lcdPart(x: number, y: number, w: number, h: number): string {
  return (
    `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="1.2" fill="url(#rkLCD)" stroke="#0a0e12" stroke-width="0.8"/>` +
    `<path d="M ${n(x + 3)} ${n(y + h * 0.36)} h ${n(w * 0.5)} M ${n(x + 3)} ${n(y + h * 0.68)} h ${n(w * 0.72)}" stroke="#a7f3e4" stroke-width="${n(Math.max(0.8, h * 0.13))}" stroke-dasharray="2.4 0.9"/>`
  );
}

/**
 * The end of a patch cable seated in a jack: clear plug, coloured boot, link light on.
 * Fits inside the smallest jack pitch, so neighbouring plugs never merge.
 */
export function plugPart(cx: number, cy: number, color: string, scale = 1): string {
  return (
    `<g transform="translate(${n(cx)} ${n(cy)}) scale(${scale})">` +
    '<rect x="-4.4" y="-3.8" width="8.8" height="7.6" rx="1.4" fill="#dfe6ee" stroke="#0a0e12" stroke-width="0.7"/>' +
    `<rect x="-3.2" y="-2.7" width="6.4" height="5.4" rx="1.6" fill="${escapeXml(color)}"/>` +
    '<rect x="-3.2" y="-2.7" width="6.4" height="1.7" rx="0.85" fill="#fff" fill-opacity="0.38"/>' +
    '<path d="M-2.2 .5H2.2M-2.2 1.6H2.2" stroke="#000" stroke-opacity="0.28" stroke-width="0.6"/></g>'
  );
}
