/**
 * The parts the dedicated faceplates add to the shared kit (faceParts.ts): pluggable cages,
 * fibre couplers, C19 outlets, blades, tape magazines, PCIe brackets, supplies.
 *
 * Same rules: each is drawn once in defs and stamped with <use>, literal hex, no filters, and
 * every part with a body carries a `data-fx` tag the 3D gear reads its geometry from.
 */
import { cells, fanPart, ledPart, n, range, stamp } from './faceParts';
import type { Rect } from './rackLayout';

type Cell = readonly [number, number, number, number, string, number?];

const slotShape = (id: string, side: number) =>
  `<g id="${id}"><rect width="1" height="1" rx=".05" fill="#7f8a97"/>` +
  cells([
    [0, 0, 1, 0.09, '#eef2f6'],
    [0, 0.93, 1, 0.07, '#3d4650'],
    [side, 0.2, 1 - side * 2, 0.64, '#04060a'],
    // The floor of the cage catches light; the back of it does not.
    [side * 1.6, 0.7, 1 - side * 3.2, 0.14, '#39434f'],
    [side * 2.4, 0.42, 1 - side * 4.8, 0.2, '#121820'],
    ...range(4).map((i): Cell => [0.2 + i * 0.17, 0.12, 0.09, 0.08, '#c6cfd8']),
    [side, 0.1, 0.1, 0.1, '#1f9d62'],
    [1 - side - 0.1, 0.1, 0.1, 0.1, '#8a5a12'],
  ]) +
  '</g>';

const BLADE = { w: 54, h: 140 };
const MAGAZINE = { w: 170, h: 50 };
const BRACKET = { w: 36, h: 66 };
/** Stamp a shape drawn at its natural size. */
const stampOf = (id: string, size: { w: number; h: number }, r: Rect) => stamp(id, r.x, r.y, r.w / size.w, r.h / size.h);

const TAPE_LABELS = ['#c23b3b', '#2b78d6', '#e0a526', '#2f9e56'];

/** Shapes that are surface detail, so the 3D face textures need them too. */
export const GEAR_TEXTURE_DEFS = [
  '<defs>',
  // Open honeycomb intake: steel web, daylight between.
  '<pattern id="rkHoney" width="6.93" height="12" patternUnits="userSpaceOnUse">',
  '<path d="M3.46 0V2L0 4V8L3.46 10V12M3.46 2L6.93 4V8L3.46 10" fill="none" stroke="#05070a" stroke-width="1.9"/>',
  '<path d="M3.46 0V2L0 4V8L3.46 10V12M3.46 2L6.93 4V8L3.46 10" fill="none" stroke="#65717f" stroke-width="1.05"/></pattern>',
  // Nylon bristles: uneven tufts, so the strip never reads as a printed barcode.
  '<pattern id="rkBristle" width="9" height="40" patternUnits="userSpaceOnUse">',
  cells([0.1, 1.4, 2.9, 4.1, 5.6, 6.9, 8].map((x, i): Cell => [x, 0, 0.75, 40, ['#3d4753', '#262e37', '#4b5664', '#1d242c'][i % 4]!])),
  '</pattern>',

  '<g id="rkFanDim"><circle r="1" fill="#0a0e13"/>',
  range(7).map((i) => `<path d="M.2 -.06C.5 -.46 .8 -.46 .96 -.2C.76 -.12 .5 .1 .26 .16Z" fill="#2f3945" transform="rotate(${((i * 360) / 7).toFixed(1)})"/>`).join(''),
  '<circle r=".3" fill="#1b222b"/><circle r=".3" fill="none" stroke="#4b5766" stroke-width=".04"/></g>',

  // Server blade: ejector levers top and bottom, two drives, a perforated door, controls.
  '<g id="rkBlade">',
  cells([
    [0, 0, 54, 140, '#27303a'], [0, 0, 1.2, 140, '#667383'], [52.6, 0, 1.4, 140, '#0c1015'], [0, 0, 54, 1.2, '#7b8897'],
    [6, 4, 42, 7, '#0a0e13'], [6, 4, 42, 5.8, '#8a96a4'], [6, 4, 42, 1.4, '#dce3ea'], [22, 6, 10, 2.4, '#1d6fd1'],
    [5, 14, 44, 11, '#0a0e13'], [5, 27, 44, 11, '#0a0e13'],
    ...[14, 27].flatMap((y): Cell[] => [[5.8, y + 0.8, 42.4, 9.4, '#38434f'], [5.8, y + 0.8, 42.4, 0.9, '#65717f'], [39.6, y + 0.8, 8.6, 9.4, '#8d99a7'], [42, y + 4, 3.6, 3, '#1d6fd1'],
      ...range(8).map((i): Cell => [8.4 + i * 3.7, y + 3, 1.9, 5, '#080b0f'])]),
    [5, 42, 44, 72, '#10161d'],
  ]),
  '<rect x="6" y="43" width="42" height="70" fill="url(#rkPerf)"/>',
  cells([
    [5, 42, 44, 0.8, '#000'], [5, 113.4, 44, 0.8, '#5a6675'],
    [6, 118, 17, 6.4, '#dfe5eb'], [7.4, 119.6, 11, 0.9, '#5b6675'], [7.4, 121.6, 8, 0.9, '#8f9aa7'],
    [6, 129, 42, 7, '#0a0e13'], [6, 129, 42, 5.8, '#8a96a4'], [6, 129, 42, 1.4, '#dce3ea'], [22, 131, 10, 2.4, '#1d6fd1'],
  ]),
  '<circle cx="43.4" cy="121.2" r="3.6" fill="#0a0e13"/><circle cx="43.4" cy="121.2" r="2.6" fill="#46525f"/><path d="M43.4 119.6V121.4" stroke="#7fe3d2" stroke-width=".8"/></g>',

  // Tape magazine: two rows of cartridges, bar-code labels out.
  '<g id="rkMag"><rect width="170" height="50" fill="#07090c"/>',
  range(16).map((i) => {
    const x = 2.5 + (i % 8) * 20.8;
    const y = i < 8 ? 2 : 26;
    return cells([
      [x, y, 19.4, 22, '#2a323c'], [x, y, 19.4, 1, '#566372'], [x + 1.6, y + 3, 16.2, 9, '#e9edf1'],
      ...range(6).map((k): Cell => [x + 2.8 + k * 1.75, y + 4.2, 0.95, 4, '#10151b']),
      [x + 14.2, y + 4.2, 2.6, 6.4, TAPE_LABELS[(i * 5) % 4]!], [x + 2.8, y + 9.4, 9, 1, '#6b7683'], [x + 6, y + 15, 7.4, 4, '#12171d'],
    ]);
  }).join(''),
  '</g>',

  // Full-height PCIe bracket with its exhaust grille and retaining tab.
  '<g id="rkPcie">',
  cells([[0, 0, 36, 66, '#8b96a2'], [0, 0, 1.2, 66, '#e2e8ee'], [34.8, 0, 1.2, 66, '#434d58'], [0, 0, 36, 1, '#e2e8ee'], [4, 10, 28, 50, '#0a0e13']]),
  ...range(8).map((i) => cells([[4, 14.6 + i * 5.8, 28, 1.7, '#7a8592'], [4, 14.6 + i * 5.8, 28, 0.6, '#b9c3cd']])),
  cells([[10.2, 10, 1.5, 50, '#7a8592'], [17.3, 10, 1.5, 50, '#7a8592'], [24.4, 10, 1.5, 50, '#7a8592'], [11, 3, 14, 4, '#1d6fd1'], [11, 3, 14, 1, '#7fb1ee']]),
  '</g>',

  '<g id="rkUsb">',
  cells([[0, 0, 1, 1, '#c9d1da'], [0.09, 0.2, 0.82, 0.62, '#07090d'], [0.15, 0.24, 0.7, 0.26, '#2468c4']]),
  '</g>',
  '</defs>',
].join('');

/** Shapes the 3D room builds as real sockets, so its textures leave them out. */
const SOCKET_DEFS = [
  '<defs>',
  slotShape('rkSlot', 0.08),
  slotShape('rkSlotQ', 0.055),
  // Duplex LC coupler. The plastic takes its colour from the <use>, one shape for every mode.
  '<g id="rkLc"><rect width="1" height="1" rx=".07"/>',
  cells([[0, 0, 1, 0.12, '#fff', 0.45], [0, 0.88, 1, 0.12, '#000', 0.35], [0.485, 0.14, 0.03, 0.72, '#000', 0.3]]),
  ...[0.09, 0.53].map((x) =>
    cells([[x, 0.24, 0.38, 0.58, '#05070a'], [x + 0.12, 0.13, 0.14, 0.13, '#05070a'], [x, 0.74, 0.38, 0.08, '#fff', 0.14]]) +
    `<ellipse cx="${x + 0.19}" cy=".53" rx=".085" ry=".125" fill="#e9eef3"/><ellipse cx="${x + 0.19}" cy=".53" rx=".032" ry=".048" fill="#39434f"/>`,
  ),
  '</g>',
  '<g id="rkC19"><path d="M.06 .12H.94V.76L.84 .9H.16L.06 .76Z" fill="#05070a"/>',
  cells([[0.4, 0.22, 0.2, 0.12, '#8894a2'], [0.14, 0.54, 0.24, 0.12, '#8894a2'], [0.62, 0.54, 0.24, 0.12, '#8894a2']]),
  '</g>',
  '</defs>',
].join('');

export const GEAR_PART_DEFS = GEAR_TEXTURE_DEFS + SOCKET_DEFS;

const tagged = (fx: string, x: number, y: number, w: number, h: number, fill: string, extra = '') =>
  `<rect data-fx="${fx}" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${fill}"${extra}/>`;

/** A pluggable port at exactly the rect hit-testing uses: SFP, or the wide QSFP. */
export function slotPart(r: Rect, quad: boolean): string {
  return tagged('optic', r.x, r.y, r.w, r.h, '#7f8a97', ' rx="0.6"') + stamp(quad ? 'rkSlotQ' : 'rkSlot', r.x, r.y, r.w, r.h);
}

/** A duplex fibre coupler, in its mode's plastic. */
export function couplerPart(r: Rect, color: string): string {
  return tagged('coupler', r.x, r.y, r.w, r.h, color, ' rx="0.8"') + stamp('rkLc', r.x, r.y, r.w, r.h, ` fill="${color}"`);
}

export function c19Part(r: Rect): string {
  return tagged('outlet', r.x, r.y, r.w, r.h, '#39434f', ' data-iec="19" rx="1.2" stroke="#8c98a6" stroke-width="0.6"') + stamp('rkC19', r.x, r.y, r.w, r.h);
}

export function usbPart(x: number, y: number, w = 8.4, h = 4.2): string {
  return stamp('rkUsb', x, y, w, h);
}

/** A removable module's sheet-metal front: the 3D gear gives it a folded rim. */
export function modulePart(r: Rect, fill = '#1c232c'): string {
  if (r.w < 3 || r.h < 3) return '';
  return (
    tagged('module', r.x, r.y, r.w, r.h, fill, ' rx="1.2" stroke="#06090c" stroke-width="0.8"') +
    `<path d="M${n(r.x + 1)} ${n(r.y + 0.9)}H${n(r.x + r.w - 1)}" stroke="#fff" stroke-opacity="0.24" stroke-width="0.7"/>`
  );
}

/** A pull handle or lever standing off the face. */
export function barPart(x: number, y: number, w: number, h: number, fill = '#97a3b1'): string {
  if (w < 0.8 || h < 0.8) return '';
  const r = Math.min(w, h) / 2;
  const lit = w > h
    ? `M${n(x + r)} ${n(y + h * 0.28)}H${n(x + w - r)}`
    : `M${n(x + w * 0.28)} ${n(y + r)}V${n(y + h - r)}`;
  return (
    `<rect x="${n(x + 0.5)}" y="${n(y + 0.9)}" width="${n(w)}" height="${n(h)}" rx="${n(r)}" fill="#000" fill-opacity="0.45"/>` +
    tagged('bar', x, y, w, h, fill, ` rx="${n(r)}"`) +
    `<path d="${lit}" stroke="#fff" stroke-opacity="0.55" stroke-width="${n(Math.max(0.5, Math.min(w, h) * 0.24))}" stroke-linecap="round"/>`
  );
}

/** A recessed push button with a lit ring. */
export function buttonPart(cx: number, cy: number, r: number, ring: string): string {
  return `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r + 0.9)}" fill="#0a0e12"/><circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="#3a4551" stroke="${ring}" stroke-width="0.8"/>`;
}

/** Hot-swap supply: mains inlet, fan, pull handle, status light. */
export function supplyPart(r: Rect): string {
  const cy = r.y + r.h / 2;
  const fan = Math.min(r.h > 30 ? 13 : 10, r.h / 2 - 3, (r.w - 34) / 2);
  const out = [
    tagged('supply', r.x, r.y, r.w, r.h, '#1a212a', ' rx="1.4" stroke="#566372" stroke-width="0.8"'),
    `<path d="M${n(r.x + 1.2)} ${n(r.y + 1)}H${n(r.x + r.w - 1.2)}" stroke="#fff" stroke-opacity="0.22" stroke-width="0.7"/>`,
  ];
  if (r.w >= 40 && r.h > 15) {
    out.push(inletPart(r.x + 6, cy - 5));
    if (fan >= 4) out.push(fanPart(r.x + 24 + (r.w - 34) / 2, cy, fan));
    out.push(barPart(r.x + r.w - 7, r.y + r.h * 0.2, 2.6, r.h * 0.6));
    out.push(ledPart(r.x + 5, r.y + 4, 'url(#rkLedG)', 1.2));
  } else if (r.w >= 18) out.push(inletPart(r.x + r.w / 2 - 7, cy - 5));
  return out.join('');
}

/** A C14 mains inlet with its three pins. */
export function inletPart(x: number, y: number): string {
  return (
    `<rect x="${n(x)}" y="${n(y)}" width="14" height="10" rx="1" fill="#04060a" stroke="#6b7786" stroke-width="0.6"/>` +
    `<path d="M${n(x + 7)} ${n(y + 2)}v2.6M${n(x + 3.8)} ${n(y + 5.4)}v2.6M${n(x + 10.2)} ${n(y + 5.4)}v2.6" stroke="#c3ccd6" stroke-width="1.1"/>`
  );
}

export function bladePart(r: Rect): string {
  if (r.w < 3 || r.h < 6) return '';
  const sx = r.w / BLADE.w;
  const sy = r.h / BLADE.h;
  return (
    tagged('blade', r.x, r.y, r.w, r.h, '#27303a', ' rx="0.8" stroke="#030507" stroke-width="0.9"') +
    stampOf('rkBlade', BLADE, r) +
    (sx > 0.5 ? ledPart(r.x + 28.5 * sx, r.y + 121.2 * sy, 'url(#rkLedG)', 1.3) : '')
  );
}

export function magazinePart(r: Rect): string {
  return stampOf('rkMag', MAGAZINE, r);
}

export function bracketPart(r: Rect): string {
  return tagged('bracket', r.x, r.y, r.w, r.h, '#8b96a2', ' stroke="#0a0e13" stroke-width="0.7"') + stampOf('rkPcie', BRACKET, r);
}

/** Honeycomb intake with the fan wall just visible behind it. */
export function intakePart(r: Rect, fans: number): string {
  const rad = Math.min(r.h / 2 - 1.5, r.w / fans / 2 - 2);
  let out = tagged('intake', r.x, r.y, r.w, r.h, '#05070a', ' rx="1.6" stroke="#000" stroke-width="0.8"');
  if (rad > 5)
    out += range(fans).map((i) => `<use href="#rkFanDim" transform="translate(${n(r.x + (r.w * (i + 0.5)) / fans)} ${n(r.y + r.h / 2)}) scale(${rad.toFixed(2)})"/>`).join('');
  return `${out}<rect x="${n(r.x)}" y="${n(r.y)}" width="${n(r.w)}" height="${n(r.h)}" rx="1.6" fill="url(#rkHoney)"/>`;
}

/** 3.5" carrier lying flat: perforated front, ejector lever at its right end. */
export function carrierPart(r: Rect): string {
  if (r.w < 5 || r.h < 4) return '';
  const lever = Math.min(16, r.w * 0.2);
  const lx = r.x + r.w - lever - 1.4;
  return (
    tagged('drive', r.x, r.y, r.w, r.h, '#2f3842', ' rx="1" stroke="#05070a" stroke-width="0.8"') +
    `<path d="M${n(r.x + 1)} ${n(r.y + 0.8)}H${n(r.x + r.w - 1)}" stroke="#fff" stroke-opacity="0.28" stroke-width="0.7"/>` +
    `<rect x="${n(r.x + 3)}" y="${n(r.y + 3)}" width="${n(Math.max(1, r.w - lever - 8))}" height="${n(Math.max(1, r.h - 6))}" rx="0.8" fill="url(#rkPerf)"/>` +
    `<rect x="${n(lx)}" y="${n(r.y + 1.6)}" width="${n(lever)}" height="${n(r.h - 3.2)}" rx="1" fill="#8e9aa8"/>` +
    `<path d="M${n(lx + 0.6)} ${n(r.y + 2)}V${n(r.y + r.h - 2)}" stroke="#e7edf3" stroke-width="0.9"/>` +
    `<rect x="${n(lx + lever * 0.32)}" y="${n(r.y + r.h * 0.34)}" width="${n(lever * 0.42)}" height="${n(r.h * 0.32)}" rx="0.7" fill="#1d6fd1"/>` +
    (r.w > 40 ? ledPart(r.x + 6, r.y + r.h - 4, 'url(#rkLedG)', 1.1) : '')
  );
}
