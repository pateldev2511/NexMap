import { beforeEach, describe, expect, it } from 'vitest';
import { useProjectStore } from './projectStore';
import { misfit } from '@/model/portFit';
import { validate } from '@/model/validate';
import { areaFacts, rackAreas } from '@/rack/areas';
import { buildRackProject } from '@/rack/rackProject';
import { templatesByTier } from '@/rack/rackTemplates';

const s = () => useProjectStore.getState();
const NOW = '2026-01-01T00:00:00.000Z';
const slot = (ru: number) => ({ ru, ruSpan: 1, mount: 'rack', side: 'front', bay: 'full', depth: 'shallow' }) as const;
const shape = () => rackAreas(s().racksAll(), s().locationsAll()).areas.map((a) => [a.name, a.racks.map((r) => r.name).join(' ')]);

beforeEach(() => s().newProject(NOW));

function twoRacks() {
  const [a, b] = ['A', 'B'].map((n) => s().addRackIn(n, { ruHeight: 12 }, { id: null })) as [string, string];
  const sw = [a, b].map((r, i) => s().mountNewDevice('switch', { name: `sw${i}`, interfaces: [{ id: `p${i}`, name: 'Gi1' }, { id: `q${i}`, name: 'Gi2' }] }, r, slot(3))!);
  return { a, b, x: sw[0]!, y: sw[1]! };
}

describe('areas in the store', () => {
  it('a rack, its area and its name are one step', () => {
    s().addRackIn('Desk', { ruHeight: 6, postType: 'wall' }, { name: ' Reception ' });
    expect(shape()).toEqual([['Reception', 'Desk']]);
    expect(s().locationsAll()[0]!.kind).toBe('room');
    s().undo();
    expect([s().racksAll().length, s().locationsAll().length]).toEqual([0, 0]);
  });

  it('moving a rack away drops the estimated length, with one undo for both', () => {
    const { a, b, x, y } = twoRacks();
    s().connectRackCable({ deviceId: x, ifaceId: 'p0' }, { deviceId: y, ifaceId: 'p1' }, '#2563eb');
    s().connectRackCable({ deviceId: x, ifaceId: 'q0' }, { deviceId: y, ifaceId: 'q1' }, '#2563eb', undefined, 77);
    expect(s().autoLengthRackCables()).toBe(1);
    const lengths = () => s().rackCablesAll().map((c) => c.lengthFt);
    const [estimate] = lengths();
    s().addArea('Server room', { rackIds: [a] });
    expect(lengths()).toEqual([undefined, 77]);
    expect(s().flash).toMatch(/1 cable now runs between areas/);
    // And no other is made up.
    expect(s().autoLengthRackCables()).toBe(0);
    expect(s().flash).toMatch(/measure the way it takes/);
    s().undo();
    expect(lengths()).toEqual([estimate, 77]);
    s().placeRacks([b], s().addArea('Hall'), undefined);
    expect(shape()).toEqual([['Hall', 'B'], ['No area yet', 'A']]);
  });

  it('an area goes, and its racks and what else is in it stay', () => {
    const { a, x } = twoRacks();
    const room = s().addArea('Room', { rackIds: [a] });
    s().setDeviceLocation(x, room);
    expect(s().removeArea(room)).toBe(false);
    expect(s().racksAll().every((r) => r.locationId === undefined)).toBe(true);
    expect(s().locationsAll()).toHaveLength(1);
    s().setDeviceLocation(x, undefined);
    expect(s().removeArea(room)).toBe(true);
    expect(s().locationsAll()).toHaveLength(0);
    expect(s().racksAll()).toHaveLength(2);
  });

  it('opening and looking at a project changes nothing in it', () => {
    twoRacks();
    const before = JSON.stringify(s().getDocument().racks);
    rackAreas(s().racksAll(), s().locationsAll());
    expect(JSON.stringify(s().getDocument().racks)).toBe(before);
  });
});

describe('the ready-made sites', () => {
  const sites = templatesByTier('site');
  it('are at least four', () => expect(sites.length).toBeGreaterThanOrEqual(4));

  it.each(sites.map((t) => [t.id, t] as const))('%s: areas, a wall rack, and every cable on ports of its own that fit', (_, t) => {
    s().applyRackTemplate(t);
    const doc = s().getDocument();
    const index = rackAreas(doc.racks, doc.locations);
    expect(index.areas.length).toBeGreaterThanOrEqual(2);
    expect(index.areas.every((a) => a.id !== null && a.within && a.note)).toBe(true);
    const facts = index.areas.map((a) => areaFacts(index, a, doc.devices, doc.rackCables));
    expect(facts.every((f) => f.runs > 0 && f.unmeasured === 0)).toBe(true);
    expect(facts.some((f) => f.onWall > 0)).toBe(true);
    expect(doc.rackCables).toHaveLength(t.cables!.reduce((n, c) => n + c.count, 0));
    expect(doc.rackCables.every((c) => c.lengthFt! > 0)).toBe(true);
    const ends = doc.rackCables.flatMap((c) => [c.aEnd, c.bEnd]);
    expect(new Set(ends.map((e) => e.ifaceId)).size).toBe(ends.length);
    const at = (e: (typeof ends)[number]) => {
      const device = doc.devices.find((d) => d.id === e.deviceId)!;
      return { device, iface: device.interfaces!.find((i) => i.id === e.ifaceId)! };
    };
    for (const c of doc.rackCables) expect(misfit(at(c.aEnd), at(c.bEnd))).toBeNull();
    expect(validate(doc).filter((i) => i.severity === 'error')).toEqual([]);
    s().undo();
    expect([s().racksAll().length, s().locationsAll().length, s().rackCablesAll().length]).toEqual([0, 0, 0]);
  });

  it('added twice have places of their own each time', () => {
    s().applyRackTemplate(sites[0]!);
    const n = s().locationsAll().length;
    s().applyRackTemplate(sites[0]!);
    expect(s().locationsAll()).toHaveLength(2 * n);
  });

  it('a new project with a diagram has its gear drawn and joined', () => {
    const doc = buildRackProject({ template: sites[0]! }, NOW, { diagram: true });
    expect(doc.locations.length).toBeGreaterThan(0);
    expect(doc.links.length).toBeGreaterThan(0);
  });
});
