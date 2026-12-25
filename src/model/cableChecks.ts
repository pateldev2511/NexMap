/**
 * What there is to say about one cable: plugs that don't match, something missing in between, a
 * port that is no network port, a run that is too long. One answer for the rack's findings, the
 * Validation panel and the cable's own tooltip. Notes, never refusals: the cable is there.
 */
import { answer, isSettled } from './between';
import { cableFacts, tooLong } from './cableKind';
import { linkPorts } from './portFit';
import type { Device, Link, RackCable } from './types';

export type CableNoteCode = 'rack-port-misfit' | 'rack-port-between' | 'rack-port-as-is' | 'rack-port-caution' | 'rack-cable-length';
export interface CableNote {
  code: CableNoteCode;
  text: string;
  /** What is missing can be chosen: NexMap has ways to put it right. */
  fixable?: true;
}
type DeviceOf = (id: string) => Device | undefined;

export function cableNotes(c: RackCable, deviceOf: DeviceOf): CableNote[] {
  const f = cableFacts(c, deviceOf);
  if (!f.a || !f.b) return [];
  const where = `${deviceOf(c.aEnd.deviceId)?.name ?? ''}:${f.a.iface.name} and ${deviceOf(c.bEnd.deviceId)?.name ?? ''}:${f.b.iface.name}`;
  const out: CableNote[] = [];
  const found = answer(f.a, f.b);
  if (c.asIs && found.is !== 'fits') out.push({ code: 'rack-port-as-is', text: `Joined as it is: ${where}. ${found.why}`, ...(found.is === 'between' ? { fixable: true as const } : {}) });
  else if (found.is === 'no') out.push({ code: 'rack-port-misfit', text: `Ports don't fit: ${where}. ${found.why}` });
  else if (found.is === 'between' && !isSettled(found, c.kind)) out.push({ code: 'rack-port-between', text: `Something is missing between ${where}. ${found.why}`, fixable: true });
  else if (found.is === 'fits' && found.caution) out.push({ code: 'rack-port-caution', text: `Check the ports ${where}. ${found.caution}` });
  const long = tooLong(c, f);
  if (long) out.push({ code: 'rack-cable-length', text: `Check the length of the cable between ${where}. ${long}` });
  return out;
}

/** The same for a connection on the diagram: only what is wrong for sure, as nobody drew a cable yet. */
export function linkNote(l: Link, deviceOf: DeviceOf): { misfit: boolean; text: string; fixable: boolean } | null {
  const ends = linkPorts(deviceOf, l);
  if (!ends) return null;
  const found = answer(...ends);
  if (found.is === 'no') return l.asIs ? null : { misfit: true, text: found.why, fixable: false };
  if (found.is !== 'between' || !found.needed || (l.asIs ?? false)) return null;
  // The ports have to be ports of the devices for a module to go in.
  return { misfit: false, text: found.why, fixable: !!l.sourceIfaceId && !!l.targetIfaceId };
}
