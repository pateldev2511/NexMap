/** The dedicated faceplates: every unit, every size it is drawn at, both sides. */
import { describe, expect, it } from 'vitest';
import { RACK_DEVICE_PRESETS } from './rackDevicePresets';
import { deviceFaceParts, devicePortLayout, RACK_ART_DEFS } from './rackDeviceArt';
import { FACE_DEFS, holesFor, readFace } from './rack3dGear';
import { faceStyleFor } from './faceStyle';
import type { Device } from '@/model/types';
import type { Rect } from './rackLayout';

const mk = (p: (typeof RACK_DEVICE_PRESETS)[number], count = p.ports, over: Partial<Device> = {}): Device => ({
  id: p.key, kind: 'device', type: p.type, name: `${p.name ?? p.label.replace(/ \(.*/, '')} 1`, x: 0, y: 0, width: 56, height: 40, layerId: 'L',
  ruSpan: p.span, mount: p.mount, rackAccessory: p.accessory,
  interfaces: Array.from({ length: count }, (_, i) => ({ id: `p${i}`, name: p.portName(i) })), ...over,
});
const attr = (tag: string, k: string) => Number(new RegExp(`\\b${k}="(-?[\\d.]+)"`).exec(tag)?.[1] ?? NaN);
const tagged = (svg: string, fx: string) => [...svg.matchAll(/<rect\b[^>]*>/g)].map((m) => m[0]).filter((t) => t.includes(`data-fx="${fx}"`))
  .map((t) => ({ x: attr(t, 'x'), y: attr(t, 'y'), w: attr(t, 'width'), h: attr(t, 'height') }));
const overlap = (a: Rect, b: Rect) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.06 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.06;
const SOCKETS = ['jack', 'optic', 'coupler', 'outlet'];

const RACK_PRESETS = RACK_DEVICE_PRESETS.filter((p) => p.mount !== 'rail');
const sizes = (span: number): Rect[] => [{ x: 10, y: 0, w: 580, h: span * 30 }, { x: 10, y: 30, w: 288, h: span * 30 }, { x: 12, y: 5, w: 300, h: 42 }];

describe('dedicated faces', () => {
  it('draw every port on its cable hit rect, inside the plate, clear of each other and of the hardware', () => {
    for (const p of RACK_PRESETS)
      for (const count of new Set([p.ports, 1, 4, 12]))
        for (const [k, box] of sizes(p.span).entries()) {
          // 48 ports in a half-width bay do not exist; the layout clamps and may crowd.
          if (k > 0 && count > 24) continue;
          const d = mk(p, count);
          const style = faceStyleFor(d);
          const svg = deviceFaceParts(d, box).join('');
          const rects = devicePortLayout(d, box);
          const drawn = SOCKETS.flatMap((s) => tagged(svg, s));
          const tag = `${p.key} ${count}p ${box.w}`;
          for (const r of rects) {
            expect(drawn.some((q) => Math.abs(q.x - r.x) < 0.06 && Math.abs(q.y - r.y) < 0.06 && Math.abs(q.w - r.w) < 0.06), tag).toBe(true);
            if (k > 0) continue;
            expect(r.x >= box.x && r.x + r.w <= box.x + box.w && r.y >= box.y && r.y + r.h <= box.y + box.h, `${tag} in plate`).toBe(true);
            if (style) for (const fx of ['drive', 'blade', 'intake', 'bar', 'vent', 'cage'])
              for (const q of tagged(svg, fx)) expect(overlap(q, r), `${tag} ${fx}`).toBe(false);
          }
          if (k === 0) rects.forEach((a, i) => rects.slice(i + 1).forEach((b) => expect(overlap(a, b), `${tag} ports`).toBe(false)));
        }
  });

  it('the printed name stops before the first port', () => {
    for (const p of RACK_PRESETS) {
      const d = mk(p, p.ports || 2, { name: `${p.name ?? p.label} with a very long hostname-for-row-7`, model: undefined });
      const box = sizes(p.span)[0]!;
      const rects = devicePortLayout(d, box);
      const label = /<text data-facelabel="1" x="([\d.]+)" y="([\d.]+)"[^>]*font-size="([\d.]+)"[^>]*>([^<]*)</.exec(deviceFaceParts(d, box).join(''));
      if (!rects.length || !label) continue;
      const end = Number(label[1]) + label[4]!.length * Number(label[3]) * 0.58;
      expect(end, p.key).toBeLessThanOrEqual(Math.min(...rects.map((r) => r.x)) + 0.5);
    }
  });

  it('stay literal, filter-free and complete, both sides, with the name hideable', () => {
    for (const p of RACK_DEVICE_PRESETS)
      for (const face of ['front', 'rear'] as const) {
        const box = p.mount === 'rail' ? { x: 0, y: 0, w: 16, h: 400 } : sizes(p.span)[0]!;
        const svg = deviceFaceParts(mk(p, p.ports, { name: `${p.name ?? p.label} "<b>` }), box, face).join('');
        expect(svg).not.toMatch(/var\(|filter=|NaN|<b>|(width|height|rx|r)="-/);
        for (const [, id] of svg.matchAll(/(?:href="#|url\(#)(\w+)/g)) expect(RACK_ART_DEFS, `${p.key} ${id}`).toContain(`id="${id}"`);
        expect(deviceFaceParts(mk(p), box, face, true).join('')).not.toContain('data-facelabel');
      }
  });

  it('stay cheap: a 4U or 6U chassis is no heavier than a 48-port switch', () => {
    const nodes = (key: string, face: 'front' | 'rear') => {
      const p = RACK_DEVICE_PRESETS.find((q) => q.key === key)!;
      return (deviceFaceParts(mk(p), sizes(p.span)[0]!, face).join('').match(/<\w/g) ?? []).length;
    };
    for (const key of ['blade', 'gpu-4u', 'tape', 'psu', 'nas-1u', 'kvm', 'brush', 'shelf'])
      for (const face of ['front', 'rear'] as const) expect(nodes(key, face), `${key} ${face}`).toBeLessThan(260);
  });

  it('a spine is all cages; copper keeps jacks and gains real uplinks', () => {
    const box = sizes(1)[0]!;
    const spine = deviceFaceParts(mk(RACK_DEVICE_PRESETS.find((p) => p.key === 'sw-spine')!), box).join('');
    expect(tagged(spine, 'optic')).toHaveLength(32);
    expect(tagged(spine, 'cage')).toHaveLength(0);
    const sw = mk(RACK_DEVICE_PRESETS.find((p) => p.key === 'sw-24')!);
    sw.interfaces!.push(...[1, 2, 3, 4].map((i) => ({ id: `u${i}`, name: `Te1/1/${i}` })));
    const svg = deviceFaceParts(sw, box).join('');
    expect([tagged(svg, 'jack').length, tagged(svg, 'optic').length, tagged(svg, 'cage').length]).toEqual([24, 4, 0]);
    expect(devicePortLayout(sw, box).map((r) => r.ifaceId)).toEqual(sw.interfaces!.map((i) => i.id));
  });

  it('a fibre patch is couplers, never RJ45 keystones', () => {
    const svg = deviceFaceParts(mk(RACK_DEVICE_PRESETS.find((p) => p.key === 'fiber-48')!), sizes(1)[0]!).join('');
    expect(tagged(svg, 'coupler')).toHaveLength(48);
    expect(svg).not.toContain('rkKeystone');
  });

  it('a PDU draws C13 and C19 from its ports', () => {
    const pdu = mk(RACK_DEVICE_PRESETS.find((p) => p.key === 'pdu')!, 0, { powerFeed: 'A', interfaces: ['C13-1', 'C13-2', 'C19-1'].map((name, i) => ({ id: `${i}`, name, kind: 'C13' })) });
    const svg = deviceFaceParts(pdu, { x: 0, y: 0, w: 16, h: 400 }).join('');
    expect(svg.match(/#rkC13"/g)).toHaveLength(2);
    expect(svg.match(/#rkC19"/g)).toHaveLength(1);
    expect(svg).toContain('data-feed="A"');
  });
});

describe('the 3D room reads the same faces', () => {
  const read = (key: string, face: 'front' | 'rear' = 'front') => {
    const p = RACK_DEVICE_PRESETS.find((q) => q.key === key)!;
    return readFace(deviceFaceParts(mk(p), { x: 0, y: 0, w: 580, h: p.span * 30 }, face).join(''));
  };
  it('finds every socket and cuts a hole for it', () => {
    const f = read('sw-spine');
    expect(f.sockets.filter((s) => s.kind === 'slot')).toHaveLength(32);
    expect(holesFor(f).length).toBeGreaterThanOrEqual(32);
    expect(read('fiber').sockets.every((s) => s.kind === 'coupler' && s.color.startsWith('#'))).toBe(true);
  });
  it('finds blades, supplies and the open half of a shelf', () => {
    expect(read('blade').reliefs.filter((r) => r.fx === 'blade')).toHaveLength(10);
    expect(read('blade', 'rear').psus).toHaveLength(6);
    expect(read('gpu-4u', 'rear').inlets).toHaveLength(4);
    expect(read('shelf').open[0]!.h).toBeGreaterThan(30);
  });
  it('has the surface shapes its textures stamp', () => {
    for (const id of ['rkBlade', 'rkMag', 'rkPcie', 'rkHoney', 'rkBristle', 'rkUsb', 'rkFanDim']) expect(FACE_DEFS).toContain(`id="${id}"`);
  });
});
