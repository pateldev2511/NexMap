import { describe, expect, it } from 'vitest';
import type { Device, Rack } from '@/model/types';
import { rackAreas } from './areas';
import { buildRackRowFacesSvg, buildRackSvg } from './buildRackSvg';
import { cabinetSize, rackLifts, rowLayout } from './rackLayout';
import { planRooms, planTall } from './rack3dRoom';
import { rackInsights } from './rackInsights';
import { RACK_PRESETS, rackFieldsFromPreset, WALL_PRESETS } from './rackTypes';
import { isOnWall, isOpenRack, isShutBehind, rebuilt, showsRear } from './wall';

const rack = (id: string, ruHeight: number, more: Partial<Rack> = {}): Rack => ({ id, name: id, ruHeight, ...more });
const wall = (id: string, ruHeight = 6, more: Partial<Rack> = {}) => rack(id, ruHeight, { postType: 'wall', presetId: `wall-${ruHeight}u`, depthMm: 300, ...more });
const dev = (rackId: string, more: Partial<Device> = {}): Device => ({
  id: `d-${rackId}`, kind: 'device', type: 'server', name: 'd', x: 0, y: 0, width: 1, height: 1, layerId: 'l', rackId, ru: 1, ruSpan: 1, ...more,
});

describe('kinds of rack', () => {
  it('has the usual wall sizes and an open wall frame, all as postType wall', () => {
    expect(WALL_PRESETS.map((p) => p.ruHeight)).toEqual([6, 9, 12, 15, 18, 12, 1, 2, 3, 4, 5, 6]);
    const open = rack('o', 12, rackFieldsFromPreset(RACK_PRESETS.find((p) => p.id === 'wall-open-12u')!));
    expect([open.postType, isOnWall(open), isOpenRack(open), isShutBehind(open)]).toEqual(['wall', true, true, false]);
  });

  it('goes to the wall and back, an open rack staying open', () => {
    const open = rack('r', 12, { postType: 'two-post', presetId: 'open-42u' });
    const up = { ...open, ...rebuilt(open, { wall: true, build: 'open' }) };
    expect([isOnWall(up), isOpenRack(up), up.depthMm, up.ruHeight]).toEqual([true, true, 400, 12]);
    const down = { ...up, ...rebuilt(up, { wall: false, build: 'open' }) };
    expect([down.postType, down.depthMm, down.ruHeight]).toEqual(['two-post', undefined, 12]);
    const deep = rack('d', 9, { postType: 'four-post', depthMm: 900 });
    expect(rebuilt(deep, { wall: true, build: 'closed' })).toMatchObject({ postType: 'wall', depthMm: 400 });
    expect(rebuilt(deep, { wall: false, build: 'closed' })).toEqual({});
  });
});

describe('drawn to one floor', () => {
  it('stands floor racks on it and hangs wall racks within reach, to scale', () => {
    const { placements, height } = rowLayout([rack('a', 42), rack('b', 24), wall('c')]);
    const under = placements.map((p) => height - p.y - p.size.height);
    expect(under.slice(0, 2)).toEqual([0, 0]);
    // The top of the wall rack is two metres up: 45U.
    expect(Math.round(under[2]! + cabinetSize(wall('c')).height)).toBe(1350);
  });

  it('leaves bare wall out only when no rack stands on the floor', () => {
    expect(rackLifts([wall('a', 6), wall('b', 12)])).toMatchObject({ cut: true });
    expect(Math.min(...rackLifts([wall('a', 6), wall('b', 12)]).lifts)).toBe(150);
    expect(rackLifts([rack('f', 42), wall('a')]).cut).toBe(false);
    expect(rackLifts([])).toEqual({ lifts: [], cut: false });
  });

  it('stands areas apart, each wide enough for its racks', () => {
    const racks = [rack('a', 12, { locationId: 'x' }), rack('b', 12, { locationId: 'x' }), rack('c', 12)];
    const index = rackAreas(racks, [{ id: 'x', name: 'X', kind: 'room' }]);
    const { zones, placements } = rowLayout(racks, index.areas);
    expect(zones).toHaveLength(2);
    expect(zones[1]!.x).toBeGreaterThan(zones[0]!.x + zones[0]!.w);
    for (const [i, z] of [[0, 0], [1, 0], [2, 1]] as const) {
      expect(placements[i]!.offsetX).toBeGreaterThan(zones[z]!.x);
      expect(placements[i]!.offsetX + placements[i]!.size.width).toBeLessThan(zones[z]!.x + zones[z]!.w);
    }
  });

  it('is on a wall in 3D too, with a room for each area', () => {
    const racks = [rack('a', 42, { locationId: 'x' }), wall('b', 9)];
    const index = rackAreas(racks, [{ id: 'x', name: 'X', kind: 'room' }]);
    const plan = planRooms(racks, index.areas);
    const [floor, hung] = plan.spots;
    expect(hung!.base + planTall(racks[1]!)).toBeCloseTo(1350, 0);
    expect(hung!.base).toBeGreaterThan(floor!.base + 500);
    expect(hung!.z).toBeLessThan(floor!.z); // back against the wall behind the floor racks
    expect(plan.rooms).toHaveLength(2);
    expect(plan.rooms[0]!.x1).toBeLessThan(plan.rooms[1]!.x0);
    expect(planRooms(racks, []).rooms).toEqual([]);
  });
});

describe('exports', () => {
  it('say that a rack is on the wall and draw the floor under it; a floor rack is as before', () => {
    const svg = buildRackSvg(wall('W'), [], [], { background: '#ffffff' });
    expect(svg).toContain('W · 6U · front · on the wall');
    const plain = buildRackSvg(rack('F', 6), [], [], { background: '#ffffff' });
    expect(plain).not.toContain('on the wall');
    const h = (s: string) => Number(/height="(\d+)"/.exec(s)![1]);
    expect(h(svg)).toBeGreaterThan(h(plain) + 150);
  });

  it('leave out the rear nobody can get at, unless something is mounted there', () => {
    const w = wall('W');
    expect(showsRear(w, [])).toBe(false);
    expect(buildRackRowFacesSvg([w], [], [], { showRear: true })).not.toContain('· rear');
    expect(buildRackRowFacesSvg([w], [dev('W', { side: 'rear' })], [], { showRear: true })).toContain('· rear');
  });
});

describe('findings', () => {
  const found = (r: Rack, d: Device) => rackInsights({ racks: [rack('floor', 42), r], devices: [d], cables: [] }).map((i) => i.title);
  it('gear deeper or heavier than a wall cabinet takes', () => {
    expect(found(wall('w', 6, { maxWeightKg: 20 }), dev('w', { depthMm: 700, weightKg: 28 }))).toEqual(
      expect.arrayContaining(['Gear deeper than the wall cabinet', 'Gear too heavy for the wall cabinet']),
    );
  });
  it('a wall whose limit nobody gave, and gear behind a cabinet', () => {
    expect(found(wall('w'), dev('w', { weightKg: 5, side: 'rear' }))).toEqual(
      expect.arrayContaining(['What the wall can hold is not known', 'Gear behind a wall cabinet']),
    );
  });
  it('says none of this about a rack on the floor', () => {
    expect(found(rack('f', 6, { depthMm: 900 }), dev('f', { weightKg: 5, side: 'rear' })).join()).not.toMatch(/wall/i);
  });
});
