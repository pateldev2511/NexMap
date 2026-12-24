/**
 * Gear from the library on its way into a rack — shared by the row view and 3D, so the
 * ghost you see is computed by the same code that decides where it lands. Pure.
 */
import type { Device, Rack } from '@/model/types';
import { deviceRect, type Rect } from './rackLayout';
import type { RackDevicePreset } from './rackDevicePresets';
import { isFullDepth, nearestFreeU, slotOf, type Slot } from './rackModel';

export interface Landing {
  rackId: string;
  slot: Slot;
  /** False → that rack has no room for it; `slot` is where it was aimed. */
  ok: boolean;
  label: string;
}

/** Aim a preset at a U: it takes the nearest free slot rather than refusing a near miss. */
export function landing(
  preset: Pick<RackDevicePreset, 'type' | 'span' | 'mount' | 'label'>,
  rack: Rack,
  devices: readonly Device[],
  side: 'front' | 'rear',
  aimedU: number,
  /** Set when moving gear that is already mounted: it doesn't block itself, and keeps its bay. */
  moving?: { id: string; bay: Slot['bay'] },
): Landing {
  const mount = preset.mount ?? 'rack';
  const depth = isFullDepth(preset.type) ? 'full' : 'shallow';
  const aim = Math.max(1, Math.min(aimedU, rack.ruHeight - preset.span + 1));
  const occupants = devices.filter((d) => d.rackId === rack.id);
  const u = nearestFreeU(rack, occupants, preset.span, aim, side, moving?.bay ?? 'full', depth, moving?.id, mount);
  const at = u ?? aim;
  const range = preset.span > 1 ? `U${at}–U${at + preset.span - 1}` : `U${at}`;
  return {
    rackId: rack.id,
    slot: { ru: at, ruSpan: preset.span, mount, side, bay: moving?.bay ?? 'full', depth },
    ok: u != null,
    label: u == null ? `No room in ${rack.name}` : `${preset.label} → ${range}`,
  };
}

/** Where a mounted device would go if dropped here — anywhere in any rack, its own included. */
export function moveLanding(
  d: Device,
  rack: Rack,
  devices: readonly Device[],
  side: 'front' | 'rear',
  aimedU: number,
): Landing {
  const s = slotOf(d);
  return landing(
    { type: d.type, span: s.ruSpan, mount: s.mount, label: d.name },
    rack, devices, side, aimedU,
    { id: d.id, bay: s.bay },
  );
}

/** The landing's rectangle in bay-local px, from the same geometry real devices use. */
export function landingRect(rack: Rack, l: Landing): Rect {
  return deviceRect(rack, { ...l.slot, rackId: rack.id } as unknown as Device);
}

/** Aim at a rack from a pointer; null clears nothing — the surface decides what "away" is. */
export type AimAt = (rackId: string, side: 'front' | 'rear', u: number) => Landing | null;
