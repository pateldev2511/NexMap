/**
 * Per-kind port geometry — pure, and deliberately a LEAF module.
 *
 * Extracted from `rackDeviceArt.ts` to break an import cycle: the vendor skins need
 * this layout to draw outlets, while the generic art needs the skins (it falls back
 * to them). With the layout here, both art modules depend on this and on each other
 * in one direction only. ESM cycles compile fine and then hand you `undefined` at
 * module-init time, so the cycle is worth avoiding rather than tolerating.
 *
 * This is the single source of truth for WHERE a port is: the artwork draws from its
 * result and hit-testing consumes the same rects.
 */
import { portLayout, PATCH_PORT_OPTS, type Rect, type PortRect } from './rackLayout';
import { panelKindFor } from './panelKind';
import { slotOf } from './rackModel';
import { faceStyleFor, isFibrePort, isOpticalPort, isQuadPort } from './faceStyle';
import { gearZones, isThumb, opticBlock, pduHeadHeight } from './gearZones';
import {
  applianceFaceZones,
  patchPanelRows,
  serverFaceZones,
  switchFaceZones,
  upsFaceZones,
} from './faceZones';
import { panelSockets } from '@/model/coupling';
import { hasParts } from '@/model/parts';
import type { Device } from '@/model/types';
import { partRects } from './partLayout';

/** A cage or coupler is wider than it is tall; a copper jack is square. */
const squash = (r: PortRect, aspect: number): PortRect => {
  const h = Math.min(r.h, r.w / aspect);
  return { ...r, y: r.y + (r.h - h) / 2, h };
};
const COUPLER = 1.4;

/** `portLayout` keeps 4px clear above and below; a zone that already did would lose it twice. */
const bare = (z: Rect): Rect => ({ ...z, y: z.y - 4, h: z.h + 8 });

/** Whether the faces of a device come from its parts. A strip in a side channel keeps its column. */
export const isComposed = (device: Device): boolean => hasParts(device) && slotOf(device).mount !== 'rail';

/** Whether there is anything to cable on the back of a device, as seen from its own front. */
export const hasRearPorts = (device: Device): boolean => isComposed(device) && (device.interfaces ?? []).some((i) => i.side === 'rear');

/**
 * Where each port is on one face of the device. The rear half of a joined pair is the back of its front one's socket, so
 * it is in the same place: a cable behind the panel ends there, and nothing is drawn twice over.
 */
export function devicePortLayout(device: Device, panel: Rect, face: 'front' | 'rear' = 'front'): PortRect[] {
  if (isComposed(device)) return partRects(device, panel, face).flatMap((p) => p.ports);
  if (face === 'rear') return [];
  const sockets = panelSockets(device);
  const all = device.interfaces ?? [];
  if (sockets.length === all.length) return socketLayout(device, panel);
  const rects = socketLayout({ ...device, interfaces: sockets }, panel);
  const at = new Map(rects.map((r) => [r.ifaceId, r]));
  const shown = new Set(sockets.map((i) => i.id));
  return [
    ...rects,
    ...all.flatMap((i) => {
      const front = shown.has(i.id) ? undefined : at.get(i.throughTo ?? '');
      return front ? [{ ...front, ifaceId: i.id, name: i.name }] : [];
    }),
  ];
}

/** What there is to draw: each socket once. */
export const deviceSockets = (device: Device, panel: Rect): PortRect[] =>
  devicePortLayout(device, panel).slice(0, panelSockets(device).length);

function socketLayout(device: Device, panel: Rect): PortRect[] {
  const ifaces = device.interfaces ?? [];
  const ports = ifaces.map((i) => ({ id: i.id, name: i.name }));
  const optics = new Map<string, number>();
  for (const i of ifaces) if (isOpticalPort(i, device.type)) optics.set(i.id, isQuadPort(i) ? 2.1 : 1.45);
  // The shape belongs to the port, so the drawing, the click target and the cable end agree.
  const shaped = (rects: PortRect[]) => rects.map((r) => (optics.has(r.ifaceId) ? squash(r, optics.get(r.ifaceId)!) : r));
  const kind = panelKindFor(device.type);
  if (ports.length === 0) return [];
  const style = slotOf(device).mount === 'rail' ? null : faceStyleFor(device);
  if (style === 'console') {
    // One numbered row up to 16 lines, as the real thing is built; two for a 32 or 48.
    const z = gearZones(style, panel, ports.length);
    return portLayout(bare(z.ports), ports, { rows: ports.length <= 16 ? 1 : 2, groupEvery: 8, groupGap: 8, nameZone: 0, rightInset: 0, maxJack: 16 });
  }
  if (style === 'psu') {
    const z = gearZones(style, panel, ports.length);
    return portLayout(z.ports, ports, { rows: ports.length <= 8 ? 1 : 2, nameZone: 0, rightInset: 0, maxJack: 14 });
  }
  if (style === 'fiber') {
    // Cassettes of twelve: the wider gaps hold their push-pins.
    return portLayout(panel, ports, { ...PATCH_PORT_OPTS, groupGap: isThumb(panel) ? 3 : 12, gap: 2.5, rows: patchPanelRows(ports.length) })
      .map((r) => squash(r, COUPLER));
  }
  if (style && style !== 'blank' && style !== 'brush' && style !== 'shelf') {
    const z = gearZones(style, panel, ports.length);
    const rows = style === 'gpu' || style === 'blade' || ports.length <= 6 ? 1 : 2;
    return shaped(portLayout(bare(z.ports), ports, { rows, nameZone: 0, rightInset: 0, maxJack: 12 }));
  }
  if (kind === 'server') {
    // Laid out INSIDE the reserved port band, so vents/fans/drives — which derive
    // from the same zones — cannot collide with a jack. See faceZones.ts.
    const z = serverFaceZones(panel);
    return shaped(portLayout(z.ports, ports, { gap: 3, nameZone: 0, rightInset: 0, maxJack: 12 }));
  }
  if (kind === 'ups') {
    // Outlets are REAL cablable ports (user decision 2026-08-09): documenting which
    // feed a device is corded into is ordinary infrastructure work. Laid out with the
    // same `portLayout` as data jacks so there is one geometry implementation, and
    // drawn from this same result so a click always lands where the outlet is.
    if (slotOf(device).mount === 'rail') {
      // A 0U vertical PDU: one column down the strip.
      // Below the breaker, meter and feed letter. A strip too short for every outlet (a library
      // thumbnail) shows the ones that fit.
      const top = pduHeadHeight(panel);
      const column = { ...panel, y: panel.y + top, h: Math.max(6, panel.h - top - 4) };
      const fits = ports.slice(0, Math.max(1, Math.floor(column.h / 3.5)));
      // Spread down the whole strip, as on the real thing, not bunched in the middle.
      const pitch = column.h / fits.length;
      const size = Math.min(11, panel.w - 4);
      const h = Math.min(size, Math.max(2, pitch - 1.5));
      return fits.map((port, i) => ({
        x: panel.x + (panel.w - size) / 2,
        y: column.y + pitch * (i + 0.5) - h / 2,
        w: size,
        h,
        ifaceId: port.id,
        name: port.name,
      }));
    }
    const z = upsFaceZones(panel);
    return portLayout(z.outlets, ports, { rows: 1, nameZone: 0, rightInset: 0, maxJack: 14 });
  }
  // A cable manager or blanking panel genuinely has nothing to cable.
  if (kind === 'psu' || kind === 'cable-mgr' || kind === 'blank') return [];
  if (kind === 'patch') {
    // Rows derive from PHYSICAL DENSITY (24 keystones per 19" row), so a 24-port
    // panel is 1×24 and a 48-port panel is 2×24 — one row of 48 would need ~744mm
    // of a ~450mm panel and does not exist as hardware. Shared opts with the photo
    // skin so drawn ports and hit markers always align.
    const fibre = new Set((device.interfaces ?? []).filter(isFibrePort).map((i) => i.id));
    return portLayout(panel, ports, {
      ...PATCH_PORT_OPTS,
      rows: patchPanelRows(ports.length),
    }).map((r) => (fibre.has(r.ifaceId) ? squash(r, COUPLER) : r));
  }
  if (kind === 'switch' || kind === 'firewall') {
    // Switches DO stack 24/48 ports in two staggered rows (odd top / even
    // bottom via the column-major fill), separated into banks of 6. Laid out in
    // the reserved band so vents and SFP cages can't sit on a jack.
    const z = switchFaceZones(panel);
    // On a 1U front the row height decides: anything wider than this would be a letterbox.
    const rj45 = { groupEvery: 6, groupGap: 6, nameZone: 0, rightInset: 0, maxJack: panel.h < 44 ? 16 : 20 };
    if (optics.size > 0) {
      // Pluggable ports fill an all-optical face, or form the uplink block of a copper one.
      const quad = ports.some((q) => (optics.get(q.id) ?? 0) > 2);
      const { block } = opticBlock(panel, ports.length, optics.size, quad);
      const all = optics.size === ports.length;
      const slots = portLayout(bare(block), ports.filter((q) => optics.has(q.id)), {
        rows: optics.size > (all ? 8 : 1) ? 2 : 1,
        gap: all ? 3 : 2, groupEvery: all ? (quad ? 4 : 6) : 0, groupGap: 6, nameZone: 0, rightInset: 0, maxJack: quad ? 25 : panel.h < 44 ? 20 : 26,
      });
      const copper = portLayout(bare({ ...z.ports, w: Math.max(20, block.x - 8 - z.ports.x) }), ports.filter((q) => !optics.has(q.id)), rj45);
      const at = new Map([...shaped(slots), ...copper].map((r) => [r.ifaceId, r]));
      return ports.flatMap((q) => at.get(q.id) ?? []);
    }
    return portLayout(bare(z.ports), ports, rj45);
  }
  if (kind === 'appliance') {
    // Router / LB / WLC: a sparse row of interface ports. Console/mgmt live in the
    // aux zone and are drawn by the art, not modelled as interfaces.
    const z = applianceFaceZones(panel);
    return shaped(portLayout(z.ports, ports, { rows: 1, nameZone: 0, rightInset: 0, maxJack: optics.size ? 17 : 13 }));
  }
  return portLayout(panel, ports);
}
