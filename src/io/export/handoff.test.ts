import { describe, expect, it } from 'vitest';
import { tenSites } from '@/model/__fixtures__/tenSites';
import { isParked } from '@/model/parked';
import { createShapeObject, createTextObject } from '@/model/schema';
import type { NexMapDocument } from '@/model/types';
import { validate } from '@/model/validate';
import { handoffPlan, pdfPages, type ExportOptions, type ExportScene } from './index';
import { planHandoff, readable, waysToSplit } from './handoff';
import { MIN_LEGIBLE_PT, pageFit, pageNumbers, signedSvg, viewBoxOf } from './pdf';

const opts: ExportOptions = {
  format: 'pdf', scale: 2, background: '#ffffff', includeLabels: true, quality: 0.9, pageSize: 'a4', orientation: 'best', fileName: '', projection: 'flat', pages: 'site',
};
const sceneOf = (doc: NexMapDocument): ExportScene => ({
  devices: doc.devices, links: doc.links, objects: doc.objects, vlans: doc.vlans, subnets: doc.subnets, racks: doc.racks,
  projectName: doc.project.name, doc, issues: validate({ ...doc }),
});
const doc = tenSites();
const scene = sceneOf(doc);
const plan = handoffPlan(scene, opts, 'site');
const detail = plan.filter((p) => p.kind === 'detail');
/** The devices whose drawing is in a page. */
const on = (svg: string) => doc.devices.filter((d) => svg.includes(`data-id="${d.id}"`)).map((d) => d.id);

describe('a handoff of the ten-site network', () => {
  it('has an overview, a page for each site, one for devices without a site, and the racks', () => {
    expect(plan.map((p) => p.title)).toEqual([
      'Overview', 'Alder branch', 'Birch branch', 'Cedar branch', 'Elm branch', 'Hazel branch', 'Head office', 'Larch branch', 'Maple branch',
      'Recovery site', 'Rowan branch', 'No site', 'Only in the racks', 'The whole diagram',
    ]);
    // The whole on one page is offered, not printed.
    expect(plan.filter((p) => p.skipped).map((p) => p.kind)).toEqual(['whole']);
    expect(pdfPages(scene, opts)).toHaveLength(13);
  });

  it('every device is on exactly one detail page, or in the list of what is only in racks', () => {
    const drawn = detail.flatMap((p) => on(p.svg));
    expect(drawn.sort()).toEqual(doc.devices.filter((d) => !isParked(d)).map((d) => d.id).sort());
    const listed = plan.find((p) => p.kind === 'racks')!.svg;
    for (const d of doc.devices.filter(isParked)) expect(listed).toContain(`>${d.name}<`);
  });

  it('every link is on one page, or listed at both ends with where it goes on', () => {
    const crossings = detail.flatMap((p) => p.crossings ?? []);
    expect(crossings).toHaveLength(50); // 25 links between sites, told on both pages
    const titles = new Set(plan.map((p) => p.title));
    for (const c of crossings) expect(titles.has(c.page!)).toBe(true);
    const { numberOf } = pageNumbers(plan.filter((p) => !p.skipped), { pageSize: 'a4', orientation: 'landscape' });
    const elm = detail.find((p) => p.title === 'Elm branch')!;
    expect(signedSvg(elm, numberOf)).toContain(`>p. ${[numberOf.get('Head office')!, numberOf.get('No site')!].sort((a, b) => a - b).join(', ')}<`);
  });

  it('prints every page at a size people can read, on A4', () => {
    for (const p of plan.filter((x) => x.kind !== 'whole')) {
      const { pt } = pageFit(p, { pageSize: 'a4', orientation: p.orientation! });
      expect(pt, p.title).toBeGreaterThanOrEqual(MIN_LEGIBLE_PT);
    }
    expect(readable(plan, { pageSize: 'a4', arrange: true })).toEqual({ small: [], advice: null });
  });

  it('says which pages are too small and what helps, when nothing may be arranged', () => {
    const asDrawn = handoffPlan(scene, { ...opts, arrange: false }, 'site');
    expect(asDrawn.some((p) => p.arranged)).toBe(false);
    const { small, advice } = readable(asDrawn, { pageSize: 'a4', arrange: false });
    expect(small.map((p) => p.title)).toContain('Head office');
    expect(advice).toMatch(/too small to read\. You can let pages be arranged for paper, choose A3, or split by a smaller place/);
  });

  it('the overview says how many devices, the worst finding, and nothing about what is left out', () => {
    const svg = plan[0]!.svg;
    expect(svg).toContain('28 devices');
    expect(svg).toMatch(/fill="#dc2626">Error<\/tspan> IP 198\.51\.100\.74/);
    const without = sceneOf(doc);
    without.devices = doc.devices.filter((d) => d.id !== 'd-cedar-prn');
    expect(handoffPlan({ ...without, issues: scene.issues }, opts, 'site')[0]!.svg).not.toContain('198.51.100.74');
  });

  it('has a legend for what is on each page', () => {
    const hq = detail.find((p) => p.title === 'Head office')!.legend!;
    for (const word of ['Router 2', 'Firewall 2', 'VLAN 20 Wireless', 'Drawn dashed', 'Link continues on that page']) expect(hq).toContain(word);
    expect(detail.find((p) => p.title === 'Elm branch')!.legend).not.toContain('Firewall');
  });

  it('changes nothing in the design', () => {
    const before = JSON.stringify(doc);
    handoffPlan(scene, opts, 'site');
    expect(JSON.stringify(doc)).toBe(before);
  });
});

describe('ways to split', () => {
  it('offers sites, buildings, rooms and views once each, with every device each time', () => {
    const ways = waysToSplit(scene);
    expect(ways.map((w) => w.by)).toEqual(['site', 'building', 'room', 'views']);
    const n = doc.devices.filter((d) => !isParked(d)).length;
    for (const w of ways) expect(new Set(w.areas.flatMap((a) => a.devices.map((d) => d.id))).size, w.by).toBe(n);
    for (const w of ways) expect(w.areas.reduce((s, a) => s + a.devices.length, 0), w.by).toBe(n);
  });

  it('a device in several views is on the page of the first; one in none has a page too', () => {
    const views = waysToSplit(scene).find((w) => w.by === 'views')!.areas;
    expect(views.map((a) => a.name)).toEqual(['Backbone', 'Everyone']);
    const one = waysToSplit({ ...scene, doc: { ...doc, views: [doc.views[0]!] } }).find((w) => w.by === 'views')!.areas;
    expect(one.map((a) => a.name)).toEqual(['Backbone', 'In no view']);
  });

  it('frames that tidying drew are not zones; zones somebody drew are', () => {
    const frame = (label: string, x: number, extra?: Record<string, unknown>) => createShapeObject(x, -500, 3000, 9000, 'l', { label, extra });
    const framed = { ...scene, objects: [frame('A', -500, { siteFrame: 'a' }), frame('B', 2500, { siteFrame: 'b' })] };
    expect(waysToSplit(framed).some((w) => w.by === 'zones')).toBe(false);
    expect(waysToSplit({ ...scene, objects: [frame('A', -500), frame('B', 2500)] })[0]!.by).toBe('zones');
  });

  it('offers nothing for a design without places, zones or views', () => {
    const plain = { ...doc, locations: [], racks: [], views: [] };
    expect(waysToSplit(sceneOf(plain))).toEqual([]);
    expect(planHandoff(sceneOf(plain), { by: 'site', pageSize: 'a4', orientation: 'best', arrange: true, draw: () => '' })).toEqual([]);
  });
});

describe('odd contents', () => {
  it('pages left out are not referred to by number, and names can hold markup', () => {
    const evil = tenSites();
    evil.locations[0]!.name = 'HQ <b>&"';
    const pages = pdfPages(sceneOf(evil), { ...opts, skipPages: new Set(['whole', 'loc:loc-hq']) });
    expect(pages.some((p) => p.title.startsWith('HQ'))).toBe(false);
    const { numberOf } = pageNumbers(pages, { pageSize: 'a4', orientation: 'landscape' });
    expect(numberOf.has('HQ <b>&"')).toBe(false);
    const all = handoffPlan(sceneOf(evil), opts, 'site');
    expect(all[0]!.svg).toContain('HQ &lt;b&gt;&amp;&quot;');
    expect(all[0]!.svg).not.toContain('<b>');
  });

  it('notes stay with a page that is arranged for paper', () => {
    const noted = tenSites();
    const note = (id: string, more = {}) => createTextObject(noted.devices.find((d) => d.id === 'd-hq-core-1')!.x, 0, 'layer', { id, width: 120, height: 40, blocks: [{ kind: 'paragraph', spans: [{ text: `Note ${id}` }] }], ...more });
    noted.objects = [note('n1', { anchor: { type: 'device', id: 'd-hq-core-1' } })];
    const hq = handoffPlan(sceneOf(noted), opts, 'site').find((p) => p.title === 'Head office')!;
    expect(hq.arranged).toBe(true);
    expect(hq.svg).toContain('Note n1');
  });

  it('signs never run off the drawing', () => {
    const page = { title: 'A', svg: '<svg width="300" height="50" viewBox="0 0 300 50"></svg>', tags: [{ x: 295, y: 10, pages: ['B', 'C', 'D', 'E', 'F'] }] };
    const svg = signedSvg(page, new Map(['B', 'C', 'D', 'E', 'F'].map((t, i) => [t, i + 10])));
    const [, x, w] = /<rect x="([\d.]+)"[^>]*? width="([\d.]+)"/.exec(svg)!.map(Number);
    expect(x! + w!).toBeLessThanOrEqual(viewBoxOf(page.svg).w);
    expect(svg).toContain('p. 10, 11, 12 +2');
  });
});
