/**
 * Gear that belongs in a rack but isn't in one: unmounted, left behind by a deleted rack,
 * or drawn on the network and never racked. Listed in the library so it can always be
 * found, placed or deleted. Pure.
 */
import type { Device, DeviceType, Rack } from '@/model/types';
import { catalogForDevice } from './rackCatalog';
import { RACK_DEVICE_PRESETS, type RackDevicePreset } from './rackDevicePresets';
import { railChannel, slotOf } from './rackModel';

/** Something being placed: a new unit from the library, or (with `deviceId`) one that exists. */
export type PlacingGear = RackDevicePreset & { deviceId?: string };

/** Endpoint and catch-all types are usually just part of the network drawing. */
const DRAWING_TYPES = new Set<DeviceType>(['end-user', 'generic']);
const RACK_TYPES = new Set<DeviceType>(RACK_DEVICE_PRESETS.map((p) => p.type).filter((t) => !DRAWING_TYPES.has(t)));

/** Whether a device sits in a rack that exists, at a known U. */
export function isMounted(d: Device, racks: readonly Rack[]): boolean {
  return d.ru != null && racks.some((r) => r.id === d.rackId);
}

/** Racked gear leaves a trace: a U height, an old rack, or a spot far off the network canvas. */
const wasRacked = (d: Device) => d.ruSpan != null || d.rackId != null || d.rackAccessory != null || d.x <= -9000;

export function unplacedGear(devices: readonly Device[], racks: readonly Rack[]): Device[] {
  return devices.filter((d) => !isMounted(d, racks) && (RACK_TYPES.has(d.type) || wasRacked(d)));
}

/** A unit's U height: its own, else its catalog model's, else a typical one for its type. */
export function gearSpan(d: Device): number {
  if (d.ruSpan) return Math.max(1, d.ruSpan);
  return catalogForDevice(d)?.span ?? RACK_DEVICE_PRESETS.find((p) => p.type === d.type)?.span ?? 1;
}

/** An existing unit in the shape the placing code takes. `ruHeight`: the tallest rack it could go in. */
export function placingFor(d: Device, ruHeight = Infinity): PlacingGear {
  const span = gearSpan(d);
  const mount = slotOf(d).mount;
  return {
    key: `device:${d.id}`,
    deviceId: d.id,
    label: d.name,
    type: d.type,
    span,
    // A strip at least as tall as the rack runs its full height, as a new one would.
    fullHeight: mount === 'rail' && span >= ruHeight,
    ports: d.interfaces?.length ?? 0,
    portName: (i) => d.interfaces?.[i]?.name ?? `p${i + 1}`,
    mount,
    watts: d.watts ?? 0,
    weightKg: d.weightKg ?? 0,
    group: 'Other',
  };
}

/** "Not in a rack", or where the unit is: "U20 · front · full". */
export function positionLabel(d: Device, racks: readonly Rack[]): string {
  if (!isMounted(d, racks)) return 'Not in a rack';
  const s = slotOf(d);
  return s.mount === 'rail'
    ? `U${s.ru}–${s.ru + s.ruSpan - 1} · ${s.side} rail · ${railChannel(s)} channel`
    : `U${s.ru} · ${s.side} · ${s.bay}`;
}
