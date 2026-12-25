/**
 * Power ports — pure, model layer.
 *
 * A UPS or PDU outlet is a real, cablable port: documenting which feed a device is
 * corded into is ordinary infrastructure work. But a power run is NOT part of the
 * logical topology — nobody draws mains in a network diagram — so the physical/
 * logical reconciler must not report every power cable as "cabled, not documented".
 * That is what this module exists to decide.
 *
 * Lives in `model/` because `model/validate.ts` and `rack/reconcile.ts` both need it
 * and the model layer must never import from `rack/` (see model/coupling.ts).
 */
import { carriesPower } from './portFit';
import type { Device, DeviceType, Interface } from './types';

/** Does this media carry mains rather than data? "C13", "IEC C13" and "c13/c14" do. */
export function isPowerMedia(kind: string | undefined): boolean {
  return !!kind && carriesPower({ device: { type: 'generic' }, iface: { name: '', kind } });
}

/** Device types whose ports are outlets rather than data jacks. */
export function isPowerDevice(type: DeviceType): boolean {
  return type === 'ups';
}

/** Does this port carry mains power? See portFit.ts, which every answer comes from. */
export function isPowerPort(device: Device, iface: Interface): boolean {
  return carriesPower({ device, iface });
}

/** The media string stamped on generated outlets, so intent survives a round-trip. */
export const DEFAULT_OUTLET_MEDIA = 'C13';
