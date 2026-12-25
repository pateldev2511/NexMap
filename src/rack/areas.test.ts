import { describe, expect, it } from 'vitest';
import type { Device, Location, Rack, RackCable } from '@/model/types';
import {
  areaFacts, factLines, farLabel, groupRuns, lostEstimates, NO_AREA, planMoveArea, planPlaceRacks, rackAreas, runsOut, type RackPatch,
} from './areas';
import { estimateCableLengthFt } from './cableLength';
import { cableScheduleCsv } from './buildRackSvg';
import { handoffFileName, handoffScope } from './rackExport';
import { handoffPages } from './handoffPages';
import { buildNetworkDoc } from '@/io/export/networkDoc';
import { createEmptyDocument } from '@/model/schema';
import { buildLabels, DEFAULT_FIELDS, labelIndex } from '@/labels/labelContent';

const rack = (id: string, order: number, locationId?: string, more: Partial<Rack> = {}): Rack => ({ id, name: id, ruHeight: 12, order, locationId, ...more });
const place = (id: string, kind: Location['kind'], parentId?: string): Location => ({ id, name: id, kind, ...(parentId ? { parentId } : {}) });
const dev = (id: string, rackId: string, ru = 1): Device => ({
  id, kind: 'device', type: 'switch', name: id, x: 0, y: 0, width: 1, height: 1, layerId: 'l', rackId, ru, ruSpan: 1, watts: 50, weightKg: 4.1,
  interfaces: [0, 1, 2].map((i) => ({ id: `${id}-${i}`, name: `Gi${i}` })),
});
const cable = (id: string, a: string, b: string, i = 0, lengthFt?: number): RackCable => ({
  id, aEnd: { deviceId: a, ifaceId: `${a}-${i}` }, bEnd: { deviceId: b, ifaceId: `${b}-${i}` }, color: '#2563eb', lengthFt,
});

/** e nowhere; a and d in the server room, c in a row of it; b at reception. */
const racks = [rack('e', 0), rack('a', 1, 'server'), rack('b', 2, 'reception', { postType: 'wall' }), rack('c', 3, 'row'), rack('d', 4, 'server')];
const places = [place('hq', 'building'), place('server', 'room', 'hq'), place('row', 'row', 'server'), place('reception', 'room', 'hq')];
const devices = [dev('sa', 'a'), dev('sb', 'b'), dev('sc', 'c', 9), dev('se', 'e')];
const shape = (r: readonly Rack[], l = places, keep: string[] = []) => rackAreas(r, l, keep).areas.map((a) => [a.name, a.racks.map((x) => x.id).join(' ')]);
const after = (patches: RackPatch[]) => racks.map((r) => ({ ...r, ...patches.find((p) => p.id === r.id)?.after }));

describe('rackAreas', () => {
  it('puts racks in their rooms, a row with its room, and those without one at the end', () => {
    expect(shape(racks)).toEqual([['server', 'a d c'], ['reception', 'b'], [NO_AREA, 'e']]);
    expect(rackAreas(racks, places).racks.map((r) => r.id)).toEqual(['a', 'd', 'c', 'b', 'e']);
    expect(rackAreas(racks, places).areas[0]!.within).toBe('hq');
  });

  it('leaves a project without places exactly as it was', () => {
    const plain = racks.map((r) => ({ ...r, locationId: undefined }));
    const index = rackAreas(plain, places);
    expect(index.areas).toEqual([]);
    expect(index.racks.map((r) => r.id)).toEqual(['e', 'a', 'b', 'c', 'd']);
    expect(index.apart('a', 'b')).toBe(false);
  });

  it('shows an area that was just made, before the racks without one', () => {
    expect(shape(racks.slice(0, 2), [...places, place('new', 'room')], ['new', 'gone'])).toEqual([['server', 'a'], ['new', ''], [NO_AREA, 'e']]);
  });

  it('survives places inside each other and places that are gone', () => {
    const loop = [place('x', 'floor', 'y'), place('y', 'floor', 'x')];
    expect(shape([rack('r', 0, 'x'), rack('s', 1, 'gone')], loop)).toEqual([['x', 'r'], [NO_AREA, 's']]);
  });
});

describe('cables between areas', () => {
  const cables = [cable('same', 'sa', 'sc', 0, 15), cable('far', 'sa', 'sb', 1), cable('out', 'sb', 'se', 2, 33)];
  const index = rackAreas(racks, places);

  it('are counted at both ends, with those nobody measured', () => {
    const facts = index.areas.map((a) => areaFacts(index, a, devices, cables));
    expect(facts.map((f) => [f.runs, f.unmeasured])).toEqual([[1, 1], [2, 1], [1, 0]]);
    expect(factLines(facts[1]!)).toEqual(['1 rack on the wall', '1 of 12U in use', '0.05 kW', '4.1 kg', '2 cables to other rooms, 1 without a length']);
  });

  it('are named with the far rack and area, on the side that faces it', () => {
    const home = index.areas[1]!;
    const groups = groupRuns(index, home, runsOut(index, new Set(['b']), devices, cables));
    expect(groups.map((g) => [farLabel(g), g.side, g.runs.length])).toEqual([['a, server', 'left', 1], ['e', 'right', 1]]);
  });

  it('get no estimated length, while cables inside an area still do', () => {
    expect(estimateCableLengthFt(devices[0]!, devices[1]!, index)).toBeNull();
    expect(estimateCableLengthFt(devices[0]!, devices[2]!, index)).toBe(15);
  });

  it('lose an estimate when a rack moves away, but never a measured length', () => {
    const measured = cable('m', 'sa', 'sc', 2, 33);
    const moved = racks.map((r) => (r.id === 'c' ? { ...r, locationId: 'reception' } : r));
    expect(lostEstimates(devices, [...cables, measured], index, rackAreas(moved, places)).map((c) => c.id)).toEqual(['same']);
    expect(lostEstimates(devices, cables, index, index)).toEqual([]);
  });
});

describe('moving', () => {
  it('puts a rack where it is let go, and keeps the row of one that only moves along', () => {
    expect(shape(after(planPlaceRacks(racks, places, ['b'], 'server', { before: 'c' })))).toEqual([['server', 'a d b c'], [NO_AREA, 'e']]);
    const along = after(planPlaceRacks(racks, places, ['c'], 'server'));
    expect(shape(along)[0]).toEqual(['server', 'a d c']);
    expect(along.find((r) => r.id === 'c')!.locationId).toBe('row');
    expect(shape(after(planPlaceRacks(racks, places, ['a'], null)))).toEqual([['server', 'd c'], ['reception', 'b'], [NO_AREA, 'e a']]);
  });

  it('moves a whole area, but not past the racks without one', () => {
    const index = rackAreas(racks, places);
    expect(shape(after(planMoveArea(index, 'reception', 0).racks))).toEqual([['reception', 'b'], ['server', 'a d c'], [NO_AREA, 'e']]);
    expect(planMoveArea(index, 'reception', 5).racks).toEqual([]);
    expect(planMoveArea(index, 'gone', 1)).toEqual({ racks: [] });
  });
});

describe('lists limited to an area', () => {
  const index = rackAreas(racks, places);
  const server = index.areas[0]!;
  const cables = [cable('same', 'sa', 'sc', 0, 10), cable('far', 'sb', 'sa', 1), cable('out', 'sb', 'se', 2, 33)];

  it('the handoff covers its racks, their gear, and every cable with an end there', () => {
    const h = handoffScope('area', undefined, racks, devices, cables, index, server);
    expect([h.label, h.racks.map((r) => r.id), h.mounted.map((d) => d.id), h.cables.map((c) => c.id)]).toEqual(['server', ['a', 'd', 'c'], ['sa', 'sc'], ['same', 'far']]);
    expect(handoffFileName(h, 'cables', 'csv')).toBe('server-cables.csv');
    const csv = cableScheduleCsv(devices, h.cables, h.schedule).split('\n');
    expect(csv[0]).toContain('From room,From rack');
    // Its own end first, the far rack and area named, and the length left open.
    const far = csv.find((l) => l.includes('b, reception'))!;
    expect(far).toContain('"server","a"');
    expect(far).toContain('"not known"');
  });

  it('the packet has a section for each area: the room, its runs, then its racks', () => {
    const h = handoffScope('fleet', undefined, racks, devices, cables, index);
    const titles = handoffPages(h, devices, cables, { mode: 'diagram+table', background: '#ffffff', showRear: false, callouts: [], pageSize: 'a4' }).map((p) => p.title);
    expect(titles.slice(0, 5)).toEqual(['server, hq', 'server, cables to other rooms', 'a', 'd', 'c']);
    expect(titles).toContain('reception, hq');
  });

  it('the documentation has one too, and a design without places reads as before', () => {
    const doc = { ...createEmptyDocument('2026-01-01T00:00:00.000Z'), racks: [...racks], devices, rackCables: cables, locations: places };
    const section = (d: typeof doc) => buildNetworkDoc({ doc: d, date: '2026-01-01' }).sections.find((x) => x.title === 'Racks')!;
    const areas = section(doc).subsections!;
    expect(areas.map((a) => a.title)).toEqual(['server', 'reception', NO_AREA]);
    expect(areas[0]!.intro).toContain('In hq, 3 racks, 2 of 36U in use');
    expect(areas[0]!.table!.rows).toEqual([['', 'Cat 6', 'sa:Gi1', 'sb:Gi1', 'b, reception', 'not known']]);
    expect(areas[1]!.subsections![0]!.intro).toContain('on the wall');
    expect(section({ ...doc, racks: racks.map((r) => ({ ...r, locationId: undefined })) }).subsections!.map((r) => r.title)).toEqual(['e', 'a', 'b', 'c', 'd']);
  });

  it('labels can be, and name the far rack and its area', () => {
    const ix = labelIndex({ racks, devices, cables, locations: places });
    const labels = buildLabels(ix, 'cables', { kind: 'area', areaKey: 'server' }, DEFAULT_FIELDS, 'scope');
    expect(labels.map((l) => l.id)).toEqual(expect.arrayContaining(['same:a', 'same:b', 'far:a']));
    expect(labels).toHaveLength(3);
    expect(labels.find((l) => l.id === 'far:a')!.lines.map((l) => `${l.lead ?? ''}${l.text}`)).toContain('To b, reception');
    expect(buildLabels(ix, 'devices', { kind: 'area', areaKey: '' }, DEFAULT_FIELDS).map((l) => l.id)).toEqual(['se']);
  });
});
