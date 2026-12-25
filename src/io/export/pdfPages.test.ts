import { describe, expect, it } from 'vitest';
import { createDevice, createEmptyDocument, createLink, createShapeObject } from '@/model/schema';
import type { Device } from '@/model/types';
import { cropSvg, drawingArea, viewBoxOf } from './pdf';
import { drawnAt, planAreas, planSheets, suggestPages } from './pdfPages';

const A4 = drawingArea({ pageSize: 'a4', orientation: 'landscape' });
const L = 'layer';
const doc = createEmptyDocument('2026-01-01T00:00:00.000Z');
const dev = (id: string, x: number, y: number): Device => ({ ...createDevice('switch', x, y, L, { name: id }), id });

describe('planSheets', () => {
  const grid = Array.from({ length: 300 }, (_, i) => dev(`d${i}`, (i % 25) * 170, Math.floor(i / 25) * 180));
  const points = grid.map((d) => drawnAt(d, false));
  const scene = { x: -40, y: -40, w: 25 * 170 + 40, h: 12 * 180 + 40 };

  it('prints names at a size people can read, with every device whole on some sheet', () => {
    const { sheets, ratio } = planSheets(scene, A4, points);
    expect(ratio * 11).toBeGreaterThanOrEqual(8);
    expect(sheets.length).toBeGreaterThan(3);
    for (const p of points)
      expect(sheets.some((s) => p.x - 45 >= s.x && p.x + 45 <= s.x + s.w && p.y - 45 >= s.y && p.y + 45 <= s.y + s.h)).toBe(true);
    expect(new Set(sheets.map((s) => s.name)).size).toBe(sheets.length);
    for (const s of sheets) expect(s.w * ratio).toBeCloseTo(A4.w, 3);
  });

  it('is a single sheet when it all fits, and skips empty ones', () => {
    expect(planSheets({ x: 0, y: 0, w: 500, h: 300 }, A4, [{ x: 50, y: 50 }]).sheets).toHaveLength(1);
    const far = planSheets({ x: 0, y: 0, w: 9000, h: 6000 }, A4, [{ x: 10, y: 10 }, { x: 8990, y: 5990 }]);
    expect(far.sheets).toHaveLength(2);
  });

  it('never plans hundreds of pages, whatever the coordinates', () => {
    const wide = Array.from({ length: 3000 }, (_, i) => ({ x: (i % 60) * 900, y: Math.floor(i / 60) * 900 }));
    expect(planSheets({ x: 0, y: 0, w: 54_000, h: 45_000 }, A4, wide).sheets.length).toBeLessThanOrEqual(80);
    expect(planSheets({ x: 0, y: 0, w: 1e7, h: 1e7 }, A4, [{ x: 1, y: 1 }]).sheets.length).toBeLessThanOrEqual(80);
  });
});

describe('planAreas', () => {
  const [a, b, c, loose] = [dev('fw', 20, 20), dev('sw', 120, 20), dev('srv', 620, 20), dev('isp', 300, 900)];
  const zone = (label: string, x: number, width = 300) => createShapeObject(x, 0, width, 200, L, { label });
  const link = createLink(b.id, c.id, L, { name: 'Trunk', bandwidth: '10G', vlan: '10,20', sourceInterface: 'Gi1' });
  const scene = { devices: [a, b, c, loose], links: [createLink(a.id, b.id, L), link], objects: [zone('Office', 0), zone('Data center', 600)] };

  it('a page for each zone, in name order, and what is in none last', () => {
    const areas = planAreas(scene, doc)!;
    expect(areas.map((x) => [x.name, x.devices.map((d) => d.name)])).toEqual([
      ['Data center', ['srv']],
      ['Office', ['fw', 'sw']],
      ['Everything else', ['isp']],
    ]);
    expect(areas[1]!.links).toHaveLength(1);
    expect(areas[1]!.objects.map((o) => o.kind === 'shape' && o.label)).toEqual(['Office']);
  });

  it('lists what leaves a page at both ends, and where it goes', () => {
    const [dc, office] = planAreas(scene, doc)!;
    expect(office!.crossings).toEqual([{ from: 'sw Gi1', to: 'srv', about: 'Trunk, 10G, VLAN 10, 20', page: 'Data center', device: 'sw' }]);
    expect(dc!.crossings).toEqual([{ from: 'srv', to: 'sw Gi1', about: 'Trunk, 10G, VLAN 10, 20', page: 'Office', device: 'srv' }]);
  });

  it('every device and link is accounted for exactly once', () => {
    const areas = planAreas(scene, doc)!;
    expect(areas.flatMap((x) => x.devices)).toHaveLength(4);
    expect(areas.reduce((n, x) => n + x.links.length + x.crossings.length / 2, 0)).toBe(2);
  });

  it('falls back to sites, and says so when there is nothing to split by', () => {
    const sited = [{ ...a, location: 'HQ' }, { ...b, location: 'HQ' }, { ...c, location: 'Branch' }];
    expect(planAreas({ devices: sited, links: [], objects: [] }, doc)!.map((x) => x.name)).toEqual(['Branch', 'HQ']);
    expect(planAreas({ devices: [a, b], links: [], objects: [zone('Office', 0)] }, doc)).toBeNull();
  });

  it('two zones with one name can still be told apart', () => {
    const names = planAreas({ ...scene, objects: [zone('Floor', 0), zone('Floor', 600)] }, doc)!.map((x) => x.name);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('suggestPages', () => {
  it('one page while it can be read', () => {
    expect(suggestPages({ w: 900, h: 500 }, A4, [])).toBe('one');
    expect(suggestPages({ w: 5000, h: 3000 }, A4, null)).toBe('sheets');
    expect(suggestPages({ w: 5000, h: 3000 }, A4, [])).toBe('areas');
  });
});

describe('cropSvg', () => {
  it('changes only the window', () => {
    const svg = '<svg xmlns="x" width="100" height="50" viewBox="-5 -6 100 50" font-family="a"><rect width="7"/></svg>';
    const cut = cropSvg(svg, { x: 1, y: 2, w: 30, h: 20 });
    expect(viewBoxOf(svg)).toEqual({ x: -5, y: -6, w: 100, h: 50 });
    expect(viewBoxOf(cut)).toEqual({ x: 1, y: 2, w: 30, h: 20 });
    expect(cut).toMatch(/^<svg[^>]* font-family="a"[^>]*><rect width="7"\/>/);
    expect(cut.match(/ width="/g)).toHaveLength(2);
  });
});
