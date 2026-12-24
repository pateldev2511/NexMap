/**
 * Zone geometry for the dedicated faceplates (faceStyle.ts) — pure, a leaf like faceZones.ts.
 * The port layout and the art both derive from these, so nothing is ever drawn over a port.
 */
import type { Rect } from './rackLayout';
import type { FaceStyle } from './faceStyle';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export interface GearZones {
  /** Printed marking and controls. */
  label: Rect;
  /** RESERVED for ports; zero-width when the unit has none. */
  ports: Rect;
  /** Everything the unit is recognised by: bays, magazines, modules, mesh. */
  field: Rect;
}

/** Left column, field to the right of it. `h` insets keep clear of the folded plate edges. */
export function gearZones(style: FaceStyle, p: Rect, ports: number): GearZones {
  const small = p.w < 200;
  const labelW = small ? p.w * 0.2 : clamp(p.w * (style === 'psu' ? 0.18 : 0.2), 52, 116);
  const pad = small ? 2 : 9;
  const x0 = p.x + labelW;
  const right = p.x + p.w - pad;
  const w = Math.max(4, right - x0);
  const label = { x: p.x, y: p.y, w: labelW, h: p.h };
  const zero = { x: x0, y: p.y, w: 0, h: 0 };
  const row = (y: number, h: number, x: number, rw: number): Rect => ({ x, y, w: Math.max(4, rw), h: Math.max(6, h) });
  const each = small ? 5 : 15;
  switch (style) {
    case 'gpu': {
      // Intake mesh over a lower deck: network ports, then drives.
      const deck = clamp(p.h * 0.29, 9, 38);
      const y = p.y + p.h - deck - 3;
      return { label, ports: ports ? row(y, deck, x0, Math.min(w * 0.4, ports * each + 4)) : zero, field: row(p.y + 5, y - p.y - 9, x0, w) };
    }
    case 'blade':
      // Name, ports and controls share the top bezel; the blades fill the rest.
      return {
        label: { x: p.x, y: p.y, w: p.w * 0.34, h: Math.min(18, p.h * 0.2) },
        ports: ports ? row(p.y + 2, Math.min(15, p.h * 0.18), p.x + p.w * 0.36, Math.min(p.w * 0.3, ports * each + 4)) : zero,
        field: row(p.y + Math.min(19, p.h * 0.2), p.h * 0.8 - (p.h > 90 ? 0 : 3) + Math.max(0, p.h * 0.2 - 19) - 6, p.x + pad, p.w - pad * 2),
      };
    case 'nas':
    case 'tape':
    case 'psu': {
      const pw = ports ? Math.min(w * 0.32, ports * each + 4) : 0;
      if (style === 'psu')
        return { label, ports: ports ? row(p.y + 5, p.h - 10, right - pw, pw) : zero, field: row(p.y + 5, p.h - 10, x0, w - (ports ? pw + 6 : 0)) };
      return { label, ports: ports ? row(p.y + 4, p.h - 8, x0, pw) : zero, field: row(p.y + 4, p.h - 8, x0 + (ports ? pw + 5 : 0), w - (ports ? pw + 5 : 0)) };
    }
    case 'console': {
      const aux = small ? 0 : Math.min(74, p.w * 0.14);
      return { label, ports: row(p.y + 4, p.h - 8, x0, w - aux - 6), field: row(p.y + 4, p.h - 8, right - aux, aux) };
    }
    case 'kvm':
    case 'pc': {
      const pw = ports ? Math.min(w * 0.2, Math.max(ports * each, small ? 6 : 18)) : 0;
      return { label, ports: ports ? row(p.y + 5, p.h - 10, right - pw, pw) : zero, field: row(p.y + 4, p.h - 8, x0, w - (ports ? pw + 6 : 0)) };
    }
    default:
      return { label, ports: zero, field: row(p.y + 4, p.h - 8, x0, w) };
  }
}

/** Panels this far below real size (a library thumbnail) draw the big shapes only. */
export const isThumb = (p: Rect) => p.w < 200;

/**
 * Where a switch or firewall puts pluggable ports: all of them across the face, or as an uplink
 * block at the right of the copper. `aux` is the management pair of an all-optical unit.
 */
export function opticBlock(p: Rect, total: number, optics: number, quad: boolean): { block: Rect; aux: Rect | null } {
  const right = p.x + p.w - 7;
  const y = p.y + 4;
  const h = Math.max(10, p.h - 8);
  if (optics === total) {
    const x = p.x + clamp(p.w * 0.18, 48, 96) + 38;
    const auxW = p.w < 400 ? 0 : 27;
    return { block: { x, y, w: Math.max(20, right - x - (auxW ? auxW + 8 : 0)), h }, aux: auxW ? { x: right - auxW, y, w: auxW, h } : null };
  }
  const cols = Math.ceil(optics / 2);
  const w = Math.min(p.w * 0.36, cols * (quad ? 25 : 19));
  return { block: { x: right - w, y, w, h }, aux: null };
}

/** The top of a vertical PDU: breaker, meter and feed letter, above the first outlet. */
export function pduHeadHeight(p: Rect): number {
  return p.h >= 300 ? 64 : p.h >= 60 ? 33 : 20;
}
