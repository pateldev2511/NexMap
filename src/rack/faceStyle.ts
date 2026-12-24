/**
 * Which dedicated faceplate a device wears, and which of its ports are optical cages — pure,
 * a leaf module shared by the port layout and the art.
 *
 * `panelKind` stays the coarse answer the power and depth rules use. This is art only: a
 * GPU server and a blade chassis are both "server" there, but look nothing alike.
 */
import type { Device, DeviceType, Interface } from '@/model/types';
import { isCableManager, panelKindFor } from './panelKind';

export type FaceStyle =
  | 'console'
  | 'gpu'
  | 'blade'
  | 'nas'
  | 'tape'
  | 'psu'
  | 'fiber'
  | 'kvm'
  | 'pc'
  | 'brush'
  | 'shelf'
  | 'blank';

const textOf = (d: Pick<Device, 'vendor' | 'model' | 'name'>) =>
  [d.vendor, d.model, d.name].filter(Boolean).join(' ').toLowerCase();

/** The dedicated face for this unit, or null when the switch/server/UPS art is the right one. */
export function faceStyleFor(device: Device): FaceStyle | null {
  if (isCableManager(device)) return null;
  const t = textOf(device);
  const ports = device.interfaces ?? [];
  const span = device.ruSpan ?? 1;
  switch (device.type) {
    case 'switch':
      return /console server|terminal server/.test(t) ||
        /^console\b/i.test(device.name.trim()) ||
        (ports.length > 0 && ports.every((p) => /^tty/i.test(p.name)))
        ? 'console'
        : null;
    case 'server':
    case 'vm':
    case 'container':
      // Blades stand upright, so a chassis needs the height for them: a 1U box that
      // happens to be named "chassis-01" is a server.
      if (span >= 4 && (/blade|chassis/.test(t) || (span >= 5 && ports.length === 0))) return 'blade';
      return span >= 2 && /\bgpu\b|\b[adh]gx\b|\b[ahb]\d00\b/.test(t) ? 'gpu' : null;
    case 'storage':
    case 'nas':
      if (/\btape\b|\blto\b|autoloader/.test(t)) return 'tape';
      return (device.ruSpan ?? (device.type === 'nas' ? 1 : 2)) === 1 ? 'nas' : null;
    case 'ups':
      return /\bpsu\b|power\s*shelf|rectifier/.test(t) ? 'psu' : null;
    case 'patch-panel':
      return /fib(er|re)|\bodf\b/.test(t) || (ports.length > 0 && ports.every(isFibrePort)) ? 'fiber' : null;
    case 'end-user':
    case 'laptop':
      return /\bkvm\b|console drawer/.test(t) ? 'kvm' : 'pc';
    default:
      if (panelKindFor(device.type) !== 'blank') return null;
      if (/\bkvm\b|console drawer/.test(t)) return 'kvm';
      if (/\bbrush/.test(t)) return 'brush';
      if (/^shelf\b|\bshelf( \d+)?$|cantilever/.test(device.name.trim().toLowerCase())) return 'shelf';
      return 'blank';
  }
}

type PortText = Pick<Interface, 'name' | 'kind' | 'speed'>;

const OPTIC_MEDIA = /sfp|xfp|optic|fib(er|re)|\bdac\b|\baoc\b|\b(lc|sc|mpo|mtp|om[1-5]|os[12])\b|base-?(s|l|e|z|d|f|c)r?\d?\b/i;
const COPPER_MEDIA = /rj-?45|copper|cat\s?\d|base-?t\b|twisted|keystone/i;
/** Interface names whose platform only uses them for a pluggable slot: Te1/1, Hu1/0/1, xe-0/0/0. */
const OPTIC_NAME = /sfp|^(te|ten-?gig[a-z]*|twe|twentyfive[a-z]*|fo|forty[a-z]*|fif|fifty[a-z]*|hu|hundred[a-z]*|fourhundred[a-z]*|xe-|et-)\s?\d/i;
/** Slot/port Ethernet is a pluggable port on data-centre switches, but plain copper on firewalls. */
const SLOT_ETHERNET = /^eth(ernet)?\d+\/\d+/i;
const gigs = (s: string | undefined) => Number(/(\d+(?:\.\d+)?)\s*g/i.exec(s ?? '')?.[1] ?? 0);

/**
 * Is this port a pluggable cage rather than an RJ45 jack? Media decides when it is recorded;
 * otherwise the port's name, then a speed of 10G and up.
 */
export function isOpticalPort(p: PortText, type?: DeviceType): boolean {
  if (p.kind && COPPER_MEDIA.test(p.kind)) return false;
  if (p.kind && (OPTIC_MEDIA.test(p.kind) || gigs(p.kind) >= 10)) return true;
  if (type === 'switch' && SLOT_ETHERNET.test(p.name.trim())) return true;
  return OPTIC_NAME.test(p.name.trim()) || gigs(/\b\d+\s*g(ig|be?|bps)?\b/i.exec(p.name)?.[0]) >= 10 || gigs(p.speed) >= 10;
}

/** A 40G-and-up cage is the wide QSFP one. */
export function isQuadPort(p: PortText): boolean {
  return /[qo]sfp|^(fo|hu|fourhundred)[a-z]*\s?\d|^et-\d/i.test(`${p.name} ${p.kind ?? ''}`) ||
    Math.max(gigs(p.kind), gigs(p.speed), gigs(/\b\d+\s*g\b/i.exec(p.name)?.[0])) >= 40;
}

/** A glass-fibre coupler on a patch panel (LC, SC, MPO), by media or by name. */
export function isFibrePort(p: PortText): boolean {
  if (p.kind && COPPER_MEDIA.test(p.kind)) return false;
  return /^(lc|sc|mpo|mtp)\b|^(lc|sc|mpo|mtp)[-\s]?\d/i.test(p.name.trim()) || (!!p.kind && OPTIC_MEDIA.test(p.kind));
}

/** Adapter plastic, by the industry colour code: blue OS2, green angled, lime OM5, aqua the rest. */
export function couplerColor(p: PortText, device: Pick<Device, 'model' | 'name'>): string {
  const t = `${p.kind ?? ''} ${p.name} ${device.model ?? ''} ${device.name}`.toLowerCase();
  if (/\bapc\b/.test(t)) return '#2f9e56';
  if (/\bos[12]\b|single[\s-]?mode|\bsmf?\b/.test(t)) return '#2b78d6';
  if (/\bom5\b/.test(t)) return '#9bc53d';
  if (/\bom[12]\b/.test(t)) return '#c9b48a';
  return '#1fb5c4';
}

/** Is this power outlet the large 16 A C19 rather than a C13? The name wins over stamped media. */
export function isC19(p: PortText): boolean {
  return /c19/i.test(p.name) || (!/c13/i.test(p.name) && /c19/i.test(p.kind ?? ''));
}
