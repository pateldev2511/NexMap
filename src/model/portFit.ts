/**
 * What plugs into what. One answer for every place that joins two ports: the rack's cable
 * tools, its connect window and patching, the ports a link names, imports and the checks.
 *
 * It reads the port's kind, then its name, then its speed and the device it is on, and says
 * no only when both ends are known and can't be joined. A port it can't place fits anything:
 * a wrong "no" stops someone from recording a cable that is really there.
 *
 * In `model/` because the checks need it, and the model never imports from `rack/`.
 */
import type { Device, Interface } from './types';

type Opening =
  /** `size`: C13 and C14 are the 10 A pair, C19 and C20 the 16 A one. */
  | { is: 'outlet' | 'inlet'; size?: 10 | 16 }
  /** Carries power, but which half isn't said ("mains", "IEC"). */
  | { is: 'power' }
  | { is: 'rj45' }
  /** A fixed fibre socket: LC, SC, MPO. */
  | { is: 'fibre'; type: string }
  /** SFP: an empty cage, which takes a module for copper or for fibre. */
  | { is: 'cage' }
  /** QSFP and larger. No module for these ends in an RJ45. */
  | { is: 'wide-cage' }
  /** A network port of some kind. */
  | { is: 'data' };

type Port = Pick<Interface, 'name'> & Partial<Pick<Interface, 'kind' | 'speed'>>;
type Owner = Pick<Device, 'type'>;
/** One end of a cable: the port, and what it is on. */
export interface PortAt {
  device: Owner & Partial<Pick<Device, 'name'>>;
  iface: Port;
}

const isPower = (o: Opening) => o.is === 'outlet' || o.is === 'inlet' || o.is === 'power';

/** Whole words, so "Power management" and "Spec C130" are not connectors. */
const words = (s: string): string[] => s.toLowerCase().split(/[^a-z0-9+]+/).filter(Boolean);

function openingOf(word: string): Opening | null {
  switch (word) {
    case 'c13': return { is: 'outlet', size: 10 };
    case 'c14': return { is: 'inlet', size: 10 };
    case 'c19': return { is: 'outlet', size: 16 };
    case 'c20': return { is: 'inlet', size: 16 };
    case 'outlet': case 'outlets': return { is: 'outlet' };
    case 'inlet': case 'inlets': return { is: 'inlet' };
    case 'iec': case 'nema': case 'schuko': case 'mains': return { is: 'power' };
    case 'rj45': case '8p8c': case 'cat5': case 'cat5e': case 'cat6': case 'cat6a': case 'cat7': case 'cat8': return { is: 'rj45' };
    case 'lc': case 'sc': case 'st': return { is: 'fibre', type: word.toUpperCase() };
    case 'mpo': case 'mtp': return { is: 'fibre', type: 'MPO' };
  }
  if (/^[qo]sfp/.test(word)) return { is: 'wide-cage' };
  if (/^sfp/.test(word)) return { is: 'cage' };
  if (/^\d*g?base-?tx?$/.test(word)) return { is: 'rj45' };
  return null;
}

/** From the kind someone wrote: "RJ45", "LC/UPC", "SFP+", "C13", "RJ45/SFP combo". */
function fromKind(kind: string): Opening[] {
  if (/^\s*(?:(?:ac|dc)\s+)?power\s*$/i.test(kind)) return [{ is: 'power' }];
  const text = kind.replace(/rj[\s-]45/gi, 'rj45').replace(/base-t(x?)\b/gi, 'baset$1');
  const found = words(text).map(openingOf).filter((o): o is Opening => o !== null);
  // "IEC C13" is a C13: a word that only says "power" adds nothing to one that says which.
  const exact = found.filter((o) => o.is !== 'power' && !((o.is === 'outlet' || o.is === 'inlet') && !o.size && found.some((f) => 'size' in f && f.size)));
  return exact.length ? exact : found.slice(0, 1);
}

/** Names of network ports as devices write them: Gi1/0/1, eth0, nic1, ge-0/0/0, port 3, 24. */
const NETWORK_NAME = new RegExp(
  '^(?:gi|gig|gige|te|ten|tengig|twe|tw|fi|fo|hu|fa|fe|et|eth|en|eno|ens|enp|em|ge|xe|net|nic|lan|wan|ether|port)[\\s_-]?\\d' +
    '|^[a-z]*ethernet|^(?:network|net|nmc|lan|wan|mgmt|ilo|idrac|bmc|ipmi)[\\s_-]?\\d*$|^management$|^[\\d/:.]*\\d$',
  'i',
);
/** On a PDU or UPS "3" and "port 3" are outlets, and only a name like these is its network card. */
const CARD_NAME = /^(?:eth|gi|te|fa|ge|nic|em|en)[\s_-]?\d|^[a-z]*ethernet|^(?:network|net|nmc|lan|mgmt|management|ipmi)\b/i;
const INLET_NAME =
  /^(?:psu|pem|ps|pwr|power(?:[\s_-]?(?:supply|in|input|inlet|feed))?|(?:ac|dc|mains)[\s_-]?(?:in|input|inlet)|inlet)(?:[\s_-]?(?:\d{1,2}|[a-f]))?$/i;

function fromName(name: string, owner: Owner): Opening[] {
  const n = name.trim();
  const first = words(n.replace(/^rj[\s-]45/i, 'rj45'))[0] ?? '';
  const known = openingOf(first);
  if (INLET_NAME.test(n)) return [{ is: 'inlet' }];
  if (owner.type === 'patch-panel') {
    // Sockets of a panel may be numbered by row: there "C13" is row C, number 13.
    const fibre = /^(lc|sc|st|mpo|mtp)[\s_-]?\d*$/i.exec(n);
    if (fibre) return [openingOf(fibre[1]!.toLowerCase())!];
    return [known && !isPower(known) && known.is !== 'fibre' ? known : { is: 'data' }];
  }
  if (known && (known.is === 'outlet' || 'size' in known)) return [known];
  if (/^(?:[qo]?sfp|rj45)/.test(first) && known) return [known];
  if (owner.type === 'ups') {
    if (CARD_NAME.test(n)) return [{ is: 'data' }];
    if (/^input\b/i.test(n)) return [{ is: 'inlet' }];
    // What else a PDU or UPS has is outlets, whatever they are called, or a socket for a cable of its own.
    return /usb|serial|console|sensor|rs-?\d{3}/i.test(n) ? [] : [{ is: 'outlet' }];
  }
  return NETWORK_NAME.test(n) ? [{ is: 'data' }] : [];
}

/** 40G and up only comes as a QSFP cage. */
function isWide(p: Port): boolean {
  const g = /(\d+(?:\.\d+)?)\s*g/i.exec(p.speed ?? '');
  return (!!g && Number(g[1]) >= 40) || /^(?:fo|hu|fourhundred)[a-z]*\s?\d/i.test(p.name.trim());
}

/** What the port takes. Empty when it can't be told; several for a combo port. */
function openings({ device, iface }: PortAt): Opening[] {
  const kind = typeof iface.kind === 'string' && iface.kind.trim() ? fromKind(iface.kind) : [];
  const found = kind.length ? kind : fromName(typeof iface.name === 'string' ? iface.name : '', device);
  return found.length === 1 && found[0]!.is === 'data' && isWide(iface) && device.type !== 'patch-panel' ? [{ is: 'wide-cage' }] : found;
}

/**
 * Whether two ports that can be joined still differ in what they take, such as LC and SC.
 * Not for a cage, whose module makes the difference good, nor for power, where a pair always differs.
 */
export function differentMedia(a: PortAt, b: PortAt): boolean {
  const [ka, kb] = [a, b].map((p) => p.iface.kind?.trim().toLowerCase());
  if (!ka || !kb || ka === kb || misfit(a, b)) return false;
  const all = [...openings(a), ...openings(b)];
  return !all.some((o) => isPower(o) || o.is === 'cage' || o.is === 'wide-cage') && !(all.length > 1 && all.every((o) => o.is === 'rj45'));
}

/** Whether the port carries mains power rather than data. */
export function carriesPower(p: PortAt): boolean {
  const o = openings(p);
  return o.length > 0 && o.every(isPower);
}

function joins(a: Opening, b: Opening): boolean {
  if (isPower(a) || isPower(b)) {
    if (!isPower(a) || !isPower(b)) return false;
    if (a.is === 'power' || b.is === 'power') return true;
    if (a.is === b.is) return false;
    const [x, y] = [a as { size?: number }, b as { size?: number }];
    return !x.size || !y.size || x.size === y.size;
  }
  const is = (k: Opening['is'], l: Opening['is']) => (a.is === k && b.is === l) || (a.is === l && b.is === k);
  return !is('rj45', 'fibre') && !is('rj45', 'wide-cage');
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** "PSU-A"; "port 7 of patch-01" when the name alone says little. */
function called({ device, iface }: PortAt): string {
  const n = iface.name.trim();
  return /[a-z]/i.test(n) ? n : `port ${n || '?'}${device.name?.trim() ? ` of ${device.name.trim()}` : ''}`;
}
const HALF = { outlet: 'power outlet', inlet: 'power inlet', power: 'power port' } as const;
const coded = (o: Opening) =>
  o.is === 'outlet' ? (o.size === 16 ? 'C19 outlet' : 'C13 outlet') : (o as { size?: number }).size === 16 ? 'C20 inlet' : 'C14 inlet';

/**
 * Why a cable can't join these two ports, in plain words that also say what would work.
 * Null when it can, or when there is no telling.
 */
export function misfit(a: PortAt, b: PortAt): string | null {
  const [oa, ob] = [openings(a), openings(b)];
  if (!oa.length || !ob.length || oa.some((x) => ob.some((y) => joins(x, y)))) return null;
  const [x, y] = [oa[0]!, ob[0]!];
  if (isPower(x) !== isPower(y)) {
    const [p, o] = isPower(x) ? [a, x] : [b, y];
    return `${cap(called(p))} is a ${HALF[o.is as keyof typeof HALF]}. It takes a power cord, not a network cable.`;
  }
  if (isPower(x)) {
    if (x.is === y.is)
      return x.is === 'outlet'
        ? `${cap(called(a))} and ${called(b)} are both power outlets. A power cord goes from an outlet to an inlet.`
        : `${cap(called(a))} and ${called(b)} are both power inlets. Each takes a cord from an outlet of a PDU or UPS.`;
    return `${cap(called(a))} is a ${coded(x)} and ${called(b)} a ${coded(y)}. C13 goes with C14, and C19 with C20.`;
  }
  const [copper, other, o] = x.is === 'rj45' ? [a, b, y] : [b, a, x];
  return o.is === 'fibre'
    ? `${cap(called(copper))} takes an RJ45 plug and ${called(other)} a fibre one (${o.type}). Use two copper ports, two fibre ports, or an SFP port with the right module.`
    : `${cap(called(copper))} takes an RJ45 plug, which doesn't fit the QSFP port ${called(other)}. Use a fibre or direct-attach cable between SFP or QSFP ports.`;
}

type DeviceOf = (id: string) => Device | undefined;
type End = { deviceId: string; ifaceId: string };

/** The same for two ends of a cable, looked up in the design. */
export function cableMisfit(deviceOf: DeviceOf, a: End, b: End): string | null {
  const at = (e: End): PortAt | null => {
    const device = deviceOf(e.deviceId);
    const iface = device?.interfaces?.find((i) => i.id === e.ifaceId);
    return device && iface ? { device, iface } : null;
  };
  const [pa, pb] = [at(a), at(b)];
  return pa && pb && misfit(pa, pb);
}

type LinkEnds = {
  sourceId: string;
  targetId: string;
  sourceIfaceId?: string;
  targetIfaceId?: string;
  sourceInterface?: string;
  targetInterface?: string;
};

/** The same for the ports a link names, whether they are ports of the device or only text. */
export function linkMisfit(deviceOf: DeviceOf, l: LinkEnds): string | null {
  const at = (deviceId: string, ifaceId?: string, text?: string): PortAt | null => {
    const device = deviceOf(deviceId);
    const iface = device?.interfaces?.find((i) => i.id === ifaceId) ?? (text?.trim() ? { name: text } : undefined);
    return device && iface ? { device, iface } : null;
  };
  const [pa, pb] = [at(l.sourceId, l.sourceIfaceId, l.sourceInterface), at(l.targetId, l.targetIfaceId, l.targetInterface)];
  return pa && pb && misfit(pa, pb);
}
