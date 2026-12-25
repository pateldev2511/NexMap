/**
 * Absolute port geometry for the unified row canvas (W6b) — pure, no React.
 *
 * ONE source of truth on purpose. The drawn jacks and the hit targets must come
 * from the same computation, or you get the precise desync `PATCH_PORT_OPTS`
 * warns about in rackLayout.ts: a panel that DRAWS its ports in one place and
 * ACCEPTS clicks in another, so cabling lands on the wrong port. RowScene renders
 * from this array and RackRow hit-tests the same array.
 *
 * Coordinates are row-SVG user space (the same space `svgPoint` produces), so a
 * hit test needs no per-rack transform.
 */
import { bayOrigin, deviceRect, type Rect } from './rackLayout';
import { devicePortLayout } from './rackDeviceArt';
import { slotOf } from './rackModel';
import type { PortTarget } from './portHit';
import type { DeviceBox } from './portSnap';
import type { Device, Rack } from '@/model/types';

/** The subset of the row's column layout this needs. */
export interface PortCol {
  rack: Rack;
  frontX: number;
  rearX: number;
  /** Top of the cabinet. */
  y: number;
}

/**
 * Every visible port across every rack in the row.
 *
 * Rear-mounted gear only contributes ports when the rear face is shown — cabling
 * to a port you cannot see would be a click into the void.
 */
export function rowPortTargets(
  cols: readonly PortCol[],
  devices: readonly Device[],
  showRear: boolean,
): PortTarget[] {
  const out: PortTarget[] = [];
  for (const col of cols) {
    for (const d of devices) {
      if (d.rackId !== col.rack.id || d.ru == null) continue;
      const slot = slotOf(d);
      // 0U rail gear (PDUs, vertical managers) has no faceplate jack grid.
      if (slot.mount === 'rail') continue;
      const face = slot.side ?? 'front';
      if (face === 'rear' && !showRear) continue;
      const colX = face === 'rear' ? col.rearX : col.frontX;
      const origin = bayOrigin(colX, col.y);
      const r = deviceRect(col.rack, d);
      const panel: Rect = { x: origin.x + r.x, y: origin.y + r.y, w: r.w, h: r.h };
      for (const pr of devicePortLayout(d, panel)) {
        out.push({
          deviceId: d.id,
          ifaceId: pr.ifaceId,
          x: pr.x,
          y: pr.y,
          w: pr.w,
          h: pr.h,
        });
      }
    }
  }
  return out;
}

/** Group targets by device, so a renderer can draw one device's jacks together. */
export function groupPortsByDevice(
  targets: readonly PortTarget[],
): Map<string, PortTarget[]> {
  const byDevice = new Map<string, PortTarget[]>();
  for (const t of targets) {
    const list = byDevice.get(t.deviceId);
    if (list) list.push(t);
    else byDevice.set(t.deviceId, [t]);
  }
  return byDevice;
}

/**
 * Every visible device's panel, in row-SVG space — what "drop it on that box" tests
 * against. Same visibility rules as the ports: no box for gear you can't see.
 */
export function rowDeviceBoxes(
  cols: readonly PortCol[],
  devices: readonly Device[],
  showRear: boolean,
): DeviceBox[] {
  const out: DeviceBox[] = [];
  for (const col of cols) {
    for (const d of devices) {
      if (d.rackId !== col.rack.id || d.ru == null) continue;
      const slot = slotOf(d);
      if (slot.mount === 'rail' || (slot.side === 'rear' && !showRear)) continue;
      const origin = bayOrigin(slot.side === 'rear' ? col.rearX : col.frontX, col.y);
      const r = deviceRect(col.rack, d);
      out.push({ id: d.id, box: { x: origin.x + r.x, y: origin.y + r.y, w: r.w, h: r.h } });
    }
  }
  return out;
}
