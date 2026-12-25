/**
 * Dedicated faceplates: units whose front (or back) is nothing like a switch, server or UPS.
 * `faceStyleFor` picks the style, `gearZones` places everything, the parts kit draws it, and
 * ports always come from `portParts`. Returns null when the general art should draw the unit.
 */
import { panelSockets } from '@/model/coupling';
import type { Device } from '@/model/types';
import { faceStyleFor, isOpticalPort, type FaceStyle } from './faceStyle';
import { gearZones, isThumb, pduHeadHeight } from './gearZones';
import { devicePortLayout, deviceSockets } from './portLayouts';
import { portParts } from './portArt';
import { labelRoom, patchPanelRows } from './faceZones';
import { drivePart, fanPart, jackPart, labelPart, lcdPart, ledPart, n, platePart, range, sfpPart, ventPart, REAR_LABEL_INSET } from './faceParts';
import { barPart, bladePart, bracketPart, buttonPart, carrierPart, inletPart, intakePart, magazinePart, modulePart, supplyPart, usbPart } from './gearParts';
import type { PortRect, Rect } from './rackLayout';

const INK = { model: '#eef3f8', maker: '#a9b7c6' };
const EDGE = '#0a0e12';
const FONT = 'font-family="Inter Variable,Inter,ui-sans-serif,system-ui,Helvetica,Arial,sans-serif"';

/** Names the library gives passive panels: printing them back on the plate says nothing. */
const STOCK_NAME = /^(blank(ing panel)?|brush panel|shelf)( \d+)?$/i;

const small = (t: string, x: number, y: number, size: number, fill: string, anchor = 'middle') =>
  `<text x="${n(x)}" y="${n(y)}" text-anchor="${anchor}" ${FONT} font-size="${size}" font-weight="600" fill="${fill}">${t}</text>`;

/** Split a rect into equal columns. */
function columns(r: Rect, count: number, gap: number): Rect[] {
  const w = (r.w - gap * (count - 1)) / count;
  return w > 0 ? range(count).map((i) => ({ x: r.x + i * (w + gap), y: r.y, w, h: r.h })) : [];
}

/** Display and power button under the marking of a tall unit. */
function controls(label: Rect, ring: string): string[] {
  if (label.h < 44 || label.w < 60) return [];
  const y = label.y + label.h - 15;
  return [lcdPart(label.x + 9, y, 30, 10), buttonPart(label.x + 48, y + 5, 3, ring), usbPart(label.x + 57, y + 2.8)];
}

export function gearFaceParts(device: Device, p: Rect, face: 'front' | 'rear'): string[] | null {
  const style = faceStyleFor(device);
  if (!style) return face === 'rear' && isOpticSwitch(device) ? opticSwitchRear(device, p) : null;
  const rear = REARS[style];
  if (face === 'rear' && rear) return rear(device, p);
  return FRONTS[style](device, p);
}

const isOpticSwitch = (d: Device) => d.type === 'switch' && portCount(d) > 0 && d.interfaces!.every((i) => isOpticalPort(i, d.type));

/** Back of an all-optical switch: two supplies beside a wall of hot-swap fan trays. */
function opticSwitchRear(device: Device, p: Rect): string[] {
  const { out, x0, right } = back(device, p, 'switch');
  const h = Math.min(p.h - 6, 40);
  const y = p.y + (p.h - h) / 2;
  const w = Math.min(78, (right - x0) * 0.2);
  out.push(supplyPart({ x: right - w, y, w, h }), supplyPart({ x: right - w * 2 - 4, y, w, h }));
  const trays = columns({ x: x0 + 36, y, w: right - w * 2 - 10 - x0 - 36, h }, p.w > 400 ? (p.h > 44 ? 4 : 5) : 2, 3);
  if (p.w > 400) out.push(jackPart(x0 + 1, p.y + p.h / 2 - 6, 13, 12), usbPart(x0 + 18, p.y + p.h / 2 - 2.6, 10, 5));
  for (const t of trays) {
    out.push(modulePart(t));
    if (t.w < 14) continue;
    const r = Math.min(t.h / 2 - 2.5, t.w * 0.3);
    out.push(fanPart(t.x + r + 4, y + h / 2, r), barPart(t.x + t.w - 6.4, y + h * 0.18, 3.6, h * 0.64, '#c0592b'));
    if (t.w > 40) out.push(ledPart(t.x + t.w - 11, y + 4.6, undefined, 1.2));
  }
  return out;
}

type Draw = (device: Device, p: Rect) => string[];

function plate(device: Device, p: Rect, room: number, fill = '#262e38', ink = INK, led = 'url(#rkLedG)'): string[] {
  return [...platePart(p, fill, EDGE), ...labelPart(device, p, room, ink), ledPart(p.x + p.w - 4, p.y + 5, led)];
}

const portCount = (d: Device) => panelSockets(d).length;

const FRONTS: Record<FaceStyle, Draw> = {
  // Serial lines in the pale blue every console port wears, numbered, with LAN and USB beside.
  console(device, p) {
    const z = gearZones('console', p, portCount(device));
    const out = plate(device, p, z.label.w - 12);
    const rects = devicePortLayout(device, p);
    const rows = rects.length <= 16 ? 1 : 2;
    const last = rects.length - 1;
    rects.forEach((r, i) => {
      // One painted block per bank of eight, under the jacks.
      if (rows === 1 && i % 8 === 0 && !isThumb(p)) {
        const to = rects[Math.min(last, i + 7)]!;
        out.push(`<rect x="${n(r.x - 2)}" y="${n(r.y - 6.2)}" width="${n(to.x + to.w - r.x + 4)}" height="${n(r.h + 8.2)}" rx="1.6" fill="#6db5dc"/>`);
      }
      if (rows === 1 && r.w >= 9) out.push(small(`${i + 1}`, r.x + r.w / 2, r.y - 1.3, 4.6, '#0c2433'));
    });
    out.push(...portParts(device, p, rects));
    const a = z.field;
    if (a.w > 40) {
      const cy = a.y + a.h / 2;
      out.push(jackPart(a.x + 6, cy - 6, 13, 12), jackPart(a.x + 21, cy - 6, 13, 12));
      out.push(small('LAN', a.x + 20, cy - 7.6, 4.2, INK.maker));
      out.push(usbPart(a.x + 42, cy - 5.4, 10, 4.6), usbPart(a.x + 42, cy + 0.8, 10, 4.6));
      out.push(...[0, 1, 2].map((i) => ledPart(a.x + 61, cy - 5 + i * 5, i === 2 ? 'url(#rkLedA)' : undefined, 1.2)));
    }
    return out;
  },

  gpu(device, p) {
    const z = gearZones('gpu', p, portCount(device));
    const out = plate(device, p, z.label.w - 12);
    const f = z.field;
    out.push(intakePart(f, f.w > 300 ? Math.max(3, Math.min(5, Math.round(f.w / Math.max(40, f.h * 1.25)))) : 2));
    // Pull bars at both ends of the mesh, and the accent strip under it.
    if (f.h > 24) {
      for (const x of [f.x + 6, f.x + f.w - 11]) out.push(barPart(x, f.y + f.h * 0.16, 5, f.h * 0.68));
      out.push(`<rect x="${n(f.x)}" y="${n(f.y + f.h + 1.2)}" width="${n(f.w)}" height="1.3" rx="0.6" fill="#3fbf7f"/>`);
    }
    const deckY = f.y + f.h + 4;
    const deckH = p.y + p.h - 4 - deckY;
    const x0 = z.ports.w ? z.ports.x + z.ports.w + 6 : f.x;
    if (deckH > 8) {
      const deck = { x: x0, y: deckY, w: f.x + f.w - x0, h: deckH };
      const bays = columns(deck, isThumb(p) ? 4 : 8, 3);
      out.push(...bays.map((b) => (b.w > b.h * 1.3 ? carrierPart(b) : drivePart(b.x, b.y, b.w, b.h))));
    }
    out.push(...portParts(device, p), ...controls(z.label, '#3fbf7f'));
    return out;
  },

  blade(device, p) {
    const z = gearZones('blade', p, portCount(device));
    const out = [...platePart(p, '#232b34', EDGE)];
    out.push(...labelPart(device, { ...p, h: Math.min(30, z.label.h + 6) }, z.label.w - 12, INK));
    if (!isThumb(p)) {
      // Chassis controller, at the right of the top bezel.
      const x = p.x + p.w - 118;
      out.push(lcdPart(x, p.y + 3.5, 46, 11), buttonPart(x + 55, p.y + 9, 2.6, '#38bdf8'), usbPart(x + 64, p.y + 6.9), usbPart(x + 75, p.y + 6.9));
      out.push(ledPart(x + 92, p.y + 9), ledPart(x + 99, p.y + 9), ledPart(x + 106, p.y + 9, 'url(#rkLedA)'));
    }
    const f = z.field;
    out.push(`<rect x="${n(f.x - 2)}" y="${n(f.y - 2)}" width="${n(f.w + 4)}" height="${n(f.h + 4)}" rx="1.6" fill="#05070a"/>`);
    const count = p.w >= 450 ? 10 : isThumb(p) ? 8 : 5;
    out.push(...columns(f, count, isThumb(p) ? 1.2 : 2).map(bladePart), ...portParts(device, p));
    return out;
  },

  nas(device, p) {
    const z = gearZones('nas', p, portCount(device));
    const tiny = isThumb(p);
    const out = plate(device, p, z.label.w - (tiny ? 4 : 30));
    if (!tiny) {
      const x = z.label.x + z.label.w - 14;
      const cy = p.y + p.h / 2;
      out.push(buttonPart(x, cy - 4, 3.2, '#38bdf8'), ledPart(x - 4, cy + 6.5, undefined, 1.2), ledPart(x, cy + 6.5, undefined, 1.2), ledPart(x + 4, cy + 6.5, 'url(#rkLedA)', 1.2));
    }
    out.push(`<rect x="${n(z.field.x - 1.6)}" y="${n(z.field.y - 1.6)}" width="${n(z.field.w + 3.2)}" height="${n(z.field.h + 3.2)}" rx="1.6" fill="#05070a"/>`);
    out.push(...columns(z.field, 4, 2.4).map(carrierPart), ...portParts(device, p));
    return out;
  },

  // Two magazines behind smoked doors, the operator panel between them.
  tape(device, p) {
    const z = gearZones('tape', p, portCount(device));
    const out = plate(device, p, z.label.w - 12);
    const f = z.field;
    const mid = Math.min(84, f.w * 0.2);
    const side = (f.w - mid - 8) / 2;
    const doors = [{ x: f.x, y: f.y, w: side, h: f.h }, { x: f.x + side + mid + 8, y: f.y, w: side, h: f.h }];
    doors.forEach((d, i) => {
      out.push(modulePart(d, '#2b343f'));
      const grip = Math.min(13, d.w * 0.1);
      const win = { x: d.x + (i ? 5 : grip + 2), y: d.y + 4, w: d.w - grip - 7, h: d.h - 8 };
      if (win.w < 6 || win.h < 5) return;
      out.push(magazinePart(win));
      // Smoked acrylic: a tint, and one diagonal reflection.
      out.push(`<rect x="${n(win.x)}" y="${n(win.y)}" width="${n(win.w)}" height="${n(win.h)}" rx="1.2" fill="#0a1016" fill-opacity="0.34" stroke="#05070a" stroke-width="0.9"/>`);
      const [gx, gw] = [win.x + win.w * 0.56, win.w * 0.13];
      out.push(`<path d="M${n(gx + win.h * 0.4)} ${n(win.y)}h${n(gw)}L${n(gx + gw)} ${n(win.y + win.h)}h${n(-gw)}Z" fill="#fff" fill-opacity="0.09"/>`);
      if (grip > 7) out.push(barPart(i ? d.x + d.w - grip + 2.4 : d.x + 4, d.y + d.h * 0.2, 4.6, d.h * 0.6));
    });
    const mx = f.x + side + 4;
    if (mid > 40) {
      out.push(modulePart({ x: mx, y: f.y, w: mid, h: f.h }, '#151b22'));
      out.push(lcdPart(mx + 6, f.y + 5, mid - 12, f.h * 0.42));
      const ky = f.y + f.h * 0.42 + 13;
      const cx = mx + mid / 2;
      for (const [dx, d] of [[-24, 'M1.6 -2L-1.6 0L1.6 2Z'], [-8, 'M-2 1.4L0 -1.8L2 1.4Z'], [8, 'M-2 -1.4L0 1.8L2 -1.4Z'], [24, 'M-1.6 -2L1.6 0L-1.6 2Z']] as const)
        out.push(`<rect x="${n(cx + dx - 6)}" y="${n(ky - 4)}" width="12" height="8" rx="2" fill="#3a4551" stroke="#07090d" stroke-width="0.7"/><path d="${d}" transform="translate(${n(cx + dx)} ${n(ky)})" fill="#dbe3ec"/>`);
      out.push(ledPart(cx - 8, f.y + f.h - 4.5, undefined, 1.3), ledPart(cx, f.y + f.h - 4.5, undefined, 1.3), ledPart(cx + 8, f.y + f.h - 4.5, 'url(#rkLedA)', 1.3));
    } else if (mid > 6) out.push(lcdPart(mx, f.y + 2, mid, Math.min(12, f.h - 4)));
    out.push(...portParts(device, p));
    return out;
  },

  // Rectifier modules, each with its own fan, handle and lights, and a shelf controller.
  psu(device, p) {
    const z = gearZones('psu', p, portCount(device));
    const out = plate(device, p, z.label.w - 12);
    const mods = columns(z.field, z.field.w > 300 ? 4 : z.field.w > 150 ? 2 : 3, isThumb(p) ? 1.5 : 4);
    for (const m of mods) {
      out.push(modulePart(m));
      if (m.w < 60) {
        out.push(fanPart(m.x + m.w / 2, m.y + m.h / 2, Math.max(2, Math.min(m.w, m.h) / 2 - 2)));
        continue;
      }
      const r = Math.min(m.h / 2 - 5, m.w * 0.22);
      out.push(fanPart(m.x + r + 5, m.y + m.h / 2, r));
      const vx = m.x + r * 2 + 11;
      const vw = m.x + m.w - 15 - vx;
      if (vw > 8) {
        out.push(ventPart(vx, m.y + 6, vw, m.h * 0.44));
        out.push(ledPart(vx + 3, m.y + m.h * 0.66 + 1, undefined, 1.4), ledPart(vx + 10, m.y + m.h * 0.66 + 1, undefined, 1.4), ledPart(vx + 17, m.y + m.h * 0.66 + 1, '#3a2b14', 1.4));
        out.push(small('AC', vx + 3, m.y + m.h - 5, 4, INK.maker), small('DC', vx + 10, m.y + m.h - 5, 4, INK.maker), small('!', vx + 17, m.y + m.h - 5, 4, INK.maker));
      }
      out.push(barPart(m.x + m.w - 10, m.y + m.h * 0.14, 5, m.h * 0.72));
    }
    out.push(...controls(z.label, '#f0a53a'), ...portParts(device, p));
    return out;
  },

  // Cassettes of twelve couplers on a black enclosure, push-pins between them.
  fiber(device, p) {
    const rects = deviceSockets(device, p);
    const out = plate(device, p, labelRoom('patch', p), '#2a323c', INK, '#3a4654');
    const rows = patchPanelRows(rects.length);
    const bank = 6 * rows;
    const detail = p.w >= 400;
    for (let i = 0; i < rects.length; i += bank) {
      const a = rects[i]!;
      const b = rects[Math.min(rects.length, i + bank) - 1]!;
      // Same width for a part-filled last cassette: the plate is the module, not the ports.
      const next = rects[i + rows];
      const step = next ? next.x - a.x : a.w;
      const x = a.x - 3;
      const w = rects.length >= bank ? step * 5 + a.w + 6 : b.x + b.w - a.x + 6;
      out.push(modulePart({ x, y: p.y + (rows > 1 ? 0.8 : 2.6), w, h: p.h - (rows > 1 ? 1.6 : 5.2) }, '#454f5b'));
      if (detail)
        out.push(...[x - 3, x + w + 3].map((sx) => `<circle cx="${n(sx)}" cy="${n(p.y + p.h / 2)}" r="2.3" fill="#0b0f13"/><circle cx="${n(sx)}" cy="${n(p.y + p.h / 2 - 0.4)}" r="1.7" fill="#aab4bf"/>`));
    }
    out.push(...portParts(device, p, rects));
    rects.forEach((r, i) => {
      if (r.w < 11) return;
      const bottom = rows > 1 && i % rows === rows - 1;
      out.push(small(`${i + 1}`, r.x + r.w / 2, bottom ? r.y + r.h + 3.9 : r.y - 0.9, 4, '#dfe6ee'));
    });
    return out;
  },

  // A 1U console drawer, shut: the folded screen's edge above the pull-out front.
  kvm(device, p) {
    const z = gearZones('kvm', p, portCount(device));
    const out = plate(device, p, z.label.w - 10);
    const f = z.field;
    out.push(modulePart(f, '#343e4a'));
    const lid = f.h * 0.3;
    // Glass edge of the display with its hinge barrels.
    out.push(`<rect x="${n(f.x + 1)}" y="${n(f.y + 1)}" width="${n(f.w - 2)}" height="${n(lid)}" rx="0.8" fill="#0a0f15"/>`);
    out.push(`<path d="M${n(f.x + 3)} ${n(f.y + 2)}H${n(f.x + f.w - 3)}" stroke="#6fb7d8" stroke-opacity="0.75" stroke-width="0.8"/>`);
    out.push(`<path d="M${n(f.x + 1)} ${n(f.y + lid + 1.6)}H${n(f.x + f.w - 1)}" stroke="#000" stroke-opacity="0.75" stroke-width="1"/>`);
    if (f.w > 160) {
      for (const hx of [f.x + f.w * 0.12, f.x + f.w * 0.82]) out.push(`<rect x="${n(hx)}" y="${n(f.y + 0.4)}" width="${n(f.w * 0.06)}" height="${n(lid + 1.6)}" rx="1.4" fill="#5b6776"/><path d="M${n(hx + 1.5)} ${n(f.y + 1.6)}h${n(f.w * 0.06 - 3)}" stroke="#c6cfd9" stroke-width="0.7"/>`);
      // Slide locks at each end, status lights beside the right one.
      const ly = f.y + lid + 4.4;
      const lh = Math.max(4, f.h - lid - 7);
      for (const lx of [f.x + 6, f.x + f.w - 26]) out.push(`<rect x="${n(lx)}" y="${n(ly)}" width="20" height="${n(lh)}" rx="1.6" fill="#151b22"/>`, barPart(lx + 2, ly + 1.8, 9, lh - 3.6, '#c0592b'));
      out.push(ledPart(f.x + f.w - 36, ly + lh / 2, undefined, 1.3), ledPart(f.x + f.w - 43, ly + lh / 2, '#38bdf8', 1.3));
    }
    // The pull: a recess across the middle with the bar standing in it.
    const hw = f.w * 0.42;
    const hx = f.x + (f.w - hw) / 2;
    const hy = f.y + lid + 3.6;
    const hh = Math.max(3, f.h - lid - 5.4);
    out.push(`<rect x="${n(hx)}" y="${n(hy)}" width="${n(hw)}" height="${n(hh)}" rx="${n(hh / 2)}" fill="#0a0e13" stroke="#0a0e13" stroke-width="0.6"/>`);
    out.push(barPart(hx + 4, hy + hh * 0.24, hw - 8, hh * 0.46));
    out.push(...portParts(device, p));
    return out;
  },

  pc(device, p) {
    const z = gearZones('pc', p, portCount(device));
    const out = plate(device, p, z.label.w - 10);
    const f = z.field;
    const cy = p.y + p.h / 2;
    // Slim optical drive, two USB, power, then the intake.
    const ow = f.w * 0.3;
    out.push(modulePart({ x: f.x, y: cy - 6, w: ow, h: 12 }, '#1a212a'));
    if (ow > 60) {
      out.push(`<path d="M${n(f.x + 5)} ${n(cy)}H${n(f.x + ow - 16)}" stroke="#05070a" stroke-width="1.4"/>`, `<rect x="${n(f.x + ow - 12)}" y="${n(cy - 2)}" width="7" height="4" rx="1" fill="#66727f"/>`);
      out.push(usbPart(f.x + ow + 10, cy - 5.4, 10, 4.6), usbPart(f.x + ow + 10, cy + 0.8, 10, 4.6), buttonPart(f.x + ow + 32, cy, 4, '#38bdf8'));
      out.push(ventPart(f.x + ow + 46, p.y + 5, f.w - ow - 52, p.h - 10));
    }
    out.push(...portParts(device, p));
    return out;
  },

  brush(device, p) {
    const named = !STOCK_NAME.test(device.name.trim()) || !!device.model;
    const out = [...platePart(p, '#262e38', EDGE)];
    const x = p.x + (named ? Math.min(116, p.w * 0.2) : p.w * 0.045);
    const w = p.x + p.w - p.w * 0.045 - x;
    const h = Math.min(p.h * 0.56, 24);
    const y = p.y + (p.h - h) / 2;
    if (named) out.push(...labelPart(device, p, x - p.x - 12, INK));
    out.push(`<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="1.6" fill="#07090c" stroke="#05070a" stroke-width="1.2"/>`);
    // Two rows of nylon meeting in the middle, darker at the meeting line.
    out.push(`<rect x="${n(x + 1)}" y="${n(y + 1.5)}" width="${n(w - 2)}" height="${n(h - 3)}" fill="url(#rkBristle)"/>`);
    out.push(`<path d="M${n(x + 1)} ${n(y + h / 2)}H${n(x + w - 1)}" stroke="#000" stroke-opacity="0.6" stroke-width="1.6"/>`);
    // Aluminium channels that hold the bristles, riveted.
    for (const by of [y - 1.4, y + h - 1.8]) out.push(`<rect data-fx="rail" x="${n(x - 1)}" y="${n(by)}" width="${n(w + 2)}" height="3.2" rx="0.8" fill="#8894a1"/><path d="M${n(x)} ${n(by + 0.7)}h${n(w)}" stroke="#eef3f7" stroke-opacity="0.8" stroke-width="0.6"/>`);
    return out;
  },

  blank(device, p) {
    const out = [...platePart(p, '#2a323c', EDGE)];
    if (!STOCK_NAME.test(device.name.trim()) || device.model) out.push(...labelPart(device, p, Math.min(150, p.w * 0.3), INK));
    // Pressed stiffening ribs, and the quarter-turn latches it snaps in with.
    const y0 = p.y + p.h / 2;
    const count = Math.max(1, Math.min(4, Math.round(p.h / 30)));
    const from = p.x + p.w * (out.length > 7 ? 0.34 : 0.08);
    const to = p.x + p.w * 0.92;
    for (let i = 0; i < count; i++) {
      const y = y0 + (i - (count - 1) / 2) * 26;
      out.push(`<rect x="${n(from)}" y="${n(y - 2.6)}" width="${n(to - from)}" height="5.2" rx="2.6" fill="#000" fill-opacity="0.26"/><path d="M${n(from + 2.6)} ${n(y + 2.4)}H${n(to - 2.6)}" stroke="#fff" stroke-opacity="0.2" stroke-width="0.8"/>`);
    }
    for (const x of [p.x + p.w * 0.955]) out.push(`<circle cx="${n(x)}" cy="${n(y0)}" r="3.6" fill="#0c1015"/><circle cx="${n(x)}" cy="${n(y0)}" r="2.8" fill="#3a4654"/><path d="M${n(x - 1.8)} ${n(y0)}h3.6" stroke="#aeb9c5" stroke-width="0.9"/>`);
    return out;
  },

  // A cantilever tray: open above, a ventilated lip below, the floor running back.
  shelf(device, p) {
    const lip = shelfLip(p);
    const face = { x: p.x, y: p.y + p.h - lip, w: p.w, h: lip };
    const top = platePart(p, '#262e38', EDGE).filter((s) => s.includes('rkEar'));
    const depth = Math.min(p.h - lip - 4, 22);
    const [l, r, fy] = [p.x, p.x + p.w, face.y];
    const run = Math.min(34, p.w * 0.06);
    const slots = isThumb(p) ? 7 : 17;
    let holes = '';
    const at = (t: number, k: number) => `${n(l + run * k + t * (p.w - run * 2 * k))} ${n(fy - depth * k)}`;
    for (let i = 0; i < slots; i++) {
      const [a, b] = [(i + 0.75) / (slots + 0.5), (i + 1.05) / (slots + 0.5)];
      holes += `M${at(a, 0.2)}L${at(b, 0.2)}L${at(b, 0.8)}L${at(a, 0.8)}Z`;
    }
    const out = [
      ...top,
      `<rect data-fx="open" x="${n(l)}" y="${n(p.y)}" width="${n(p.w)}" height="${n(p.h - lip)}" fill="#05080c" fill-opacity="0.5"/>`,
      // Floor seen from just above, its vents, and the raised sides.
      `<path d="M${n(l)} ${n(fy)}L${n(l + run)} ${n(fy - depth)}H${n(r - run)}L${n(r)} ${n(fy)}Z" fill="#3c4753"/>`,
      `<path d="${holes}" fill="#0b0f14"/>`,
      `<path d="M${n(l + run)} ${n(fy - depth)}H${n(r - run)}" stroke="#6b7785" stroke-width="0.9"/>`,
      `<path d="M${n(l)} ${n(p.y + 4)}L${n(l + run)} ${n(fy - depth - Math.min(8, depth * 0.4))}V${n(fy - depth)}L${n(l)} ${n(fy)}ZM${n(r)} ${n(p.y + 4)}L${n(r - run)} ${n(fy - depth - Math.min(8, depth * 0.4))}V${n(fy - depth)}L${n(r)} ${n(fy)}Z" fill="#1c232b" stroke="#55616f" stroke-width="0.7"/>`,
      ...platePart(face, '#2d3641', EDGE).filter((s) => !s.includes('rkEar')),
    ];
    if (lip >= 10) out.push(ventPart(p.x + p.w * 0.3, face.y + 3.4, p.w * 0.4, lip - 6.8));
    if (!STOCK_NAME.test(device.name.trim()) || device.model) out.push(...labelPart(device, { ...p, h: Math.min(p.h - lip, 30) }, Math.min(170, p.w * 0.36), INK, 26));
    return out;
  },
};

export const shelfLip = (p: Rect) => Math.min(15, p.h * 0.34);

// ── Rears of the full-depth units ────────────────────────────────────────────

/** Bare back with its marking; `x0` is where hardware may begin. */
function back(device: Device, p: Rect, kind: string): { out: string[]; x0: number; right: number } {
  const room = labelRoom(kind, p);
  return {
    out: [...platePart(p, '#262e38', EDGE), ...labelPart(device, p, room, INK, REAR_LABEL_INSET), ledPart(p.x + p.w - 4, p.y + 5)],
    x0: p.x + room + 14,
    right: p.x + p.w - 9,
  };
}

/** Supplies side by side, ending at `right`. Returns where they start. */
function supplies(out: string[], right: number, y: number, h: number, count: number, w: number): number {
  for (let i = 0; i < count; i++) out.push(supplyPart({ x: right - (i + 1) * w - i * 5, y, w, h }));
  return right - count * w - (count - 1) * 5;
}

/** Management corner: network, console, USB pair, video. */
function ioBlock(x: number, y: number): string {
  return (
    jackPart(x, y, 12, 11) + jackPart(x + 14, y, 12, 11) + usbPart(x + 29, y + 0.2, 9, 4.6) + usbPart(x + 29, y + 6.2, 9, 4.6) +
    `<path d="M${n(x + 42)} ${n(y + 1)}h18l-1.6 9h-14.8Z" fill="#1f5fae" stroke="#c9d1da" stroke-width="0.8"/><path d="M${n(x + 45.5)} ${n(y + 4)}h11M${n(x + 46.2)} ${n(y + 6)}h9.6" stroke="#071525" stroke-width="1" stroke-dasharray="1 1.2"/>`
  );
}
const IO_W = 62;

const REARS: Partial<Record<FaceStyle, Draw>> = {
  console(device, p) {
    const { out, x0, right } = back(device, p, 'switch');
    const cy = p.y + p.h / 2;
    out.push(ventPart(x0, p.y + 6, Math.max(8, (right - x0) * 0.42), p.h - 12));
    if (right - x0 > 200) {
      out.push(`<rect x="${n(right - 60)}" y="${n(cy - 5)}" width="12" height="10" rx="1.2" fill="#0a0e13"/><path d="M${n(right - 57)} ${n(cy - 3)}h6v6h-6Z" fill="#39434f"/><path d="M${n(right - 56.5)} ${n(cy + 0.6)}h5" stroke="#dfe6ee" stroke-width="1"/>`);
      out.push(inletPart(right - 38, cy - 5), inletPart(right - 18, cy - 5));
      out.push(fanPart(right - 92, cy, 10), fanPart(right - 118, cy, 10));
    } else out.push(inletPart(right - 16, cy - 5));
    return out;
  },

  // Double-width accelerators exhaust straight out of the back, over a row of supplies.
  gpu(device, p) {
    const { out, x0, right } = back(device, p, 'server');
    const deck = Math.min(36, p.h * 0.34);
    const deckY = p.y + p.h - deck - 4;
    const cards = columns({ x: x0, y: p.y + 6, w: right - x0, h: deckY - p.y - 11 }, right - x0 > 300 ? 10 : 5, 3);
    if (p.h > 50) out.push(...cards.map(bracketPart));
    const wide = right - x0 > 300;
    supplies(out, right, deckY, deck, wide ? 4 : 2, wide ? 58 : 44);
    if (wide) out.push(ioBlock(x0 + 6, deckY + deck / 2 - 5.5));
    return out;
  },

  blade(device, p) {
    if (p.w < 300 || p.h < 110) return FRONTS.blade(device, p);
    const out = [...platePart(p, '#262e38', EDGE), ...labelPart(device, { ...p, h: 24 }, p.w * 0.4, INK, REAR_LABEL_INSET), ledPart(p.x + p.w - 4, p.y + 5)];
    const [x, right] = [p.x + 10, p.x + p.w - 10];
    const psuH = 34;
    const top = p.y + 20;
    const bottom = p.y + p.h - psuH - 9;
    // Hot-swap fan modules either side, interconnect switches up the middle.
    const rows = Math.max(1, Math.floor((bottom - top) / 52));
    const fh = (bottom - top - (rows - 1) * 4) / rows;
    const fw = Math.min(fh * 1.05, (right - x) * 0.14);
    const bays = [x, x + fw + 4, right - fw * 2 - 4, right - fw];
    for (let r = 0; r < rows; r++)
      for (const bx of bays) {
        const y = top + r * (fh + 4);
        out.push(modulePart({ x: bx, y, w: fw, h: fh }), fanPart(bx + fw / 2, y + fh / 2 - 3, Math.min(fw, fh - 8) / 2 - 4));
        out.push(barPart(bx + fw / 2 - 9, y + fh - 7, 18, 3.4), ledPart(bx + fw - 5, y + fh - 5, undefined, 1.2));
      }
    const mx = x + fw * 2 + 12;
    const mw = right - fw * 2 - 12 - mx;
    const mods = Math.max(2, Math.min(6, Math.floor((bottom - top) / 22)));
    const mh = (bottom - top - (mods - 1) * 3) / mods;
    for (let i = 0; i < mods; i++) {
      const y = top + i * (mh + 3);
      const cy = y + mh / 2;
      out.push(modulePart({ x: mx, y, w: mw, h: mh }, '#161c24'));
      if (i === mods - 1) {
        // The last bay holds the pair of chassis management modules.
        for (const ox of [mx + 8, mx + mw / 2 + 4]) out.push(ioBlock(ox, cy - 5.5), buttonPart(ox + IO_W + 8, cy, 2.2, '#38bdf8'));
        out.push(`<path d="M${n(mx + mw / 2)} ${n(y + 1)}v${n(mh - 2)}" stroke="#05070a" stroke-width="1.2"/>`);
      } else {
        for (let c = 0; c < Math.floor((mw - 34) / 48); c++) out.push(sfpPart(mx + 8 + c * 48, cy - 5, 44, 10));
        out.push(ledPart(mx + mw - 20, cy, undefined, 1.3), barPart(mx + mw - 11, y + 4, 3, mh - 8));
      }
    }
    const count = 6;
    const gap = 5;
    const pw = (right - x - (count - 1) * gap) / count;
    for (let i = 0; i < count; i++) out.push(supplyPart({ x: x + i * (pw + gap), y: p.y + p.h - psuH - 5, w: pw, h: psuH }));
    return out;
  },

  nas(device, p) {
    const { out, x0, right } = back(device, p, 'server');
    const cy = p.y + p.h / 2;
    const start = supplies(out, right, p.y + 4, p.h - 8, 1, Math.min(56, p.w * 0.2));
    const wide = start - x0 > 200;
    out.push(ioBlock(x0, cy - 5.5));
    if (wide) {
      for (let i = 0; i < 3; i++) out.push(fanPart(start - 20 - i * 27, cy, 11));
      out.push(ventPart(x0 + IO_W + 12, p.y + 6, start - 84 - (x0 + IO_W + 12) - 8, p.h - 12));
    }
    return out;
  },

  tape(device, p) {
    const { out, x0, right } = back(device, p, 'server');
    const cy = p.y + p.h / 2;
    const h = Math.min(p.h - 10, 36);
    const start = supplies(out, right, cy - h / 2, h, 1, Math.min(58, p.w * 0.2));
    // Two drive sleds: SAS or fibre host ports, a fan, a handle.
    const bays = start - x0 > 200 ? 2 : 1;
    const sleds = columns({ x: x0 + 2, y: p.y + 5, w: start - x0 - 10, h: p.h - 10 }, bays, 5);
    for (const s of sleds) {
      out.push(modulePart(s));
      if (s.w < 90) continue;
      const r = Math.min(s.h / 2 - 5, 17);
      out.push(fanPart(s.x + r + 6, cy, r), ventPart(s.x + r * 2 + 13, s.y + 6, s.w - r * 2 - 32, s.h * 0.36));
      out.push(sfpPart(s.x + r * 2 + 13, s.y + s.h - 17, 40, 11), jackPart(s.x + r * 2 + 58, s.y + s.h - 17, 12, 11));
      out.push(barPart(s.x + s.w - 10, s.y + s.h * 0.18, 4, s.h * 0.64));
    }
    return out;
  },

  // AC in on the left, the DC bus on the right.
  psu(device, p) {
    const { out, x0, right } = back(device, p, 'ups');
    const cy = p.y + p.h / 2;
    const bus = Math.min(120, (right - x0) * 0.34);
    const lugW = (bus - 6) / 2;
    ['#a72a2a', '#15191e'].forEach((color, i) => {
      const x = right - bus + i * (lugW + 6);
      const h = Math.min(38, p.h - 12);
      out.push(modulePart({ x, y: cy - h / 2, w: lugW, h }, color));
      if (lugW > 30)
        for (const k of [0.27, 0.73]) {
          const bx = x + lugW * k;
          out.push(`<rect x="${n(bx - 8)}" y="${n(cy - 8)}" width="16" height="16" rx="1.4" fill="#c58a45"/><path d="M${n(bx - 7)} ${n(cy - 7.4)}h14" stroke="#f3cf9b" stroke-width="0.9"/><circle cx="${n(bx)}" cy="${n(cy)}" r="4.6" fill="#5d6672"/><circle cx="${n(bx)}" cy="${n(cy - 0.4)}" r="3.8" fill="#cfd6de"/><path d="M${n(bx - 2)} ${n(cy - 2.4)}h4l2 2l-2 2h-4l-2-2Z" fill="#8a95a2"/>`);
        }
      if (lugW > 30) out.push(small(i ? '−' : '+', x + lugW / 2, cy + 3, 9, '#ffffff'));
    });
    const inlets = Math.max(1, Math.min(4, Math.floor((right - bus - x0 - 60) / 30)));
    for (let i = 0; i < inlets; i++) {
      const x = x0 + 6 + i * 32;
      out.push(inletPart(x, cy - 5));
      if (p.h > 44) out.push(small(`AC ${i + 1}`, x + 7, cy - 9, 4.6, INK.maker));
    }
    const vx = x0 + 6 + inlets * 32;
    const vw = right - bus - 10 - vx;
    if (vw > 40) out.push(jackPart(vx, cy - 6, 12, 11), jackPart(vx + 15, cy - 6, 12, 11), ventPart(vx + 34, p.y + 8, vw - 34, p.h - 16));
    return out;
  },
};

// ── 0U gear in the side channel ──────────────────────────────────────────────

/** A vertical PDU: breaker, meter and feed letter over a column of numbered outlets. */
export function pduStripParts(device: Device, p: Rect): string[] {
  const cx = p.x + p.w / 2;
  const head = pduHeadHeight(p);
  const rects: PortRect[] = devicePortLayout(device, p);
  const out = [
    `<rect x="${n(p.x)}" y="${n(p.y)}" width="${n(p.w)}" height="${n(p.h)}" rx="2" fill="#20272f" stroke="${EDGE}" stroke-width="0.9"/>`,
    // Extruded aluminium: one lit edge, one shaded.
    `<path d="M${n(p.x + 1.1)} ${n(p.y + 2)}V${n(p.y + p.h - 2)}" stroke="#8b97a5" stroke-width="0.9"/><path d="M${n(p.x + p.w - 1)} ${n(p.y + 2)}V${n(p.y + p.h - 2)}" stroke="#06080b" stroke-width="1"/>`,
    // Two-pole breaker, toggles up.
    `<rect x="${n(cx - 5)}" y="${n(p.y + 3.4)}" width="10" height="9.6" rx="1" fill="#0b0f14" stroke="#5f6b79" stroke-width="0.6"/><path d="M${n(cx - 2.2)} ${n(p.y + 5)}v4M${n(cx + 2.2)} ${n(p.y + 5)}v4" stroke="#e8edf2" stroke-width="2"/>`,
    ledPart(cx, p.y + 16, undefined, 1.3),
  ];
  const feed = device.powerFeed === 'A' || device.powerFeed === 'B' ? device.powerFeed : null;
  if (head > 40) out.push(lcdPart(p.x + 2.4, p.y + 20.5, p.w - 4.8, 20));
  if (feed && p.h >= 60) {
    const y = head > 40 ? p.y + 52 : p.y + 26;
    out.push(`<rect x="${n(cx - 5)}" y="${n(y - 5)}" width="10" height="10" rx="1.6" fill="${feed === 'A' ? '#1d5fbf' : '#b3261e'}"/>`);
    out.push(`<text data-feed="${feed}" x="${n(cx)}" y="${n(y + 2.9)}" text-anchor="middle" ${FONT} font-size="8" font-weight="800" fill="#ffffff">${feed}</text>`);
  }
  const pitch = rects.length > 1 ? rects[1]!.y - rects[0]!.y : 0;
  rects.forEach((r, i) => {
    if (pitch >= 19) out.push(small(`${i + 1}`, cx, r.y - 1.6, 4.6, '#a9b7c6'));
    // A coloured rule between banks of eight, as metered strips mark their breakers.
    if (i > 0 && i % 8 === 0 && pitch >= 16) out.push(`<path d="M${n(p.x + 2)} ${n(r.y - pitch / 2 + r.h / 2 - 1)}h${n(p.w - 4)}" stroke="#e0a526" stroke-width="1.2"/>`);
  });
  out.push(...portParts(device, p, rects));
  return out;
}

/** A vertical cable manager: fingers reaching in from both edges at every U, over a dark channel. */
export function verticalManagerParts(device: Device, p: Rect): string[] {
  const fingers = Math.max(1, device.ruSpan ?? 1);
  const pitch = p.h / fingers;
  const out = [
    `<rect x="${n(p.x)}" y="${n(p.y)}" width="${n(p.w)}" height="${n(p.h)}" rx="2" fill="#1f262e" stroke="${EDGE}" stroke-width="0.9"/>`,
    `<rect x="${n(p.x + 3)}" y="${n(p.y + 2)}" width="${n(p.w - 6)}" height="${n(p.h - 4)}" rx="1.4" fill="#07090c"/>`,
  ];
  let lit = '';
  let gaps = '';
  const cx = p.x + p.w / 2;
  for (let i = 0; i < fingers; i++) {
    const y = p.y + i * pitch + pitch / 2 - 2;
    out.push(`<rect data-fx="finger" x="${n(p.x + 1)}" y="${n(y)}" width="${n(p.w - 2)}" height="4" rx="1.6" fill="#46515e"/>`);
    lit += `M${n(p.x + 2.4)} ${n(y + 0.8)}h${n(p.w - 4.8)}`;
    // The slot a cable is slipped in through, between the two finger tips.
    gaps += `M${n(cx)} ${n(y - 0.4)}v4.8`;
  }
  out.push(`<path d="${lit}" stroke="#9aa6b4" stroke-width="0.7"/><path d="${gaps}" stroke="#07090c" stroke-width="1.8"/>`);
  return out;
}
