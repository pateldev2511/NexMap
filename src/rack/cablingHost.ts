/** The contract between a cabling surface (2D canvases, 3D view) and the designer. */
import { playFx } from '@/fx/fx';
import type { RackCableEnd } from '@/model/types';
import { portKey, type CableGrip, type PortSnap } from './portSnap';
import type { PortTarget } from './portHit';

export interface CablingHost {
  /** The Cable tool: press anywhere on a device, at any zoom. */
  tool: boolean;
  /** Color the next new cable will get, so the one in hand already matches. */
  nextColor: string;
  /** Cables that were just plugged in (played once per `tick`). */
  flash: { ids: readonly string[]; tick: number } | null;
  connect: (a: RackCableEnd, b: RackCableEnd) => boolean;
  move: (cableId: string, end: 'a' | 'b', to: RackCableEnd) => boolean;
  unplug: (cableId: string) => void;
  reject: (reason: string) => void;
  /** Nothing on this device can take a cable: say so, and what to do about it. */
  noPort: (deviceId: string) => void;
}

const endOf = (p: PortTarget): RackCableEnd => ({ deviceId: p.deviceId, ifaceId: p.ifaceId });

/**
 * What letting go does. A new cable dropped on nothing is a changed mind; an existing plug
 * dropped in OPEN SPACE is unplugged, but dropped on some device's blank metal it goes
 * back — a near-miss must not delete anything.
 */
export function releaseCable(
  host: CablingHost,
  grip: CableGrip,
  snap: PortSnap | null,
  /** The device it was let go over, if any. */
  over: string | null,
  nameOf: (p: PortTarget) => string,
): void {
  const { replug } = grip;
  if (snap?.why) {
    host.reject(snap.why);
  } else if (snap && !snap.free) {
    host.reject(`${nameOf(snap.port)} is already in use`);
  } else if (!snap) {
    if (replug && !over) host.unplug(replug.cableId);
    else if (over && over !== grip.source.deviceId) host.noPort(over);
  } else if (!replug) {
    host.connect(endOf(grip.source), endOf(snap.port));
  } else if (portKey(snap.port) === portKey(replug.origin)) {
    playFx('plug'); // straight back where it was
  } else {
    host.move(replug.cableId, replug.end, endOf(snap.port));
  }
}
