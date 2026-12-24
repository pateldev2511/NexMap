/** Moving several mounted units at once, each inside its own rack. Pure. */
import type { Device, Rack } from '@/model/types';
import { canFit, slotOf, type FitResult } from './rackModel';

export type ShiftPlan =
  | { ok: true; moves: { id: string; ru: number }[] }
  /** Nothing moves: `id` is the unit that can't, and why. */
  | { ok: false; id: string; fit: FitResult };

/** Shift every mounted unit in `ids` by `delta` U. All of them move, or none do. */
export function planShift(racks: readonly Rack[], devices: readonly Device[], ids: Iterable<string>, delta: number): ShiftPlan {
  const want = new Set(ids);
  const rackOf = new Map(racks.map((r) => [r.id, r]));
  const mounted = devices.filter((d) => d.ru != null && d.rackId != null && rackOf.has(d.rackId));
  const moving = mounted.filter((d) => want.has(d.id));
  const staying = mounted.filter((d) => !want.has(d.id));
  for (const d of moving) {
    const rack = rackOf.get(d.rackId!)!;
    const slot = { ...slotOf(d), ru: d.ru! + delta };
    const fit = canFit(rack, staying, slot);
    if (!fit.ok) return { ok: false, id: d.id, fit };
  }
  return { ok: true, moves: moving.map((d) => ({ id: d.id, ru: d.ru! + delta })) };
}
