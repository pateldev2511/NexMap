/**
 * What a cable is: copper, fibre, direct-attach, power and so on. Worked out from its two ends
 * unless somebody said so (`RackCable.kind`). What is worked out is never stored, so an older
 * project stays as it is, and a cable follows its ports when they change.
 *
 * Sources of the lengths, the same table as in the desktop app:
 *  - Copper: TIA-568 and IEEE 802.3ab, 802.3bz and 802.3an, 100 m. Cat 6 at 10G: TIA TSB-155,
 *    55 m. Cat 8 at 25G and 40G: IEEE 802.3bq, 30 m.
 *  - Multimode fibre: IEEE 802.3z, 802.3ae, 802.3ba, 802.3bm, 802.3by, 802.3cd and 802.3cm.
 *    Fibre Channel: FC-PI-5 and FC-PI-6. OM5 goes as far as OM4 at the one wavelength these use.
 *  - Single-mode fibre: the "LR" kinds of IEEE 802.3, 10 km.
 *  - Direct attach: SFF-8431, 7 m at 10G; IEEE 802.3by and 802.3bj, 5 m; 802.3ba, 7 m at 40G;
 *    802.3cd, 3 m at 50G for each lane. Active optical cables are sold up to 100 m.
 *  - USB 2.0: 5 m. RS-232 at the usual speeds: 15 m.
 */
import { bareConnector, connector, endAt, linkGig, portGig, type Connector, type PortAt } from './portFit';
import { findModule, moduleName } from './modules';
import type { Device, RackCable } from './types';

export type CableFamily = 'copper' | 'fibre' | 'dac' | 'aoc' | 'breakout' | 'stacking' | 'power' | 'console' | 'coax' | 'usb' | 'phone' | 'unknown';

/** Each family's name and its sign: one letter on the cable, which needs no colour. */
export const FAMILIES: Record<CableFamily, { label: string; sign: string }> = {
  copper: { label: 'Copper', sign: 'C' },
  fibre: { label: 'Fibre', sign: 'F' },
  dac: { label: 'DAC', sign: 'D' },
  aoc: { label: 'AOC', sign: 'A' },
  breakout: { label: 'Breakout', sign: '4' },
  stacking: { label: 'Stacking', sign: 'S' },
  power: { label: 'Power cord', sign: 'P' },
  console: { label: 'Console', sign: '>' },
  coax: { label: 'Coax', sign: 'X' },
  usb: { label: 'USB', sign: 'U' },
  phone: { label: 'Telephone', sign: 'T' },
  unknown: { label: 'Not known', sign: '' },
};
export const CABLE_FAMILIES = Object.keys(FAMILIES) as CableFamily[];

/** Every kind a cable can be said to be: `[name, family]` by the word the file keeps. */
const KINDS = {
  cat5e: ['Cat 5e', 'copper'],
  cat6: ['Cat 6', 'copper'],
  cat6a: ['Cat 6A', 'copper'],
  cat8: ['Cat 8', 'copper'],
  om3: ['OM3 fibre', 'fibre'],
  om4: ['OM4 fibre', 'fibre'],
  om5: ['OM5 fibre', 'fibre'],
  os2: ['OS2 fibre', 'fibre'],
  dac: ['DAC', 'dac'],
  aoc: ['AOC', 'aoc'],
  breakout: ['Breakout cable', 'breakout'],
  stacking: ['Stacking cable', 'stacking'],
  power: ['Power cord', 'power'],
  console: ['Console cable', 'console'],
  coax: ['Coax', 'coax'],
  usb: ['USB cable', 'usb'],
  phone: ['Telephone lead', 'phone'],
} as const;
export type CableKind = keyof typeof KINDS;
export const CABLE_KINDS = Object.keys(KINDS) as CableKind[];

const isKind = (v: unknown): v is CableKind => typeof v === 'string' && Object.hasOwn(KINDS, v);
/** "Cat 6A", "OM4 fibre". A word this version doesn't know is shown as it is. */
export const kindName = (k: string | undefined): string => (isKind(k) ? KINDS[k][0] : k ?? 'Cable');
export const familyOf = (k: string | undefined): CableFamily => (isKind(k) ? KINDS[k][1] : 'unknown');

/** The kind a word from another program or a spreadsheet names. */
export function parseCableKind(text: string): CableKind | undefined {
  const t = text.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!t) return undefined;
  const exact = CABLE_KINDS.find((k) => k === t || KINDS[k][0].toLowerCase().replace(/[^a-z0-9]/g, '') === t);
  if (exact) return exact;
  // The words of NetBox come among these.
  const has: [RegExp, CableKind][] = [
    [/cat5/, 'cat5e'], [/cat6a|cat7/, 'cat6a'], [/cat6/, 'cat6'], [/cat8/, 'cat8'],
    [/om3/, 'om3'], [/om5/, 'om5'], [/om4|mmf|multimode/, 'om4'], [/smf|singlemode|os[12]/, 'os2'],
    [/dac|directattach|twinax/, 'dac'], [/aoc|activeoptical/, 'aoc'], [/breakout/, 'breakout'], [/stack/, 'stacking'],
    [/power/, 'power'], [/console|rollover|serial/, 'console'], [/coax/, 'coax'], [/usb/, 'usb'], [/telephone|phone|rj11/, 'phone'],
  ];
  return has.find(([re]) => re.test(t))?.[1];
}

export const FT_PER_M = 3.28084;

/** Steps of `[up to this many gigabits, metres]`; past the last one a kind isn't made for the speed. */
const REACH: Partial<Record<CableKind, readonly (readonly [number, number])[]>> = {
  cat5e: [[5, 100]],
  cat6: [[5, 100], [10, 55]],
  cat6a: [[10, 100]],
  cat8: [[10, 100], [40, 30]],
  om3: [[2.5, 550], [8.5, 150], [10, 300], [16, 100], [32, 70], [40, 100], [400, 70]],
  om4: [[2.5, 550], [8.5, 190], [10, 400], [16, 125], [32, 100], [40, 150], [400, 100]],
  om5: [[2.5, 550], [8.5, 190], [10, 400], [16, 125], [32, 100], [40, 150], [400, 100]],
  os2: [[Infinity, 10_000]],
  dac: [[10, 7], [32, 5], [40, 7], [50, 3], [100, 5], [800, 3]],
  breakout: [[10, 7], [32, 5], [800, 3]],
  aoc: [[Infinity, 100]],
  usb: [[Infinity, 5]],
  console: [[Infinity, 15]],
};

/**
 * What is sold, or a rule of thumb, and no limit of a standard, so it is said with "usually".
 * DAC: Cisco c78-455693 has 5 m without power and 7 and 10 m with it at 10G. AOC: up to 100 m
 * by FS's data sheet of 100G cables. USB 2.0: Oracle's guide to USB devices. RS-232: 50 feet
 * at 19,200 baud, and more when slower.
 */
const USUAL: readonly string[] = ['dac', 'aoc', 'breakout', 'usb', 'console'];

/** How far a kind goes at a speed, in metres. 0: not made for it. Undefined: nobody can say. */
export function reachM(kind: string | undefined, gig: number): number | undefined {
  const steps = isKind(kind) ? REACH[kind] : undefined;
  if (!steps) return undefined;
  const found = steps.find(([most]) => (gig || 1) <= most)?.[1];
  return found ?? (familyOf(kind) === 'copper' ? 0 : undefined);
}

/** What the cable between two ports is, going by the ports. Undefined when neither end tells. */
export function kindBetween(a: PortAt, b: PortAt, lengthM?: number): CableKind | undefined {
  const [x, y] = [connector(a), connector(b)];
  const any = (is: Connector['is']) => x.is === is || y.is === is;
  if (any('power')) return 'power';
  if (any('stack')) return 'stacking';
  if (any('coax')) return 'coax';
  if (any('phone')) return 'phone';
  if (any('usb') || [x, y].some((c) => c.is === 'console' && c.shape === 'USB')) return 'usb';
  if (any('console')) return 'console';
  const gig = linkGig(a, b) || portGig(a) || portGig(b);
  if (any('fibre')) return [x, y].some((c) => c.is === 'fibre' && c.mode === 'single-mode') ? 'os2' : 'om4';
  // What a cage is made for says nothing about copper: only a jack with a speed counts, and a
  // copper module that is known. A 10G one asks for Cat 6A.
  const speeds = [a, b].map((p) => (['cage', 'wide-cage'].includes(bareConnector(p).is) && !findModule(p.iface.module) ? 0 : portGig(p))).filter(Boolean);
  const over = speeds.length ? Math.min(...speeds) : 0;
  const copper = over > 10 ? 'cat8' : over >= 10 ? 'cat6a' : 'cat6';
  if (any('rj45')) return copper;
  const takesModule = (c: Connector) => c.is === 'cage' || c.is === 'wide-cage' || (c.is === 'network' && !!c.fast);
  const attached = lengthM !== undefined && lengthM > (reachM('dac', gig) ?? 7) + 0.01 ? 'aoc' : 'dac';
  if ((x.is === 'cage' && y.is === 'wide-cage') || (x.is === 'wide-cage' && y.is === 'cage')) return 'breakout';
  if (takesModule(x) && takesModule(y)) return attached;
  if (any('network')) return copper;
  return any('cage') || any('wide-cage') ? attached : undefined;
}

/** What the plug at a port is called: "C14" goes into a C13 outlet, "LC" into an LC port. */
function plugAt(c: Connector): string | undefined {
  switch (c.is) {
    case 'power': {
      if (!c.flow || !c.size || c.size === 'dc') return undefined;
      if (c.size === 'wall') return 'wall plug';
      return c.flow === 'out' ? `C${Number(c.size.slice(1)) + 1}` : c.size;
    }
    case 'fibre': case 'coax': return c.plug;
    case 'cage': return c.size;
    case 'wide-cage': return c.size;
    default: return undefined;
  }
}

/** The two plugs, where the ends are known and say something that the kind doesn't. */
function plugsOf(a: PortAt, b: PortAt): [string, string] | undefined {
  const ends = [connector(a), connector(b)] as const;
  const out = ends.map(plugAt);
  // An outlet that doesn't say its size takes the usual cord for the inlet, and back.
  ends.forEach((c, i) => {
    const far = ends[1 - i]!;
    if (out[i] || c.is !== 'power' || far.is !== 'power' || !far.flow || !far.size || far.size === 'dc' || far.size === 'wall') return;
    out[i] = plugAt({ is: 'power', flow: far.flow === 'out' ? 'in' : 'out', size: far.size });
  });
  return out[0] && out[1] ? [out[0], out[1]] : undefined;
}

export interface CableFacts {
  /** Undefined when nothing is known of either end. */
  kind?: string;
  family: CableFamily;
  /** Somebody said so; else it is worked out from the ends. */
  said: boolean;
  plugs?: [string, string];
  /** The speed of the slower end, if both say; else 0. */
  gig: number;
  a?: PortAt;
  b?: PortAt;
}
type DeviceOf = (id: string) => Device | undefined;

export function cableFacts(c: Pick<RackCable, 'aEnd' | 'bEnd' | 'kind' | 'lengthFt'>, deviceOf: DeviceOf): CableFacts {
  const [a, b] = [endAt(deviceOf, c.aEnd), endAt(deviceOf, c.bEnd)];
  const said = typeof c.kind === 'string' && c.kind.trim() ? c.kind : undefined;
  const kind = said ?? (a && b ? kindBetween(a, b, c.lengthFt ? c.lengthFt / FT_PER_M : undefined) : undefined);
  return { ...(kind ? { kind } : {}), family: familyOf(kind), said: !!said, plugs: a && b && plugsOf(a, b), gig: a && b ? linkGig(a, b) : 0, a, b };
}

/** "Power cord, C14 to C13", "OM4 fibre, LC to SC", "Cat 6A". */
export function cableWords(f: CableFacts): string {
  const name = kindName(f.kind);
  if (!f.plugs) return name;
  const [a, b] = f.plugs;
  if (a !== b) return `${name}, ${a} to ${b}`;
  return f.family === 'dac' || f.family === 'aoc' ? `${name}, ${a}` : name;
}

/** The modules at a cable's two ends, by name. */
export const cableModules = (f: CableFacts): string[] => [f.a, f.b].flatMap((p) => (p?.iface.module ? [moduleName(p.iface)] : []));

export const metres = (m: number): string => (m >= 1000 ? `${m / 1000} km` : `${m} m`);

/**
 * What to say of a run that is too long for its kind and speed, or of a kind that isn't made
 * for the speed. Lengths are rounded up to what is sold, so a run has to be clearly over.
 */
export function tooLong(c: Pick<RackCable, 'lengthFt'>, f: CableFacts): string | null {
  const most = reachM(f.kind, f.gig);
  const speed = f.gig ? ` at ${f.gig < 1 ? `${Math.round(f.gig * 1000)}M` : `${f.gig}G`}` : '';
  if (most === undefined) return null;
  if (most === 0) return `${kindName(f.kind)} isn't made for${speed.replace(' at', '')}.`;
  if (!c.lengthFt || c.lengthFt <= 0) return null;
  // A module can be the shorter limit: 30 m for 10G over copper out of a cage, 5 km for 1G LX.
  const modules = [f.a, f.b].map((p) => findModule(p?.iface.module)).map((m) => (m?.key === '10gbase-t' && f.gig >= 10 ? 30 : f.family === 'fibre' && m?.singleM ? m.singleM : Infinity));
  const reach = Math.min(most, ...modules);
  const long = c.lengthFt / FT_PER_M;
  if (long <= reach + 0.35) return null;
  const instead: Partial<Record<string, string>> = {
    cat5e: ' Use Cat 6A, or fibre for a longer run.',
    cat6: ' Use Cat 6A, or fibre for a longer run.',
    dac: ' Use an active optical cable, or modules and fibre.',
    breakout: ' Use an active optical cable, or modules and fibre.',
    om3: ' Use OM4, or single-mode fibre for a longer run.',
    om4: ' Use single-mode fibre.',
    om5: ' Use single-mode fibre.',
    aoc: ' Use single-mode fibre.',
  };
  return `${reach < most ? `${kindName(f.kind)} with these modules` : `${kindName(f.kind)}${speed}${USUAL.includes(f.kind ?? '') ? ' usually' : ''}`} reaches ${metres(reach)}, and this run is ${long.toFixed(1)} m.${reach < most ? '' : instead[f.kind ?? ''] ?? ''}`;
}
