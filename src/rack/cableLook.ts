/**
 * How each family of cable is drawn, so that they can be told apart without colour: by width,
 * by what runs along them, by their plugs and by a small sign. The colour stays the person's.
 * One place for the single rack, the row, the exports and print; 3D takes its sizes from here.
 *
 *   copper    round, RJ45 plug             stacking  wide and flat, ribbed, big shell
 *   fibre     thin twin cord, duplex plug  power     thick, moulded plug, feed A or B on it
 *   DAC       round with metal shells      console   flat and light, dashed edge
 *   AOC       thin with metal shells       coax      round with a ring and a nut
 *   breakout  a bundle with metal shells   USB, telephone: thin, their own small plugs
 *
 * Literal colours and plain SVG strings, like the rest of the rack art, so that it exports and
 * prints as it looks. Shared by the live scenes through dangerouslySetInnerHTML: every value
 * that goes in is a number, a fixed string or a colour that safeColor has passed.
 */
import { cableFacts, cableModules, cableWords, FAMILIES, type CableFacts, type CableFamily } from '@/model/cableKind';
import { safeColor } from '@/model/schema';
import type { Device, RackCable } from '@/model/types';
import { colourOfKind } from './cableColors';
import { plugPart } from './faceParts';

interface Look {
  /** Width of the jacket. */
  w: number;
  /** What runs along it: a line of this colour, width and dash pattern over the jacket. */
  over?: { color: string; w: number; dash?: string; opacity?: number }[];
  /** Flat cables have square ends. */
  flat?: true;
  /** Radius in the 3D room. */
  r: number;
}

const DARK = '#0b1220';
const LOOKS: Record<CableFamily, Look> = {
  copper: { w: 3, over: [{ color: '#ffffff', w: 0.8, opacity: 0.45 }], r: 2.9 },
  unknown: { w: 3, over: [{ color: '#ffffff', w: 0.8, opacity: 0.45 }], r: 2.9 },
  // Two thin cords side by side: the gap between them is the line.
  fibre: { w: 2.6, over: [{ color: DARK, w: 0.7, opacity: 0.85 }], r: 1.9 },
  dac: { w: 3.8, over: [{ color: DARK, w: 1.2, opacity: 0.4 }, { color: '#ffffff', w: 0.6, opacity: 0.6 }], r: 3.2 },
  aoc: { w: 2, over: [{ color: '#ffffff', w: 0.9, dash: '1.5 5', opacity: 0.95 }], r: 1.9 },
  breakout: { w: 4.6, over: [{ color: DARK, w: 2.4, opacity: 0.55 }, { color: '#ffffff', w: 0.8, opacity: 0.8 }], r: 3.6 },
  stacking: { w: 7, flat: true, over: [{ color: DARK, w: 7, dash: '1 4', opacity: 0.45 }, { color: '#ffffff', w: 1, opacity: 0.5 }], r: 4.6 },
  power: { w: 5.2, over: [{ color: '#ffffff', w: 1, opacity: 0.4 }], r: 4.1 },
  console: { w: 4, flat: true, over: [{ color: DARK, w: 1.2, dash: '7 3', opacity: 0.6 }], r: 2.6 },
  coax: { w: 3.8, over: [{ color: '#ffffff', w: 1.4, dash: '0.1 5', opacity: 0.9 }], r: 3.4 },
  usb: { w: 2.6, over: [{ color: DARK, w: 0.8, dash: '3 3', opacity: 0.6 }], r: 2.3 },
  phone: { w: 2, over: [{ color: DARK, w: 2, dash: '1 3', opacity: 0.5 }], r: 1.8 },
};
export const cableRadius = (family: CableFamily): number => LOOKS[family].r;

/** With more cables than this in view the signs would cover the gear: then only the picked one has its own. */
export const SIGNS_UP_TO = 60;

/** What a scene needs to know about one cable. Worked out once for all of them. */
export interface CableView {
  family: CableFamily;
  color: string;
  /** One letter; for a power cord the feed it comes from, when a strip says so. */
  sign: string;
  /** Kind, length, ends and modules, for the tooltip. */
  title: string;
  dim?: true;
  hide?: true;
}
export type FamilyView = Partial<Record<CableFamily, 'dim' | 'hide'>>;

/** For "colour by kind": copper has no colour of its own when it goes by turns. */
export const kindColour = (f: Pick<CableFacts, 'kind' | 'family'>): string => colourOfKind(f.kind) || (f.family === 'unknown' ? '#94a3b8' : '#2563eb');

/** The feed a power cord comes from: the strip's or the UPS's. */
export function feedOfCord(f: CableFacts, deviceOf: (id: string) => Device | undefined, c: Pick<RackCable, 'aEnd' | 'bEnd'>): 'A' | 'B' | undefined {
  if (f.family !== 'power') return undefined;
  const source = [c.aEnd, c.bEnd].map((e) => deviceOf(e.deviceId)).find((d) => d?.type === 'ups');
  return source ? (source.powerFeed === 'B' ? 'B' : 'A') : undefined;
}

export function cableTitle(c: RackCable, f: CableFacts, deviceOf: (id: string) => Device | undefined): string {
  const end = (e: RackCable['aEnd'], p: CableFacts['a']) => `${deviceOf(e.deviceId)?.name ?? '?'} ${p?.iface.name ?? ''}`.trim();
  const feed = feedOfCord(f, deviceOf, c);
  return [
    `${c.label ? `${c.label}: ` : ''}${cableWords(f)}${feed ? `, feed ${feed}` : ''}${c.lengthFt ? `, ${c.lengthFt} ft` : ''}`,
    `${end(c.aEnd, f.a)} to ${end(c.bEnd, f.b)}`,
    ...cableModules(f),
    ...(c.asIs ? ['Joined as it is'] : []),
  ].join('\n');
}

export function cableViews(
  cables: readonly RackCable[],
  devices: readonly Device[],
  opts: { families?: FamilyView; byKind?: boolean } = {},
): Map<string, CableView> {
  const byId = new Map(devices.map((d) => [d.id, d]));
  const deviceOf = (id: string) => byId.get(id);
  return new Map(
    cables.map((c) => {
      const f = cableFacts(c, deviceOf);
      const how = opts.families?.[f.family];
      return [c.id, {
        family: f.family,
        color: opts.byKind ? kindColour(f) : safeColor(c.color, '#64748b'),
        sign: feedOfCord(f, deviceOf, c) ?? FAMILIES[f.family].sign,
        title: cableTitle(c, f, deviceOf),
        ...(how === 'dim' ? { dim: true as const } : how === 'hide' ? { hide: true as const } : {}),
      }];
    }),
  );
}

const n = (v: number) => v.toFixed(1);

/** The run itself: shadow, a light edge so that it reads on dark and on light, jacket, texture. */
export function cableRun(d: string, v: Pick<CableView, 'family' | 'color'>, opts: { wider?: number; /** Zoomed far out: the run and nothing on it. */ plain?: boolean } = {}): string {
  const look = LOOKS[v.family];
  const w = look.w + (opts.wider ?? 0);
  const cap = look.flat ? 'butt' : 'round';
  const path = (stroke: string, width: number, more = '') => `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${n(width)}" stroke-linecap="${cap}"${more} pointer-events="none"/>`;
  if (opts.plain) return path('#f8fafc', w + 2.2, ' opacity="0.84"') + path(v.color, w);
  return (
    path('#020617', w + 4, ' opacity="0.26" transform="translate(0.6 2.2)"') +
    path('#f8fafc', w + 2.2, ' opacity="0.84"') +
    path(v.color, w) +
    (look.over ?? []).map((o) => path(o.color, Math.min(o.w, w), `${o.dash ? ` stroke-dasharray="${o.dash}"` : ''}${o.opacity ? ` opacity="${o.opacity}"` : ''}`)).join('')
  );
}

const box = (x: number, y: number, w: number, h: number, fill: string, rx = 0.8, more = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}"${more}/>`;
const EDGE = ' stroke="#0a0e12" stroke-width="0.7"';

/** The plug at an end, in the jack it is in. Each fits the smallest pitch of its own ports. */
export function cablePlug(x: number, y: number, v: Pick<CableView, 'family' | 'color' | 'sign'>, scale = 1): string {
  const at = (inner: string) => `<g transform="translate(${n(x)} ${n(y)})${scale === 1 ? '' : ` scale(${scale})`}" pointer-events="none">${inner}</g>`;
  const shell = (w: number) => box(-w / 2, -4.2, w, 8.4, '#c9d2dc', 1, EDGE) + box(-w / 2 + 1, -3.2, w - 2, 1.5, '#ffffff', 0.5, ' opacity="0.7"') + box(-w / 2 + 1.4, 0, w - 2.8, 2.9, v.color, 0.8);
  switch (v.family) {
    case 'fibre':
      return at([-3.1, 0.3].map((dx) => box(dx, -3.6, 2.8, 7.2, v.color, 0.7, EDGE) + box(dx + 0.8, -3.6, 1.2, 2.2, '#f8fafc', 0.3)).join(''));
    case 'dac': return at(shell(12));
    case 'aoc': return at(shell(9.5));
    case 'breakout': return at(shell(13) + [-3, 0, 3].map((dx) => box(dx - 0.4, -4.2, 0.8, 4, DARK, 0)).join(''));
    case 'stacking':
      return at(box(-9, -4.6, 18, 9.2, '#aab4bf', 1.2, EDGE) + box(-7.6, -3.2, 15.2, 3, DARK, 0.6) + box(-7.6, 1, 15.2, 2.2, v.color, 0.6));
    case 'power':
      return at(
        `<path d="M-5 -4.6H5V2.6L3 5H-3L-5 2.6Z" fill="${v.color}"${EDGE}/>` +
          `<path d="M-5 -4.6H5V2.6L3 5H-3L-5 2.6Z" fill="none" stroke="#f8fafc" stroke-opacity="0.75" stroke-width="0.7" transform="scale(0.82)"/>` +
          `<text y="2.4" text-anchor="middle" font-family="ui-sans-serif,system-ui,sans-serif" font-size="6.4" font-weight="800" fill="#ffffff" stroke="#0a0e12" stroke-width="1.2" paint-order="stroke">${v.sign}</text>`,
      );
    case 'coax':
      return at(`<circle r="4.6" fill="#c9d2dc"${EDGE}/><circle r="2.6" fill="${v.color}"/><circle r="0.9" fill="#f8fafc"/>`);
    case 'usb':
      return at(box(-4.6, -2.4, 9.2, 4.8, '#c9d2dc', 0.7, EDGE) + box(-3.4, -1.2, 6.8, 2.4, v.color, 0.3));
    case 'console':
      return at(box(-4.6, -3.4, 9.2, 6.8, '#e7f4fb', 1, EDGE) + `<path d="M-2.4 -1.4L-0.4 0.2L-2.4 1.8M0.4 1.8H2.6" fill="none" stroke="${DARK}" stroke-width="1"/>`);
    case 'phone':
      return at(box(-3, -2.8, 6, 5.6, '#eef2f6', 0.8, EDGE) + box(-1.8, -1.6, 3.6, 3.2, v.color, 0.6));
    default:
      return plugPart(x, y, v.color, scale);
  }
}

/** The sign: one letter in a small tag, for black and white and for anyone who doesn't see the colour. */
export function cableSign(x: number, y: number, v: Pick<CableView, 'sign'>): string {
  if (!v.sign) return '';
  return (
    `<g transform="translate(${n(x)} ${n(y)})" pointer-events="none" data-cable-sign="1"><rect x="-5" y="-5" width="10" height="10" rx="2.6" fill="#0f172a" stroke="#f8fafc" stroke-width="0.9"/>` +
    `<text y="2.7" text-anchor="middle" font-family="ui-sans-serif,system-ui,sans-serif" font-size="7.4" font-weight="700" fill="#f8fafc">${v.sign === '>' ? '&gt;' : v.sign}</text></g>`
  );
}

/** A short piece of the cable with its plug, for legends and lists. 34 by 14. */
export const cableSwatch = (v: Pick<CableView, 'family' | 'color' | 'sign'>): string => cableRun('M10 7H32', v) + cablePlug(9, 7, v);
