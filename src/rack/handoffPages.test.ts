import { describe, expect, it } from 'vitest';
import { drawingArea, viewBoxOf } from '@/io/export/pdf';
import { createDevice, createInterface } from '@/model/schema';
import type { Rack, RackCable } from '@/model/types';
import { handoffPages } from './handoffPages';
import { handoffScope } from './rackExport';

const racks: Rack[] = [{ id: 'r1', name: 'Row A', ruHeight: 42 }, { id: 'r2', name: 'Row B', ruHeight: 42 }];
const ports = (p: string) => Array.from({ length: 200 }, (_, i) => createInterface(`Gi0/${i}`, { id: `${p}${i}` }));
const devices = racks.map((r, i) => ({ ...createDevice('switch', 0, 0, 'l', { name: `SW-${i}` }), id: `d${i}`, rackId: r.id, ru: 10, ruSpan: 1, interfaces: ports(`p${i}-`) }));
const cables: RackCable[] = Array.from({ length: 200 }, (_, i) => ({ id: `c${i}`, aEnd: { deviceId: 'd0', ifaceId: `p0-${i}` }, bEnd: { deviceId: 'd1', ifaceId: `p1-${i}` }, color: '#2563eb', label: `CBL-${i}` }));
const opts = { mode: 'diagram+table' as const, background: '#ffffff', showRear: false, callouts: [], pageSize: 'a4' as const };

describe('handoffPages', () => {
  const pages = handoffPages(handoffScope('fleet', undefined, racks, devices, cables), devices, cables, opts);

  it('a page per rack, then the tables', () => {
    expect(pages.slice(0, 2).map((p) => p.title)).toEqual(['Row A', 'Row B']);
    expect(pages[2]!.title).toMatch(/^Connections, Row A: 200 cables, part 1 of/);
  });

  it('every cable is on exactly one page, under the headings', () => {
    const tables = pages.filter((p) => p.title.startsWith('Connections'));
    const seen = tables.flatMap((p) => [...p.svg.matchAll(/>(CBL-\d+)</g)].map((m) => m[1]));
    expect(seen).toEqual(cables.map((c) => c.label));
    for (const t of tables) expect(t.svg).toContain('>From<');
  });

  it('its words print at 8 points or more, and each table fits its page', () => {
    const area = drawingArea({ pageSize: 'a4', orientation: 'landscape' });
    for (const p of pages.filter((x) => x.orientation === 'landscape')) {
      const box = viewBoxOf(p.svg);
      const ratio = area.w / box.w;
      expect(12 * ratio).toBeGreaterThanOrEqual(8);
      expect(box.h * ratio).toBeLessThanOrEqual(area.h + 0.5);
    }
  });

  it('front and rear get a page each', () => {
    const both = handoffPages(handoffScope('rack', racks[0], racks, devices, []), devices, [], { ...opts, showRear: true });
    expect(both.map((p) => p.title)).toEqual(['Row A, front', 'Row A, rear']);
  });

  it('nothing to list, no empty table page', () => {
    const none = handoffPages(handoffScope('rack', racks[0], racks, devices, []), devices, [], opts);
    expect(none.map((p) => p.title)).toEqual(['Row A']);
  });
});
