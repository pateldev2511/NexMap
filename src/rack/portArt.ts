/**
 * Every port of a unit, drawn as the socket it is — the one place that decides jack, keystone,
 * cage, coupler or outlet. Generic art and vendor skins both draw ports through here, from the
 * same layout hit-testing uses, so the two can never disagree about a port.
 */
import type { Device } from '@/model/types';
import { isPowerPort } from '@/model/powerPorts';
import { devicePortLayout } from './portLayouts';
import { jackPart, outletPart, sfpPart } from './faceParts';
import { buttonPart, c19Part, couplerPart, slotPart, usbPart } from './gearParts';
import { couplerColor, faceStyleFor, isC19, isFibrePort, isOpticalPort, isQuadPort } from './faceStyle';
import { panelKindFor } from './panelKind';
import { opticBlock } from './gearZones';
import { switchFaceZones } from './faceZones';
import type { PortRect, Rect } from './rackLayout';

export function portParts(device: Device, p: Rect, rects: PortRect[] = devicePortLayout(device, p)): string[] {
  const ifaces = new Map((device.interfaces ?? []).map((i) => [i.id, i]));
  const kind = panelKindFor(device.type);
  const allFibre = kind === 'patch' && faceStyleFor(device) === 'fiber';
  return rects.map((r) => {
    const port = ifaces.get(r.ifaceId) ?? { id: r.ifaceId, name: r.name };
    if (isPowerPort(device, port)) return isC19(port) ? c19Part(r) : outletPart(r.x, r.y, r.w, r.h);
    if (kind === 'patch')
      return allFibre || isFibrePort(port) ? couplerPart(r, couplerColor(port, device)) : jackPart(r.x, r.y, r.w, r.h, true);
    return isOpticalPort(port, device.type) ? slotPart(r, isQuadPort(port)) : jackPart(r.x, r.y, r.w, r.h);
  });
}

/**
 * What sits right of a switch's ports. Uplink cages are only drawn when the unit lists no
 * pluggable ports of its own: once it does, those are the uplinks.
 */
export function uplinkParts(device: Device, p: Rect): string[] {
  const ports = device.interfaces ?? [];
  const optics = ports.filter((i) => isOpticalPort(i, device.type));
  if (optics.length === 0) {
    const c = switchFaceZones(p).cages!;
    return [0, 1].map((i) => sfpPart(c.x, c.y + c.h / 2 - 10.5 + i * 11, c.w, 10));
  }
  const { aux } = opticBlock(p, ports.length, optics.length, optics.some(isQuadPort));
  if (!aux) return [];
  // Management and console, then USB and reset: an all-optical unit keeps its copper here.
  const y = aux.y + aux.h / 2;
  return [
    jackPart(aux.x, y - 10.5, 12, 10),
    jackPart(aux.x, y + 0.5, 12, 10),
    usbPart(aux.x + 15.5, y - 8.5),
    buttonPart(aux.x + 19.6, y + 5.4, 1.8, '#94a3b8'),
  ];
}
