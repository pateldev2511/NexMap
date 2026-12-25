/**
 * The face of a device made of parts: its plate and name, then every part where it is, with its
 * ports as the sockets they are. The back of a server looks like the back of a server: supplies
 * with their inlets, cards in slots, the management port apart, and blanks over empty bays.
 */
import type { Device, Interface } from '@/model/types';
import { bareConnector } from '@/model/portFit';
import { isSupplyBay, supplyFeeds } from '@/model/parts';
import { escapeXml } from '@/io/export/buildSvg';
import { fanPart, jackPart, labelPart, ledPart, outletPart, platePart, ventPart, drivePart, REAR_LABEL_INSET } from './faceParts';
import { bladePart, c19Part, couplerPart, slotPart, usbPart } from './gearParts';
import { couplerColor, faceStyleFor } from './faceStyle';
import { faceArea, partRects, type PartRect } from './partLayout';
import type { PortRect, Rect } from './rackLayout';

const n = (v: number) => v.toFixed(1);
const INK = '#e7edf4';
const MUTED = '#9fb0c2';

const words = (x: number, y: number, size: number, text: string, room: number, fill = MUTED, anchor = 'start'): string => {
  const most = Math.max(1, Math.floor(room / (size * 0.56)));
  const shown = text.length <= most ? text : most < 3 ? '' : `${text.slice(0, most - 1)}…`;
  return shown ? `<text x="${n(x)}" y="${n(y)}"${anchor === 'start' ? '' : ` text-anchor="${anchor}"`} font-family="ui-sans-serif,system-ui,sans-serif" font-size="${n(size)}" font-weight="600" fill="${fill}">${escapeXml(shown)}</text>` : '';
};

/** One port as the socket it is, with the module that is in it. */
export function socketArt(d: Device, i: Interface, r: Rect): string {
  const c = bareConnector({ device: d, iface: i });
  const plugged = i.module?.trim()
    ? `<rect x="${n(r.x + r.w * 0.12)}" y="${n(r.y + r.h * 0.16)}" width="${n(r.w * 0.76)}" height="${n(r.h * 0.68)}" rx="0.8" fill="#aab4bf" stroke="#0a0e12" stroke-width="0.5" data-module="1"/><rect x="${n(r.x + r.w * 0.28)}" y="${n(r.y + r.h * 0.32)}" width="${n(r.w * 0.44)}" height="${n(r.h * 0.36)}" rx="0.5" fill="#05070a"/>`
    : '';
  switch (c.is) {
    case 'cage': return (c.fc ? tint(slotPart(r, false), r, '#c2632b') : slotPart(r, false)) + plugged;
    case 'wide-cage': return slotPart(r, true) + plugged;
    case 'fibre': return couplerPart(r, couplerColor(i, d));
    case 'power': return c.flow === 'out' ? (c.size === 'C19' ? c19Part(r) : outletPart(r.x, r.y, r.w, r.h)) : inlet(r, c.size === 'C19');
    case 'usb': return usbPart(r.x, r.y, r.w, r.h);
    case 'coax': {
      const [cx, cy, q] = [r.x + r.w / 2, r.y + r.h / 2, Math.min(r.w, r.h) / 2];
      return `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(q)}" fill="#c2a052" stroke="#0a0e12" stroke-width="0.6"/><circle cx="${n(cx)}" cy="${n(cy)}" r="${n(q * 0.62)}" fill="#e9edf1"/><circle cx="${n(cx)}" cy="${n(cy)}" r="${n(q * 0.2)}" fill="#0a0e12"/>`;
    }
    case 'console':
      if (c.shape === 'USB') return usbPart(r.x, r.y, r.w, r.h);
      if (c.shape === 'DB9') return `<path d="M${n(r.x)} ${n(r.y)}h${n(r.w)}l${n(-r.w * 0.1)} ${n(r.h)}h${n(-r.w * 0.8)}Z" fill="#aab4bf" stroke="#0a0e12" stroke-width="0.6"/><path d="M${n(r.x + r.w * 0.2)} ${n(r.y + r.h * 0.36)}h${n(r.w * 0.6)}M${n(r.x + r.w * 0.26)} ${n(r.y + r.h * 0.66)}h${n(r.w * 0.48)}" stroke="#0a0e12" stroke-width="1.4" stroke-dasharray="1.2 1.6"/>`;
      return tint(jackPart(r.x, r.y, r.w, r.h), r, '#38bdf8');
    case 'stack': return `<rect x="${n(r.x)}" y="${n(r.y)}" width="${n(r.w)}" height="${n(r.h)}" rx="1.4" fill="#aab4bf" stroke="#0a0e12" stroke-width="0.6"/><rect x="${n(r.x + 2)}" y="${n(r.y + r.h * 0.28)}" width="${n(Math.max(1, r.w - 4))}" height="${n(r.h * 0.44)}" rx="0.8" fill="#05070a"/>`;
    case 'phone': return tint(jackPart(r.x, r.y, r.w, r.h), r, '#d6d3d1');
    default: return jackPart(r.x, r.y, r.w, r.h, d.type === 'patch-panel');
  }
}
/** A ring round a socket that looks like another one but isn't. */
const tint = (art: string, r: Rect, color: string) => `${art}<rect x="${n(r.x - 0.7)}" y="${n(r.y - 0.7)}" width="${n(r.w + 1.4)}" height="${n(r.h + 1.4)}" rx="1.4" fill="none" stroke="${color}" stroke-width="0.9"/>`;

function inlet(r: Rect, large: boolean): string {
  const pin = (fx: number, fy: number) => (large ? `<rect x="${n(r.x + r.w * fx - r.w * 0.09)}" y="${n(r.y + r.h * fy - 0.6)}" width="${n(r.w * 0.18)}" height="1.3" fill="#c9d2dc"/>` : `<rect x="${n(r.x + r.w * fx - 0.6)}" y="${n(r.y + r.h * fy - r.h * 0.11)}" width="1.3" height="${n(r.h * 0.22)}" fill="#c9d2dc"/>`);
  return `<rect data-fx="inlet" x="${n(r.x)}" y="${n(r.y)}" width="${n(r.w)}" height="${n(r.h)}" rx="${large ? 1 : 2.2}" fill="#05070a" stroke="#6b7787" stroke-width="0.8"/>${pin(0.28, 0.62)}${pin(0.5, 0.36)}${pin(0.72, 0.62)}`;
}

function frame(r: Rect, fill = '#1c232c'): string {
  return `<rect x="${n(r.x)}" y="${n(r.y)}" width="${n(r.w)}" height="${n(r.h)}" rx="1.4" fill="${fill}" stroke="#05070a" stroke-width="0.8"/><path d="M${n(r.x + 1)} ${n(r.y + 0.9)}h${n(Math.max(0, r.w - 2))}" stroke="#ffffff" stroke-opacity="0.2" stroke-width="0.6"/>`;
}

function partBody({ part, rect: r, ports }: PartRect, feed: 'A' | 'B' | undefined): string {
  const k = Math.min(1, r.h / 20);
  const size = Math.max(2.6, 4.8 * Math.min(1, k + 0.1));
  const name = part.name?.trim() ?? '';
  switch (part.kind) {
    case 'supply': {
      const used = ports.reduce((x, q) => Math.max(x, q.x + q.w - r.x), 0);
      const free = { x: r.x + used + 3, y: r.y + r.h * 0.3, w: Math.max(4, r.w - used - 11), h: r.h * 0.6 };
      return (
        frame(r, '#262e38') +
        ventPart(free.x, free.y, free.w, free.h) +
        `<rect x="${n(r.x + r.w - 6)}" y="${n(r.y + r.h * 0.3)}" width="3.4" height="${n(r.h * 0.6)}" rx="1.2" fill="${part.hotSwap ? '#d9562b' : '#566372'}"/>` +
        ledPart(r.x + r.w - 4.4, r.y + r.h * 0.15, 'url(#rkLedG)', 1.1) +
        words(r.x + 3, r.y + size + 0.8, size, [`${name}${feed ? ` · ${feed}` : ''}${part.watts ? ` · ${part.watts} W` : ''}`, `${name}${feed ? ` · ${feed}` : ''}`].find((t) => t.length * size * 0.56 <= r.w - 10) ?? name, r.w - 10, INK)
      );
    }
    case 'fans': return frame(r) + fanPart(r.x + r.w / 2, r.y + r.h / 2, Math.min(r.w, r.h) / 2 - 1.6);
    case 'bay':
      return `<g data-bay="1">${frame(r, '#2b333d')}<path d="M${n(r.x + 6)} ${n(r.y + r.h / 2)}h${n(Math.max(0, r.w - 12))}" stroke="#46525f" stroke-width="${n(r.h * 0.34)}" stroke-dasharray="1.6 1.6"/>${isSupplyBay(part) || name ? words(r.x + 3, r.y + size + 0.6, size, `${name} · empty`, r.w - 5) : ''}</g>`;
    case 'ports': case 'management': case 'console': case 'usb': {
      const top = Math.min(...ports.map((q) => q.y), r.y + r.h);
      return name && top - r.y > 2.4 ? words(r.x, top - 1.4, size, name, Math.max(r.w, 16), part.kind === 'management' ? '#f5b94a' : MUTED) : '';
    }
    default: {
      // A card in its slot: the bracket, its screw and what it says.
      return frame(r, '#39434f') + `<circle cx="${n(r.x + r.w - 3)}" cy="${n(r.y + 3.4)}" r="1.2" fill="#c9d2dc" stroke="#05070a" stroke-width="0.4"/>` + words(r.x + 3, r.y + size + 0.6, size, name, r.w - 9, INK);
    }
  }
}

/** The number under or over a port that has room for one, as on the gear itself. */
function portNumber(q: PortRect, r: Rect): string {
  const number = /(\d+)(?!.*\d)/.exec(q.name)?.[1];
  if (!number || q.w < 9) return '';
  const over = q.y - r.y > 4;
  return over ? '' : words(q.x + q.w / 2, q.y + q.h + 3.6, 3.4, number, q.w + 2, MUTED, 'middle');
}

export function partFaceParts(d: Device, p: Rect, face: 'front' | 'rear', hideLabel = false): string[] {
  const rects = partRects(d, p, face);
  const area = faceArea(d, p, face);
  const ifaces = new Map((d.interfaces ?? []).map((i) => [i.id, i]));
  const feeds = new Map(supplyFeeds(d).map((f) => [f.part.id, f.feed]));
  const out = [
    ...platePart(p, d.type === 'patch-panel' && face === 'front' ? 'url(#rkPatch)' : face === 'rear' ? '#2b333d' : '#262e38', '#0a0e12'),
    ...(hideLabel ? [] : labelPart(d, p, area.left - 10, d.type === 'patch-panel' && face === 'front' ? { model: '#111a26', maker: '#4b5868' } : { model: INK, maker: MUTED }, face === 'rear' ? REAR_LABEL_INSET : undefined)),
  ];
  // Cooling holes where the face is empty, and the drives of a server in front.
  if (area.right > 40 && faceStyleFor(d) === 'blade') {
    const x = p.x + area.left * 0.9;
    const w = p.x + p.w - 8 - x;
    const count = Math.max(4, Math.floor(w / 46));
    if (rects.length === 0) for (let i = 0; i < count; i++) out.push(bladePart({ x: x + (i * w) / count, y: p.y + 6, w: w / count - 2.5, h: p.h - 12 }));
  } else if (area.right > 40) {
    const [x, w] = [p.x + p.w - area.right + 8, area.right - 16];
    const rows = p.h >= 52 ? 2 : 1;
    const cols = rows === 2 ? 8 : 6;
    const [bw, bh] = [(w - (cols - 1) * 3) / cols, (p.h - 10 - (rows - 1) * 3) / rows];
    for (let i = 0; i < rows * cols; i++) out.push(drivePart(x + (i % cols) * (bw + 3), p.y + 5 + Math.floor(i / cols) * (bh + 3), bw, bh));
  } else {
    const spans = rects.map(({ rect: r }) => [r.x - 5, r.x + r.w + 5] as const).sort((a, b) => a[0] - b[0]);
    let x = p.x + area.left;
    for (const [from, to] of [...spans, [p.x + p.w - 8, 0] as const]) {
      if (from - x > 34) out.push(ventPart(x + 3, p.y + p.h * 0.24, from - x - 6, p.h * 0.52));
      x = Math.max(x, to);
    }
  }
  for (const r of rects) {
    out.push(partBody(r, feeds.get(r.part.id)));
    for (const q of r.ports) {
      const i = ifaces.get(q.ifaceId);
      if (i) out.push(socketArt(d, i, q), portNumber(q, r.rect));
    }
  }
  out.push(ledPart(p.x + p.w - 4, p.y + 5));
  return out;
}
