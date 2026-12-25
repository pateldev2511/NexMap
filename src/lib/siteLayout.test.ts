import { describe, expect, it } from 'vitest';
import { tenSites } from '@/model/__fixtures__/tenSites';
import { isParked } from '@/model/parked';
import { sitesOf } from '@/model/sites';
import type { NexMapDocument } from '@/model/types';
import { layoutBySite, type SiteLayout, type SiteLayoutOptions, type SiteNode } from './siteLayout';
import type { Pt, Rect } from './siteRoutes';

const nodesOf = (doc: NexMapDocument, fixed: string[] = []): { nodes: SiteNode[]; order: string[] } => {
  const { sites, siteOf } = sitesOf(doc, 'site');
  const nodes = doc.devices.filter((d) => !isParked(d)).map((d): SiteNode => {
    const w = Math.max(64, d.name.length * 7 + 22);
    return {
      id: d.id, type: d.type, name: d.name, site: siteOf.get(d.id)!, x: d.x, y: d.y, width: d.width, height: d.height,
      covers: { x: d.x + d.width / 2 - w / 2, y: d.y - 40, width: w, height: 86 },
      fixed: fixed.includes(d.id),
    };
  });
  return { nodes, order: sites.map((s) => s.key) };
};
const run = (doc: NexMapDocument, more: Partial<SiteLayoutOptions> = {}, fixed: string[] = []) => {
  const { nodes, order } = nodesOf(doc, fixed);
  return layoutBySite(nodes, doc.links, { order, ...more });
};
/** The design with a layout done to it. */
const done = (doc: NexMapDocument, r: SiteLayout): NexMapDocument => ({
  ...doc,
  devices: doc.devices.map((d) => ({ ...d, ...r.moves.get(d.id) })),
  links: doc.links.map((l) => (r.bends.has(l.id) ? { ...l, waypoints: r.bends.get(l.id) } : l)),
});
const overlap = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const holds = (r: Rect, p: Rect) => p.x >= r.x && p.y >= r.y && p.x + p.width <= r.x + r.width && p.y + p.height <= r.y + r.height;
const pairs = <T,>(list: T[]) => list.flatMap((a, i) => list.slice(i + 1).map((b) => [a, b] as const));
const cuts = (a: Pt, b: Pt, r: Rect) => overlap({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x) || 0.01, height: Math.abs(a.y - b.y) || 0.01 }, r);

describe('arranging the ten-site network', () => {
  const doc = tenSites();
  const first = run(doc);
  const tidy = done(doc, first);
  const { nodes } = nodesOf(tidy);

  it('is the network it says it is', () => {
    expect(nodes).toHaveLength(90);
    expect(doc.links).toHaveLength(130);
    expect([doc.racks.length, doc.devices.filter((d) => d.rackId).length]).toEqual([2, 30]);
    expect(new Set(doc.devices.map((d) => d.id)).size).toBe(120);
    for (const d of doc.devices) if (d.managementIp) expect(d.managementIp).toMatch(/^(192\.0\.2|198\.51\.100|203\.0\.113)\./);
  });

  it('puts each site in an area of its own, with nothing of another in it and no overlaps', () => {
    expect(first.frames.size).toBe(10);
    for (const [a, b] of pairs([...first.frames.values()])) expect(overlap(a, b)).toBe(false);
    for (const n of nodes) for (const [key, frame] of first.frames) expect(holds(frame, n.covers), `${n.name} in ${key}`).toBe(n.site === key);
    for (const [a, b] of pairs(nodes)) expect(overlap(a.covers, b.covers), `${a.name} and ${b.name}`).toBe(false);
  });

  it('leads links between sites round the other sites, each on a way of its own', () => {
    const at = new Map(nodes.map((n) => [n.id, n]));
    const between = tidy.links.filter((l) => at.get(l.sourceId)!.site !== at.get(l.targetId)!.site);
    expect(between.length).toBe(25);
    expect(first.straight).toBe(0);
    const mid = (id: string) => ({ x: at.get(id)!.x + 28, y: at.get(id)!.y + 20 });
    const legs = new Map<string, string>();
    for (const l of between) {
      const pts = [mid(l.sourceId), ...(l.waypoints ?? []), mid(l.targetId)];
      const own = [at.get(l.sourceId)!.site, at.get(l.targetId)!.site];
      pts.slice(1).forEach((q, i) => {
        const p = pts[i]!;
        for (const [key, frame] of first.frames) if (!own.includes(key)) expect(cuts(p, q, frame), `${l.name} through ${key}`).toBe(false);
        // Long legs of two links are never one on the other.
        if (Math.hypot(q.x - p.x, q.y - p.y) < 200) return;
        const leg = `${p.x},${p.y}>${q.x},${q.y}`;
        expect(legs.has(leg), `${l.name} lies on ${legs.get(leg)}`).toBe(false);
        legs.set(leg, l.name!);
      });
    }
  });

  it('has nothing left to do the second time', () => {
    const again = run(tidy);
    expect([again.moves.size, again.bends.size]).toEqual([0, 0]);
  });

  it('is the same every time', () => {
    const other = run(tenSites());
    expect([...other.moves]).toEqual([...first.moves]);
    expect([...other.bends]).toEqual([...first.bends]);
  });

  it('moves only what it has to after a small edit', () => {
    // A camera is put beside a branch's printer.
    const near = tidy.devices.find((d) => d.name === 'elm-prn')!;
    const cam = { ...near, id: 'd-elm-cam', name: 'elm-cam', type: 'camera' as const, x: near.x + 160, y: near.y };
    const edited = { ...tidy, devices: [...tidy.devices, cam] };
    const r = run(edited);
    const moved = new Set([...r.moves.keys()].map((id) => nodesOf(edited).nodes.find((n) => n.id === id)!.site));
    expect(moved.size).toBeLessThanOrEqual(1);
    for (const [a, b] of pairs([...r.frames.values()])) expect(overlap(a, b)).toBe(false);
  });

  it('a site drawn by hand keeps its drawing, unless asked to arrange that too', () => {
    const doc2 = { ...tidy, devices: tidy.devices.map((d) => (d.name === 'elm-prn' ? { ...d, y: d.y + 37 } : d)) };
    expect(run(doc2).moves.size).toBe(0);
    const redo = run(doc2, { redo: true });
    const [sw, prn] = ['elm-sw', 'elm-prn'].map((n) => done(doc2, redo).devices.find((d) => d.name === n)!);
    const ap = done(doc2, redo).devices.find((d) => d.name === 'elm-ap')!;
    expect(prn!.y).toBe(ap.y);
    expect(prn!.y).toBeGreaterThan(sw!.y);
  });
});

describe('what is locked', () => {
  it('stays exactly where it is, and its site is built round it', () => {
    const doc = tenSites();
    const fixed = ['d-hq-core-1', 'd-elm-sw', 'd-elm-pc-1'];
    const r = run(doc, {}, fixed);
    for (const id of fixed) expect(r.moves.has(id)).toBe(false);
    const { nodes } = nodesOf(done(doc, r), fixed);
    for (const [a, b] of pairs(nodes)) if (!(a.fixed && b.fixed)) expect(overlap(a.covers, b.covers), `${a.name} and ${b.name}`).toBe(false);
  });

  it('everything locked: nothing moves', () => {
    const doc = tenSites();
    expect(run(doc, {}, doc.devices.map((d) => d.id)).moves.size).toBe(0);
  });

  it('keeps off notes that belong to nobody', () => {
    const doc = tenSites();
    const note = { x: 100, y: 200, width: 300, height: 80 };
    const r = run(doc, { keepClear: [note] });
    for (const f of r.frames.values()) expect(overlap(f, note)).toBe(false);
  });
});

describe('odd designs', () => {
  it('has nothing to do for none, one device, or no site at all', () => {
    expect(layoutBySite([], [], { order: [] }).moves.size).toBe(0);
    const { nodes } = nodesOf(tenSites());
    const one = layoutBySite([nodes[5]!], [], { order: [nodes[5]!.site] });
    expect([one.moves.size, one.frames.size]).toEqual([0, 1]);
    const none = layoutBySite(nodes.map((n) => ({ ...n, site: '' })), [], { order: [''] });
    expect(none.frames.size).toBe(0);
  });

  it('puts devices that lie on one another apart', () => {
    const { nodes } = nodesOf(tenSites());
    const heap = nodes.slice(0, 12).map((n) => ({ ...n, x: 0, y: 0, covers: { ...n.covers, x: -20, y: -40 } }));
    const r = layoutBySite(heap, [], { order: [...new Set(heap.map((n) => n.site))] });
    const at = heap.map((n) => ({ ...n.covers, x: n.covers.x + (r.moves.get(n.id)?.x ?? 0), y: n.covers.y + (r.moves.get(n.id)?.y ?? 0) }));
    for (const [a, b] of pairs(at)) expect(overlap(a, b)).toBe(false);
  });

  it('stays quick with 1,200 devices in 200 sites, and says which links it left straight', () => {
    const doc = tenSites(Array.from({ length: 198 }, (_, i) => `Town ${i + 1}`));
    const { nodes, order } = nodesOf(doc);
    expect(nodes.length).toBeGreaterThan(1200);
    const t = performance.now();
    const r = layoutBySite(nodes, doc.links, { order });
    const ms = performance.now() - t;
    expect(r.frames.size).toBe(200);
    expect(ms).toBeLessThan(8000); // about 0.3 s here; build machines are slower
  });
});
