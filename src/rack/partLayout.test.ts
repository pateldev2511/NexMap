import { applyLayout } from '@/model/parts';
import { connector } from '@/model/portFit';
import { createDevice } from '@/model/schema';
import type { Device } from '@/model/types';
import { DEVICE_LAYOUTS, freshLayout, layoutForCatalog, layoutsFor } from './deviceLayouts';
import { partRects, toMm } from './partLayout';
import { devicePortLayout, hasRearPorts } from './portLayouts';
import { deviceFaceParts, deviceOppositeFaceParts } from './rackDeviceArt';
import { RACK_CATALOG } from './rackCatalog';
import type { Rect } from './rackLayout';

const built = (key: string, more: Partial<Device> = {}): Device => {
  const l = DEVICE_LAYOUTS.find((x) => x.key === key)!;
  const d = createDevice(l.type, 0, 0, 'l', { name: l.name, ruSpan: l.span, interfaces: [], ...more });
  return { ...d, ...applyLayout(d, freshLayout(l), new Set()) };
};
const face = (d: Device, w = 580): Rect => ({ x: 10, y: 20, w, h: (d.ruSpan ?? 1) * 30 });
const apart = (a: Rect, b: Rect) => a.x + a.w <= b.x + 0.6 || b.x + b.w <= a.x + 0.6 || a.y + a.h <= b.y + 0.6 || b.y + b.h <= a.y + 0.6;

describe.each(DEVICE_LAYOUTS.map((l) => [l.key]))('%s', (key) => {
  const d = built(key);
  it.each([[580], [290]])('keeps its parts apart and on the face, at %i px', (w) => {
    for (const side of ['front', 'rear'] as const) {
      const p = face(d, w);
      const rects = partRects(d, p, side);
      for (const [i, a] of rects.entries()) {
        expect(a.rect.x).toBeGreaterThanOrEqual(p.x - 0.01);
        expect(a.rect.x + a.rect.w).toBeLessThanOrEqual(p.x + p.w + 0.01);
        expect(a.rect.y).toBeGreaterThanOrEqual(p.y - 0.01);
        expect(a.rect.y + a.rect.h).toBeLessThanOrEqual(p.y + p.h + 0.01);
        if (w === 580) for (const b of rects.slice(i + 1)) expect(apart(a.rect, b.rect), `${a.part.name || a.part.kind} on ${b.part.name || b.part.kind}`).toBe(true);
        for (const [n, q] of a.ports.entries()) for (const r of a.ports.slice(n + 1)) expect(apart(q, r), `${q.name} on ${r.name}`).toBe(true);
      }
    }
  });
  it('shows every port once, with a connector NexMap knows and a name of its own', () => {
    const all = [...devicePortLayout(d, face(d), 'front'), ...devicePortLayout(d, face(d), 'rear')].map((r) => r.ifaceId);
    expect([...all].sort()).toEqual(d.interfaces!.map((i) => i.id).sort());
    expect(new Set(d.interfaces!.map((i) => i.name.toLowerCase())).size).toBe(d.interfaces!.length);
    for (const i of d.interfaces!) expect(connector({ device: d, iface: i }).is, i.name).not.toBe('unknown');
  });
});

describe('the faces', () => {
  const srv = built('server-2u-2');
  it('draws the back with its supplies, bays and names', () => {
    const art = deviceFaceParts(srv, face(srv), 'rear').join('');
    expect(art.match(/data-fx="inlet"/g)).toHaveLength(2);
    expect(art).toContain('data-bay="1"');
    expect(art).toContain('PSU 1 · A');
    expect(hasRearPorts(srv)).toBe(true);
    expect(deviceOppositeFaceParts(srv, face(srv), 'front').join('')).toContain('PSU 2 · B');
  });
  it('escapes what somebody wrote beside a part', () => {
    const d = { ...srv, parts: srv.parts!.map((p) => ({ ...p, name: '<img src=x>' })) };
    expect(deviceFaceParts(d, face(d), 'rear').join('')).not.toContain('<img');
  });
  it('puts a moved part where it was put, and keeps a far one on the face', () => {
    const p = face(srv);
    const id = srv.parts!.find((x) => x.kind === 'supply')!.id;
    const at = toMm(srv, p, { x: p.x + 200, y: p.y + 10 });
    const rectOf = (x: number, y: number) => partRects({ ...srv, parts: srv.parts!.map((q) => (q.id === id ? { ...q, x, y } : q)) }, p, 'rear').find((r) => r.part.id === id)!.rect;
    expect(rectOf(at.x, at.y).x).toBeCloseTo(p.x + 200, 0);
    expect(rectOf(at.x, at.y).y).toBeCloseTo(p.y + 10, 0);
    const far = rectOf(9999, 9999);
    expect(far.x + far.w).toBeCloseTo(p.x + p.w, 5);
  });
  it('shows ports that belong to no part', () => {
    const d = { ...srv, interfaces: [...srv.interfaces!, { id: 'x', name: 'loose', partId: 'gone' }] };
    expect(devicePortLayout(d, face(d)).map((r) => r.ifaceId)).toContain('x');
  });
  it('leaves a device without parts exactly as it was', () => {
    const d = createDevice('server', 0, 0, 'l', { interfaces: [{ id: 'a', name: 'nic0' }] });
    expect(devicePortLayout(d, face(d), 'rear')).toEqual([]);
    expect(hasRearPorts(d)).toBe(false);
  });
});

it('offers the layout of the model first, and only models the catalogue has', () => {
  expect(layoutsFor('server', 1, 'dell-r650')[0]!.key).toBe('dell-r650');
  expect(layoutsFor('server', 1)[0]).toMatchObject({ span: 1 });
  expect(layoutForCatalog('cisco-n9336c')!.key).toBe('cisco-n9336c');
  for (const l of DEVICE_LAYOUTS) if (l.catalog) expect(RACK_CATALOG.find((m) => m.id === l.catalog), l.key).toMatchObject({ type: l.type, span: l.span });
});
