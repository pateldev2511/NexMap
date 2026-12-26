/**
 * What plugs into what. One answer for every place that joins two ports: the rack's cable
 * tools, its connect window and patching, the ports a link names, imports and the checks.
 *
 * It reads the module in the port, then its kind, then its name, its speed and the device it
 * is on, and says no only when both ends are known and can't be joined. A port it can't place
 * fits anything: a wrong "no" stops someone from recording a cable that is really there.
 *
 * There are three answers: it fits, it fits with something in between, and it doesn't. What
 * goes in between is in between.ts, and what each cable is and how far it goes in
 * cableKind.ts. The desktop app has the same table (its crates/engine/src/fit.rs).
 *
 * In `model/` because the checks need it, and the model never imports from `rack/`.
 */
import { findModule, inPort } from './modules';
import type { Device, Interface } from './types';

/** Sizes that have to match: each is an outlet and the inlet that goes with it (IEC 60320-1). */
export type PowerSize = 'C5' | 'C7' | 'C13' | 'C15' | 'C19' | 'wall' | 'dc';
export type CageSize = 'SFP' | 'SFP+' | 'SFP28' | 'SFP56';
export type WideSize = 'QSFP+' | 'QSFP28' | 'QSFP56' | 'QSFP-DD' | 'OSFP';
export type FibrePlug = 'LC' | 'SC' | 'ST' | 'FC' | 'MPO';
export type FibreMode = 'single-mode' | 'multimode';
export type CoaxPlug = 'F' | 'BNC' | 'SMA' | 'N';

export interface PowerConnector {
  is: 'power';
  /** `out` gives power, such as a socket of a strip; `in` takes it, such as a power supply. */
  flow?: 'out' | 'in';
  size?: PowerSize;
}
export interface FibreConnector {
  is: 'fibre';
  plug?: FibrePlug;
  mode?: FibreMode;
}
export type Connector =
  | PowerConnector
  | { is: 'rj45' }
  /** SFP: an empty cage. `jack`: a combo port, which has an RJ45 jack beside it. `fc`: Fibre Channel. */
  | { is: 'cage'; size?: CageSize; fc?: true; jack?: true }
  /** QSFP and larger. */
  | { is: 'wide-cage'; size?: WideSize }
  /** A fixed fibre socket. */
  | FibreConnector
  | { is: 'coax'; plug?: CoaxPlug }
  | { is: 'console'; shape?: 'RJ45' | 'USB' | 'DB9' }
  | { is: 'usb' }
  /** Only stacks switches. One of a family takes that family's cable only. */
  | { is: 'stack'; family?: string }
  /** RJ11 or RJ12. */
  | { is: 'phone' }
  /** A network port that doesn't say whether it is a jack or a cage. `fast`: most likely a cage. */
  | { is: 'network'; fast?: true }
  | { is: 'unknown' };

type Port = Pick<Interface, 'name'> & Partial<Pick<Interface, 'kind' | 'speed' | 'module'>>;
type Owner = Pick<Device, 'type'>;
/** One end of a cable: the port, and what it is on. */
export interface PortAt {
  device: Owner & Partial<Pick<Device, 'name'>>;
  iface: Port;
}

export const CAGE_GIG: Record<CageSize, number> = { SFP: 1, 'SFP+': 10, SFP28: 25, SFP56: 50 };
export const WIDE_GIG: Record<WideSize, number> = { 'QSFP+': 40, QSFP28: 100, QSFP56: 200, 'QSFP-DD': 400, OSFP: 400 };

/** Whole words, so "Power management" and "Spec C130" are not connectors. */
const words = (s: string): string[] => s.toLowerCase().split(/[^a-z0-9+]+/).filter(Boolean);
/** "10G", "25 Gb": the largest number of gigabits in a text, or 0. */
const gigabits = (s: string): number => Math.max(0, ...[...s.matchAll(/(\d+(?:\.\d+)?)\s*g/gi)].map((m) => Number(m[1])));

const IEC: Record<string, PowerConnector> = Object.fromEntries(
  (['C5', 'C7', 'C13', 'C15', 'C19'] as const).flatMap((size) => [
    [size.toLowerCase(), { is: 'power', flow: 'out', size }],
    [`c${Number(size.slice(1)) + 1}`, { is: 'power', flow: 'in', size }],
  ]),
);
const iec = (word: string): PowerConnector | undefined => (Object.hasOwn(IEC, word) ? IEC[word] : undefined);

/** Families whose ports take only their own cable. */
const STACK_FAMILIES = ['StackWise-480', 'StackWise-320', 'StackWise-160', 'StackWise', 'StackPower', 'FlexStack', 'SummitStack'];
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

const COPPER = /rj-?\s?45|copper|(?:base|gbe?)-?t(?:x|\b)/i;

function powerOf(kind: string, list: string[]): PowerConnector | undefined {
  const named = list.map(iec).filter((c) => c !== undefined);
  if (named.length) {
    const [first] = named;
    // "C13/C14" names both halves: the size is known, and which one it is isn't.
    return named.every((c) => c.flow === first!.flow) ? first : { is: 'power', ...(named.every((c) => c.size === first!.size) ? { size: first!.size } : {}) };
  }
  const has = (...w: string[]) => w.some((x) => list.includes(x));
  const flow = has('outlet', 'outlets', 'output') ? 'out' : has('inlet', 'inlets', 'input') ? 'in' : undefined;
  const dc = /\bv?dc\b|\d+\s*vdc\b/i.test(kind);
  const size = has('schuko', 'nema', 'mains', 'cee', 'bs1363', 'commando') ? 'wall' : dc ? 'dc' : undefined;
  const says = /^\s*(?:(?:ac|dc)\s+)?power(?:\s+(?:supply|in|input|out|output|inlet|outlet))?\s*$/i.test(kind) || has('iec', 'outlet', 'outlets', 'inlet', 'inlets') || size !== undefined;
  return says ? { is: 'power', ...(flow ? { flow } : {}), ...(size ? { size } : {}) } : undefined;
}

export function fibreMode(text: string): FibreMode | undefined {
  const single = /\bsmf?\b|\bos[12]\b|single[\s-]?mode|\bg?pon\b|base-[ledzf]/i.test(text);
  const multi = /\bmmf?\b|\bom[1-5]\b|multi[\s-]?mode|base-s/i.test(text);
  return single === multi ? undefined : single ? 'single-mode' : 'multimode';
}
const FIBRE_PLUGS: Record<string, FibrePlug> = { lc: 'LC', sc: 'SC', st: 'ST', fc: 'FC', mpo: 'MPO', mtp: 'MPO' };
function fibrePlug(list: string[]): FibrePlug | undefined {
  const w = list.map((x) => x.replace(/\d+$/, '')).find((x) => Object.hasOwn(FIBRE_PLUGS, x));
  return w ? FIBRE_PLUGS[w] : undefined;
}
const fibre = (plug?: FibrePlug, mode?: FibreMode): FibreConnector => ({ is: 'fibre', ...(plug ? { plug } : {}), ...(mode ? { mode } : {}) });

/** From the kind someone wrote: "RJ45", "LC/UPC", "SFP+", "C13", "RJ45/SFP combo". */
function fromKind(kind: string): Connector | undefined {
  const text = kind.toLowerCase().trim();
  if (!text) return undefined;
  const list = words(text);
  if (/stack|\bvcp\b/.test(text)) {
    const family = STACK_FAMILIES.find((f) => squash(text).includes(squash(f)));
    return { is: 'stack', ...(family ? { family } : {}) };
  }
  if (/[qo]sfp|\bc?fp\d?\b|\bcfp/.test(text)) {
    const size: WideSize | undefined = /osfp/.test(text) ? 'OSFP' : /qsfp(?:56)?[\s-]?dd/.test(text) ? 'QSFP-DD' : /qsfp56/.test(text) ? 'QSFP56' : /qsfp28/.test(text) ? 'QSFP28' : /qsfp(?:\+|p|[\s-]plus)/.test(text) ? 'QSFP+' : undefined;
    return { is: 'wide-cage', ...(size ? { size } : {}) };
  }
  // A lone "FC" is a fibre connector of that name.
  const fc = /fib(?:re|er)[\s-]?channel|\b\d+\s*gfc\b/.test(text) || (list.includes('fc') && (/sfp/.test(text) || gigabits(text) >= 4));
  if (fc || /sfp|xfp|gbic/.test(text)) {
    const size: CageSize | undefined = /sfp56/.test(text) ? 'SFP56' : /sfp28/.test(text) ? 'SFP28' : /sfp(?:\+|p|[\s-]?plus)/.test(text) ? 'SFP+' : /1000base/.test(text) || (gigabits(text) > 0 && gigabits(text) <= 2.5) ? 'SFP' : undefined;
    return { is: 'cage', ...(size ? { size } : {}), ...(fc ? { fc: true } : {}), ...(COPPER.test(text) ? { jack: true } : {}) };
  }
  if (/\bconsole\b|\bserial\b|rs-?(?:232|485)|\bd[be]-?9\b/.test(text)) {
    const shape = /rj-?45/.test(text) ? 'RJ45' : /usb/.test(text) ? 'USB' : /d[be]-?9/.test(text) ? 'DB9' : undefined;
    return { is: 'console', ...(shape ? { shape } : {}) };
  }
  if (COPPER.test(text) || /8p8c|twisted|keystone|\bcat\s?\d/.test(text)) return { is: 'rj45' };
  if (/rj-?1[12]|6p[24]c/.test(text)) return { is: 'phone' };
  if (/\b(?:bnc|coax|coaxial|sma|docsis)\b|^[fn]$|\b[fn][\s-](?:type|connector)/.test(text)) {
    const plug: CoaxPlug | undefined = list.includes('bnc') ? 'BNC' : list.includes('sma') ? 'SMA' : list.includes('f') || list.includes('docsis') ? 'F' : list.includes('n') ? 'N' : undefined;
    return { is: 'coax', ...(plug ? { plug } : {}) };
  }
  if (/\busb(?:-?[abc])?\b|\busb\s?\d/.test(text)) return { is: 'usb' };
  if (/\bdac\b|\baoc\b/.test(text)) return { is: 'cage' };
  if (/fib(?:re|er)|optic|simplex|base-[sl]/.test(text) || fibrePlug(list) || fibreMode(text)) return fibre(fibrePlug(list), fibreMode(text));
  return powerOf(text, list);
}

/** Names of network ports as devices write them: Gi1/0/1, eth0, nic1, ge-0/0/0, port 3, 24. */
const NETWORK_NAME = new RegExp(
  '^(?:gi|gig|gige|te|ten|tengig|twe|tw|fi|fo|hu|fa|fe|et|eth|en|eno|ens|enp|em|ge|xe|net|nic|lan|wan|ether|port)[\\s_-]?\\d' +
    '|^[a-z]*ethernet|^(?:network|net|nmc|lan|wan|mgmt|ilo|idrac|xcc|bmc|ipmi)[\\s_-]?\\d*$|^management$|^[\\d/:.]*\\d$',
  'i',
);
/** On a PDU or UPS "3" and "port 3" are outlets, and only a name like these is its network card. */
const CARD_NAME = /^(?:eth|gi|te|fa|ge|nic|em|en)[\s_-]?\d|^[a-z]*ethernet|^(?:network|net|nmc|lan|mgmt|management|ipmi)\b/i;
const INLET_NAME =
  /^(?:psu|pem|ps|pwr|power(?:[\s_-]?(?:supply|in|input|inlet|feed))?|(?:ac|dc|mains)[\s_-]?(?:in|input|inlet)|inlet)(?:[\s_-]?(?:\d{1,2}|[a-f]))?$/i;

const NETWORK: Connector = { is: 'network' };
const UNKNOWN: Connector = { is: 'unknown' };

function fromName(name: string, owner: Owner): Connector {
  const n = name.trim();
  const first = words(n.replace(/^rj[\s-]45/i, 'rj45'))[0] ?? '';
  if (INLET_NAME.test(n)) return { is: 'power', flow: 'in', ...(/^dc/i.test(n) ? { size: 'dc' as const } : {}) };
  if (owner.type === 'patch-panel') {
    // Sockets of a panel may be numbered by row: there "C13" is row C, number 13.
    const glass = /^(lc|sc|st|mpo|mtp)[\s_-]?\d*$/i.exec(n);
    if (glass) return fibre(FIBRE_PLUGS[glass[1]!.toLowerCase()]);
    return /^rj45/.test(first) ? { is: 'rj45' } : NETWORK;
  }
  const power = iec(first);
  // Away from a strip "C7" is far more likely a place than a plug.
  if (power && (owner.type === 'ups' || /^c(?:13|14|19|20)$/.test(first))) return power;
  if (/^outlets?$/.test(first)) return { is: 'power', flow: 'out' };
  if (/^(?:[qo]?sfp|rj45|rj1[12]\b)/.test(first)) return fromKind(n)!;
  if (/^(?:console|con|tty|serial)[\s_-]?\d*$/i.test(n)) return { is: 'console' };
  if (/^usb[\s_-]?\d*$/i.test(n)) return { is: 'usb' };
  if (owner.type === 'ups') {
    if (CARD_NAME.test(n)) return NETWORK;
    if (/^input\b/i.test(n)) return { is: 'power', flow: 'in' };
    // What else a PDU or UPS has is outlets, whatever they are called, or a socket for a cable of its own.
    return /usb|serial|console|sensor|rs-?\d{3}/i.test(n) ? UNKNOWN : { is: 'power', flow: 'out' };
  }
  return NETWORK_NAME.test(n) ? NETWORK : UNKNOWN;
}

const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/** What a port is in itself, whatever is plugged into it. */
export function bareConnector({ device, iface }: PortAt): Connector {
  const said = fromKind(text(iface.kind));
  const speed = Math.max(gigabits(text(iface.speed)), gigabits(text(iface.kind)));
  if (said) {
    const sizeAt = <T extends string>(of: Record<T, number>) => (Object.keys(of) as T[]).find((s) => of[s] === speed);
    if (said.is === 'wide-cage' && !said.size) return { ...said, ...(sizeAt(WIDE_GIG) ? { size: sizeAt(WIDE_GIG)! } : {}) };
    if (said.is === 'cage' && !said.size && /sfp/i.test(text(iface.kind))) return { ...said, ...(sizeAt(CAGE_GIG) ? { size: sizeAt(CAGE_GIG)! } : {}) };
    return said;
  }
  const name = text(iface.name);
  const found = fromName(name, device);
  if (found.is !== 'network' || device.type === 'patch-panel') return found;
  // 40G and up only comes as a QSFP cage.
  if (speed >= 40 || /^(?:fo|hu|fourhundred)[a-z]*\s?\d/i.test(name.trim())) {
    const size = (Object.keys(WIDE_GIG) as WideSize[]).find((s) => WIDE_GIG[s] === speed);
    return { is: 'wide-cage', ...(size && size !== 'QSFP-DD' ? { size } : {}) };
  }
  return speed >= 10 || /^(?:te|twe|tengig|twentyfive|fif)[a-z]*\s?\d|^xe-/i.test(name.trim()) ? { is: 'network', fast: true } : found;
}

/** What a cable has to fit at a port: the module that is in it, or the port itself. */
export function connector(p: PortAt): Connector {
  const bare = bareConnector(p);
  const module = text(p.iface.module).trim();
  // A module in a port that takes none is a slip, and the port decides.
  if (!module || !['cage', 'wide-cage', 'network', 'unknown'].includes(bare.is)) return bare;
  return inPort(module) ?? bare;
}

/** The speed a port says it has, in gigabits, or the one its module or its connector is made for. 0: not known. */
export function portGig(p: PortAt): number {
  const said = text(p.iface.speed);
  const mega = /(\d+(?:\.\d+)?)\s*m/i.exec(said);
  const g = gigabits(said) || (mega ? Number(mega[1]) / 1000 : 0) || gigabits(text(p.iface.kind));
  const c = bareConnector(p);
  const m = c.is === 'cage' || c.is === 'wide-cage' ? findModule(p.iface.module)?.gig : undefined;
  if (m) return g ? Math.min(g, m) : m;
  if (g) return g;
  return c.is === 'cage' && c.size ? CAGE_GIG[c.size] : c.is === 'wide-cage' && c.size ? WIDE_GIG[c.size] : 0;
}

/** The speed two ports meet at, when both say theirs. 0: not known. */
export function linkGig(a: PortAt, b: PortAt): number {
  const [x, y] = [portGig(a), portGig(b)];
  return x && y ? Math.min(x, y) : 0;
}

/** Whether the port carries mains power rather than data. */
export const carriesPower = (p: PortAt): boolean => connector(p).is === 'power';

/** The pairs that take something in between. */
export type JoinCase = 'cage-jack' | 'jack-fibre' | 'cage-cage' | 'cage-fibre' | 'wide-cage' | 'fibre-modes' | 'fan-out' | 'coax-plugs';
export type Rule = 'fits' | 'never' | JoinCase;

/** Amps a cord with this connector carries (IEC 60320-1). */
export const CORD_AMPS: Partial<Record<PowerSize, number>> = { C5: 2.5, C7: 2.5, C13: 10, C15: 10, C19: 16 };

/**
 * Whether an outlet of this size can feed an inlet of that one, with a cord that is sold for it
 * and isn't asked to carry more than it can. From a larger outlet to a smaller inlet is safe, as
 * the inlet draws no more than its own rating. A C20 inlet may draw 16 A, so never from 10 A.
 */
function feeds(out: PowerSize, into: PowerSize): boolean {
  if (out === 'dc' || into === 'dc') return out === into;
  if (out === 'wall' || into === 'wall' || out === into) return true;
  if (out === 'C13' || out === 'C15') return into !== 'C19';
  return out === 'C19' && (into === 'C13' || into === 'C15');
}

const wise = (f: string) => f.startsWith('StackWise');

/**
 * The table, for two connectors in either order.
 *
 * | Ports | Answer |
 * | --- | --- |
 * | SFP cage and RJ45, RJ45 and fixed fibre, QSFP and SFP | something in between |
 * | cage and cage, cage and fixed fibre | fits, with a choice of what |
 * | single-mode and multimode, MPO and a single pair, two coax plugs | something in between |
 * | RJ45 and MPO; single-mode and multimode, one of them MPO | no: converters are sold with SC, ST, FC, LC and SFP |
 * | LC and SC in one kind of glass; C19 to C14 and C13 to C16, C6 or C8 | fits, with a cord that has both ends |
 * | C13 outlet and C20 inlet | no: 16 A on a 10 A cord |
 * | stacking ports of two families, RJ45 and QSFP, power and data | no |
 */
export function ruleFor(a: Connector, b: Connector): Rule {
  const yes = (fits: boolean): Rule => (fits ? 'fits' : 'never');
  if (a.is === 'unknown' || b.is === 'unknown') return 'fits';
  if (a.is === 'power' && b.is === 'power') {
    if (a.flow && a.flow === b.flow) return 'never';
    const [out, into] = a.flow === 'in' || b.flow === 'out' ? [b, a] : [a, b];
    return yes(!out.size || !into.size || feeds(out.size, into.size) || (!a.flow && !b.flow));
  }
  if (a.is === 'power' || b.is === 'power') return 'never';
  if (a.is === 'network' || b.is === 'network') return 'fits';
  if (a.is === 'stack' || b.is === 'stack') {
    const [x, y] = [a, b].map((c) => (c.is === 'stack' ? c.family ?? '' : undefined));
    // Many switches stack over ordinary ports, so only a named family is picky.
    if (x === undefined || y === undefined) return yes((x ?? y) === '');
    return yes(!x || !y || x === y || (wise(x) && wise(y) && [x, y].includes('StackWise')));
  }
  if (a.is === 'coax' && b.is === 'coax') {
    if (!a.plug || !b.plug || a.plug === b.plug) return 'fits';
    const aerial = (p: CoaxPlug) => p === 'SMA' || p === 'N';
    // 75 ohm and 50 ohm don't mix.
    return (a.plug === 'F' && aerial(b.plug)) || (b.plug === 'F' && aerial(a.plug)) ? 'never' : 'coax-plugs';
  }
  const is = (k: Connector['is']) => a.is === k || b.is === k;
  if (is('coax')) return 'never';
  if (is('console') || is('usb')) return yes([a, b].every((c) => c.is === 'console' || c.is === 'usb' || c.is === 'rj45'));
  if (is('phone')) return yes([a, b].every((c) => c.is === 'phone' || c.is === 'rj45'));
  if (is('rj45')) {
    const o = a.is === 'rj45' ? b : a;
    if (o.is === 'cage') return o.jack ? 'fits' : o.fc ? 'never' : 'cage-jack';
    if (o.is === 'fibre') return o.plug === 'MPO' ? 'never' : 'jack-fibre';
    return o.is === 'wide-cage' ? 'never' : 'fits';
  }
  if (a.is === 'fibre' && b.is === 'fibre') {
    if (a.mode && b.mode && a.mode !== b.mode) return a.plug === 'MPO' || b.plug === 'MPO' ? 'never' : 'fibre-modes';
    return a.plug && b.plug && (a.plug === 'MPO') !== (b.plug === 'MPO') ? 'fan-out' : 'fits';
  }
  if (is('fibre')) return 'cage-fibre';
  return a.is === b.is ? 'cage-cage' : 'wide-cage';
}

/** Whether a cable alone would be wrong. For the others it is right, and only its kind is a choice. */
export const isNeeded = (r: JoinCase): boolean => r !== 'cage-cage' && r !== 'cage-fibre';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** "PSU-A"; "port 7 of patch-01" when the name alone says little. */
export function called({ device, iface }: PortAt): string {
  const n = text(iface.name).trim();
  return /[a-z]/i.test(n) ? n : `port ${n || '?'}${device.name?.trim() ? ` of ${device.name.trim()}` : ''}`;
}

/** "C13 outlet", "C20 inlet". */
export function powerName({ flow, size }: PowerConnector): string {
  const half = flow === 'out' ? 'outlet' : flow === 'in' ? 'inlet' : 'connection';
  if (size === 'dc') return `DC ${half}`;
  if (!size || size === 'wall') return `${size ? 'mains' : 'power'} ${half}`;
  return flow === 'in' ? `C${Number(size.slice(1)) + 1} inlet` : `${size} ${half}`;
}

/** "an RJ45 port", "a multimode LC fibre port". */
export function describe(c: Connector): string {
  const an = (s: string) => `${/^(?:OSFP|LC|SC|ST|FC|MPO|F|N|SMA) /.test(s) ? 'an' : 'a'} ${s}`;
  switch (c.is) {
    case 'power': return `a ${powerName(c)}`;
    case 'rj45': return 'an RJ45 port';
    case 'cage': return `${c.fc ? 'a Fibre Channel' : 'an'} ${c.size ?? 'SFP'} port`;
    case 'wide-cage': return an(`${c.size ?? 'QSFP'} port`);
    case 'fibre': return an(`${[c.mode, c.plug, 'fibre'].filter(Boolean).join(' ')} port`);
    case 'coax': return an(`${c.plug ? `${c.plug} ` : ''}coax port`);
    case 'console': return 'a console port';
    case 'usb': return 'a USB port';
    case 'stack': return `a ${c.family ? `${c.family} ` : ''}stacking port`;
    case 'phone': return 'a telephone port';
    case 'network': return 'a network port';
    case 'unknown': return 'a port';
  }
}

/** What to join it to instead. */
function wants(c: Connector): string {
  switch (c.is) {
    case 'coax': return 'another coax port of the same kind';
    case 'console': return 'a serial, USB or RJ45 port';
    case 'usb': return 'a USB or console port';
    case 'stack': return c.family ? `another ${c.family} port` : 'a stacking port of the same kind';
    case 'phone': return 'a telephone port, or a patch panel';
    case 'fibre': return 'a fibre port, or one that takes a module';
    case 'rj45': return 'an RJ45 port, or one that takes an SFP module';
    default: return 'a port of the same kind';
  }
}

const isPicky = (c: Connector) => ['coax', 'console', 'usb', 'stack', 'phone'].includes(c.is);

/**
 * Why nothing joins these two ports, in plain words that also say what would work. Null when
 * something does (what, is in between.ts), or when there is no telling.
 */
export function misfit(a: PortAt, b: PortAt): string | null {
  const [x, y] = [connector(a), connector(b)];
  if (ruleFor(x, y) !== 'never') return null;
  const [na, nb] = [called(a), called(b)];
  if (x.is === 'power' && y.is === 'power') {
    if (x.flow === y.flow)
      return x.flow === 'out'
        ? `${cap(na)} and ${nb} are both power outlets. A power cord goes from an outlet to an inlet.`
        : `${cap(na)} and ${nb} are both power inlets. Each takes a cord from an outlet of a PDU or UPS.`;
    const [out, into, outName, intoName] = x.flow === 'out' ? [x, y, na, nb] : [y, x, nb, na];
    const amps = out.size && CORD_AMPS[out.size];
    // The one mistake that starts fires.
    if (into.size === 'C19' && amps && amps < 16)
      return `${cap(intoName)} is a C20 inlet and may draw 16 A. ${cap(outName)} is a ${out.size} outlet, made for ${amps} A. Join ${intoName} to a C19 outlet.`;
    return `${cap(na)} is ${describe(x)} and ${nb} ${describe(y)}, so the plugs don't match. ${out.size === 'dc' || into.size === 'dc' ? 'DC goes only to DC, at the same voltage.' : `${cap(intoName)} takes a cord made for it.`}`;
  }
  if (x.is === 'power' || y.is === 'power') {
    const [p, c] = x.is === 'power' ? [na, x] : [nb, y as PowerConnector];
    const half = c.flow === 'out' ? 'power outlet' : c.flow === 'in' ? 'power inlet' : 'power port';
    return `${cap(p)} is a ${half}. It takes a power cord, not a network cable.`;
  }
  if (x.is === 'stack' && y.is === 'stack') return `${cap(na)} is ${describe(x)} and ${nb} ${describe(y)}. Stacking cables only fit their own family. ${cap(na)} takes ${wants(x)}.`;
  if (x.is === 'coax' && y.is === 'coax') return `${cap(na)} is ${describe(x)} and ${nb} ${describe(y)}. One is made for 75 ohm and the other for 50 ohm, and they don't mix. Join ${na} to ${wants(x)}.`;
  if (x.is === 'fibre' && y.is === 'fibre') return `${cap(na)} is ${describe(x)} and ${nb} is ${describe(y)}. Light doesn't pass between the two kinds of glass. Join ${na} to a ${x.mode} port.`;
  if (x.is === 'fibre' || y.is === 'fibre') return `${cap(na)} is ${describe(x)} and ${nb} is ${describe(y)}, and no cable fits both. Join ${na} to ${wants(x)}.`;
  if (isPicky(x) || isPicky(y)) return `${cap(na)} is ${describe(x)} and ${nb} ${describe(y)}, and no cable fits both. Join ${isPicky(x) ? na : nb} to ${wants(isPicky(x) ? x : y)}.`;
  const [copper, other, o] = x.is === 'rj45' ? [na, nb, y] : [nb, na, x];
  if (o.is === 'cage') return `${cap(other)} is a Fibre Channel port. It takes a fibre module and a fibre cable, and ${copper} an RJ45 plug.`;
  return `${cap(copper)} takes an RJ45 plug, which doesn't fit the QSFP port ${other}. Use a fibre or direct-attach cable between SFP or QSFP ports.`;
}

type DeviceOf = (id: string) => Device | undefined;
type End = { deviceId: string; ifaceId: string };

/** The port at one end of a cable, looked up in the design. */
export function endAt(deviceOf: DeviceOf, end: End): PortAt | undefined {
  const device = deviceOf(end.deviceId);
  const iface = device?.interfaces?.find((i) => i.id === end.ifaceId);
  return device && iface ? { device, iface } : undefined;
}

/** `misfit` for two ends of a cable. */
export function cableMisfit(deviceOf: DeviceOf, a: End, b: End): string | null {
  const [pa, pb] = [endAt(deviceOf, a), endAt(deviceOf, b)];
  return pa && pb ? misfit(pa, pb) : null;
}

type LinkEnds = {
  sourceId: string;
  targetId: string;
  sourceIfaceId?: string;
  targetIfaceId?: string;
  sourceInterface?: string;
  targetInterface?: string;
};

/** The two ports a link names, whether they are ports of the device or only text. Null if it names one or none. */
export function linkPorts(deviceOf: DeviceOf, l: LinkEnds): [PortAt, PortAt] | null {
  const at = (deviceId: string, ifaceId?: string, typed?: string): PortAt | null => {
    const device = deviceOf(deviceId);
    const iface = device?.interfaces?.find((i) => i.id === ifaceId) ?? (typed?.trim() ? { name: typed } : undefined);
    return device && iface ? { device, iface } : null;
  };
  const [pa, pb] = [at(l.sourceId, l.sourceIfaceId, l.sourceInterface), at(l.targetId, l.targetIfaceId, l.targetInterface)];
  return pa && pb ? [pa, pb] : null;
}

/** `misfit` for the ports a link names. */
export function linkMisfit(deviceOf: DeviceOf, l: LinkEnds): string | null {
  const ends = linkPorts(deviceOf, l);
  return ends && misfit(...ends);
}
