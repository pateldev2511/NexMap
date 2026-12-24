/** Magnetic linking on the network canvas — pure. The rack equivalent is rack/portSnap.ts. */
import type { Device } from '@/model/types';
import type { Pt } from './connector';

/** How close (screen px) the pointer must come to a device's edge for the link to grab it. */
export const LINK_REACH_PX = 40;

/** Distance from a point to a device's box; 0 inside it. */
export function distanceToDevice(d: Device, p: Pt): number {
  const dx = Math.max(d.x - p.x, 0, p.x - (d.x + d.width));
  const dy = Math.max(d.y - p.y, 0, p.y - (d.y + d.height));
  return Math.hypot(dx, dy);
}

/** The device a link end at `p` should attach to, or null. `reach` is in canvas units. */
export function nearestDevice(
  devices: readonly Device[],
  p: Pt,
  reach: number,
  exclude?: string,
): Device | null {
  let best: Device | null = null;
  let bestD = Infinity;
  for (const d of devices) {
    if (d.id === exclude) continue;
    const dist = distanceToDevice(d, p);
    if (dist <= reach && dist < bestD) {
      best = d;
      bestD = dist;
    }
  }
  return best;
}
