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
import { devicePortLayout, hasRearPorts } from './portLayouts';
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
  for (const { device, panel, face } of rowFaces(cols, devices, showRear))
    for (const { ifaceId, x, y, w, h } of devicePortLayout(device, panel, face)) out.push({ deviceId: device.id, ifaceId, x, y, w, h });
  return out;
}

/**
 * Each face of each unit that can be cabled, where it is drawn: the front in the column of the
 * side it is mounted on, and the back of a unit with ports there in the other column.
 */
function rowFaces(cols: readonly PortCol[], devices: readonly Device[], showRear: boolean): { device: Device; panel: Rect; face: 'front' | 'rear' }[] {
  const byRack = new Map(cols.map((c) => [c.rack.id, c]));
  return devices.flatMap((device) => {
    const col = device.ru == null ? undefined : byRack.get(device.rackId ?? '');
    const slot = slotOf(device);
    // 0U rail gear (PDUs, vertical managers) has no faceplate jack grid.
    if (!col || slot.mount === 'rail') return [];
    const r = deviceRect(col.rack, device);
    return (['front', 'rear'] as const).flatMap((face) => {
      if (face === 'rear' && !hasRearPorts(device)) return [];
      const seen = (slot.side === 'rear') === (face === 'rear') ? 'front' : 'rear';
      if (seen === 'rear' && !showRear) return [];
      const origin = bayOrigin(seen === 'rear' ? col.rearX : col.frontX, col.y);
      return [{ device, face, panel: { x: origin.x + r.x, y: origin.y + r.y, w: r.w, h: r.h } }];
    });
  });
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
  return rowFaces(cols, devices, showRear).map(({ device, panel }) => ({ id: device.id, box: panel }));
}
