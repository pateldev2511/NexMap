import { beforeEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { Device, Rack } from '@/model/types';
import { loadDocument } from '@/model/migrate';
import { diffDocuments } from '@/model/designDiff';
import { redactDocument } from '@/model/redact';
import { createDevice, createEmptyDocument, createRack } from '@/model/schema';
import { useProjectStore } from '@/store/projectStore';
import { buildNetworkDoc, networkDocToMarkdown } from '@/io/export/networkDoc';
import { bracketReach, cabinetSize, deviceRect, frameHeight, rackLifts, rowLayout, stepUp, U_PX, uAtY, uToY } from './rackLayout';
import { bracketView, hangs, hangsBelow } from './bracketArt';
import { buildRackRowSvg, buildRackSvg } from './buildRackSvg';
import { planRooms } from './rack3dRoom';
import { rackInsights } from './rackInsights';
import { rackBudget } from './rackBudget';
import { buildRackProject } from './rackProject';
import { templateById } from './rackTemplates';
import { rackFieldsFromPreset, rackPresetById } from './rackTypes';
import { buildOf, facing, whereItIs, isBracket, isOnWall, isShutBehind, noRoomText, planRebuild, rackBuild, showsRear } from './wall';

const MM = U_PX / 44.45;
const bracket = (units = 4, more: Partial<Rack> = {}): Rack =>
  ({ id: 'b', name: 'Hall', ...rackFieldsFromPreset(rackPresetById(`bracket-${units}u`)!), ...more });
const dev = (id: string, ru: number, more: Partial<Device> = {}): Device =>
  createDevice('switch', 0, 0, 'l', { id, name: id, rackId: 'b', ru, ruSpan: 1, ...more });

describe('a vertical wall bracket', () => {
  it('is a wall rack of its own kind, 1U to 6U, open at its back', () => {
    for (const u of [1, 2, 3, 4, 5, 6]) {
      const b = bracket(u);
      expect([b.ruHeight, isBracket(b), isOnWall(b), isShutBehind(b), buildOf(b), rackBuild(b)]).toEqual([u, true, true, false, 'bracket', 'Vertical bracket']);
    }
    expect(showsRear(bracket(), [])).toBe(true);
    expect(isBracket({ postType: 'wall', presetId: 'wall-6u' })).toBe(false);
  });

  it('counts its units outwards from the wall, which is at the top of the drawing', () => {
    const b = bracket(4);
    expect([uToY(b, 1, 1), uToY(b, 4, 1), uToY(b, 2, 2)]).toEqual([0, 3 * U_PX, U_PX]);
    for (let u = 1; u <= 4; u++) expect(uAtY(b, uToY(b, u, 1) + 5)).toBe(u);
    expect([uAtY(b, -50), uAtY(b, 999)]).toEqual([1, 4]);
    expect(stepUp(b)).toBe(-1);
    // Every other rack is as it was.
    const r = { ...b, presetId: 'wall-4u' };
    expect([uToY(r, 1, 1), uAtY(r, 5), stepUp(r)]).toEqual([3 * U_PX, 4, 1]);
    expect(deviceRect(b, dev('x', 1)).y).toBe(0);
  });

  it('is drawn to scale: as deep as its units, and as long as it is', () => {
    const b = bracket(4, { depthMm: 600 });
    expect(bracketReach(b)).toBeCloseTo(600 * MM);
    expect(cabinetSize(b).height).toBeCloseTo(frameHeight(b) + 600 * MM);
    // The faces are a metre and a half up, beside a floor rack that stands on the floor.
    const floor = createRack('F', 42, { postType: 'four-post' });
    const { placements, height } = rowLayout([floor, b]);
    const p = placements[1]!;
    expect(height - (p.y + frameHeight(b))).toBeCloseTo(1500 * MM);
    expect(height - placements[0]!.y - placements[0]!.size.height).toBe(0);
    // With brackets only, bare wall is left out, and gear that is longer still has room.
    expect(rackLifts([b])).toMatchObject({ cut: true, lifts: [330] });
  });

  it('hangs gear as far down as it is deep, and says when that is not known', () => {
    const b = bracket(4);
    expect(hangs(b, dev('a', 1, { depthMm: 700 }))).toEqual({ px: 700 * MM, known: true });
    expect(hangs(b, dev('a', 1))).toEqual({ px: bracketReach(b), known: false });
    expect(hangsBelow(b, [dev('a', 1, { depthMm: 700 }), dev('c', 2)])).toBeCloseTo(200 * MM);
    const svg = buildRackSvg(b, [dev('long', 1, { depthMm: 700 }), dev('guess', 2)], [], { background: '#ffffff' });
    const body = (id: string) => new RegExp(`<rect data-hangs="${id}"[^>]*>`).exec(svg)![0];
    expect(body('long')).toContain(`height="${Number((700 * MM - 5).toFixed(1))}"`);
    expect(body('long')).not.toContain('dasharray');
    expect(body('guess')).toContain('dasharray');
    // The one at the wall first, so what hangs in front of it covers it.
    expect(svg.indexOf('data-hangs="long"')).toBeLessThan(svg.indexOf('data-hangs="guess"'));
  });

  it('says what it is in drawings, lists and the documentation', () => {
    const b = bracket(4);
    const svg = buildRackRowSvg([b], [], [], { background: '#ffffff' });
    expect(svg).toContain('Hall · 4U · vertical bracket · from above');
    expect(svg).toContain('data-bracket-wall');
    expect(buildRackRowSvg([b], [], [], { side: 'rear' })).toContain('vertical bracket · from below');
    const doc = { ...createEmptyDocument('2026-01-01T00:00:00.000Z'), racks: [b], devices: [dev('inner', 1), dev('outer', 4)] };
    const md = networkDocToMarkdown(buildNetworkDoc({ doc, date: '2026-01-01' }));
    expect(md).toContain('4 U, 2 U in use, vertical bracket on the wall.');
    expect(md).toMatch(/\| 1 \| inner[^\n]*\n\| 4 \| outer/);
  });

  it('lies on its back in 3D: ports up, U1 at the wall', () => {
    const b = bracket(4);
    const [s] = planRooms([b], []).spots;
    const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(s!.frame);
    const up = new THREE.Vector3(0, 0, 1).transformDirection(s!.frame);
    expect(up.y).toBeCloseTo(1);
    // The top row of the drawing is U1: the furthest from whoever looks at the wall.
    expect(at(0, 4 * U_PX, 0).z).toBeLessThan(at(0, 0, 0).z);
    expect(at(0, 0, s!.faceZ).y).toBeCloseTo(1500 * MM);
    expect(at(0, 0, s!.faceZ).y - at(0, 0, -s!.faceZ).y).toBeCloseTo(bracketReach(b));
    expect(at(1, 0, 0).x).toBeGreaterThan(at(0, 0, 0).x); // not mirrored
  });

  it('is judged by its length, its weight and its one pair of rails', () => {
    const titles = (devices: Device[], more: Partial<Rack> = {}) =>
      rackInsights({ racks: [bracket(4, more)], devices, cables: [] }).map((i) => `${i.title}: ${i.detail}`).join('\n');
    expect(titles([dev('a', 1, { depthMm: 700, weightKg: 9 })])).toMatch(/Gear longer than the bracket: Hall: 1 unit reaches further along the wall than its 500 mm/);
    expect(titles([dev('a', 1, { depthMm: 300, weightKg: 9 })])).not.toMatch(/longer than the bracket/);
    expect(titles([dev('a', 1, { weightKg: 9 })])).toMatch(/What the wall can hold is not known.*bracket’s maker/);
    expect(titles([dev('a', 1, { weightKg: 30 })], { maxWeightKg: 20 })).toContain('Gear too heavy for the wall bracket');
    expect(titles([dev('a', 1, { side: 'rear' })])).toContain('Gear a bracket has no place for');
    expect(titles([dev('a', 1, { weightKg: 9 })])).not.toMatch(/no place for|behind a wall/);
    expect(rackBudget(bracket(4), [dev('a', 1, { watts: 40 }), dev('c', 3)])).toMatchObject({ usedU: 2, freeU: 2, watts: 40 });
  });
});

describe('the way its ports point', () => {
  const art = (portsFace: Rack['portsFace'], devices: Device[], more: Partial<Rack> = {}) => {
    const svg = buildRackSvg(bracket(4, { portsFace, ...more }), devices, [], { background: '#ffffff' });
    const box = (id: string) => {
      const m = new RegExp(`<rect data-hangs="${id}" x="([-\\d.]+)" y="([-\\d.]+)" width="([-\\d.]+)" height="([-\\d.]+)"`).exec(svg)!.slice(1).map(Number);
      return { x: m[0]!, y: m[1]!, w: m[2]!, h: m[3]! };
    };
    return { svg, box };
  };
  const two = [dev('deep', 1, { depthMm: 400 }), dev('flat', 2, { depthMm: 100 })];

  it('is up unless the file says otherwise, and says so in words', () => {
    expect([facing(bracket()), facing(bracket(4, { portsFace: 'left' })), facing({ portsFace: 'sideways' as never })]).toEqual(['up', 'left', 'up']);
    expect(whereItIs(bracket())).toBe('vertical bracket on the wall');
    expect(whereItIs(bracket(4, { portsFace: 'right' }))).toBe('vertical bracket on the wall, ports to the right');
    expect(whereItIs({ postType: 'wall', presetId: 'wall-6u', portsFace: 'left' })).toBe('on the wall');
    expect((['up', 'down', 'left', 'right'] as const).map((f) => bracketView({ portsFace: f === 'up' ? undefined : f }, 'front'))).toEqual(['From above', 'From below', 'From the left', 'From the right']);
  });

  it('ports down: the gear stands on one line at the bottom and reaches up', () => {
    const { box, svg } = art('down', two);
    expect(box('deep').y + box('deep').h).toBeCloseTo(box('flat').y + box('flat').h, 0);
    expect(box('deep').h).toBeCloseTo(400 * MM - 5, 0);
    expect(svg).toContain('data-ports-face="down"');
  });

  it('ports to the side: the gear lies on its side, its ports in line there', () => {
    const [left, right] = [art('left', two), art('right', two)];
    expect(left.box('deep').x).toBeCloseTo(left.box('flat').x, 0);
    expect(right.box('deep').x + right.box('deep').w).toBeCloseTo(right.box('flat').x + right.box('flat').w, 0);
    for (const a of [left, right]) expect(a.box('deep').h).toBeGreaterThan(a.box('deep').w); // 19 inches up the wall
    // As high as the gear is wide, whatever the length of the bracket.
    expect(cabinetSize(bracket(4, { portsFace: 'left', depthMm: 300 })).height).toBe(cabinetSize(bracket(4, { portsFace: 'left' })).height);
  });

  it('cuts what is longer than the drawing, and stays on it', () => {
    for (const way of ['down', 'left', 'right'] as const) {
      const { box } = art(way, [dev('long', 1, { depthMm: 1500 })], { depthMm: 1200 });
      const size = cabinetSize(bracket(4, { portsFace: way, depthMm: 1200 }));
      const b = box('long');
      const all = rowLayout([bracket(4, { portsFace: way, depthMm: 1200 })]).placements[0]!;
      expect(b.w).toBeLessThanOrEqual(all.size.width);
      expect(b.h).toBeLessThanOrEqual(size.height);
    }
  });

  it('is the same in 3D: the ports look there, U1 is at the wall, nothing is mirrored', () => {
    const want = { up: [0, 1, 0], down: [0, -1, 0], left: [-1, 0, 0], right: [1, 0, 0] } as const;
    for (const way of ['up', 'down', 'left', 'right'] as const) {
      const [s] = planRooms([bracket(4, way === 'up' ? {} : { portsFace: way })], []).spots;
      const ports = new THREE.Vector3(0, 0, 1).transformDirection(s!.frame);
      expect(ports.toArray().map((v) => Math.round(v) + 0), way).toEqual([...want[way]]);
      const at = (y: number) => new THREE.Vector3(0, y, 0).applyMatrix4(s!.frame).z;
      expect(at(4 * U_PX)).toBeLessThan(at(0));
      expect(s!.frame.determinant()).toBeCloseTo(1);
      expect(s!.base).toBeGreaterThan(100);
    }
  });

  it('is kept in files and safe copies, compared, and gone with the bracket', () => {
    const doc = { ...createEmptyDocument('2026-01-01T00:00:00.000Z'), racks: [bracket(3, { portsFace: 'left' })] };
    const back = loadDocument(JSON.stringify(doc));
    expect(back.ok && back.doc.racks[0]!.portsFace).toBe('left');
    expect(back.ok && back.doc.schemaVersion).toBe(8);
    expect(redactDocument(doc, { hideHardware: true }, '2026-01-01T00:00:00.000Z').doc.racks[0]!.portsFace).toBe('left');
    const { after } = planRebuild(doc.racks[0]!, [], { wall: true, build: 'closed' });
    expect('portsFace' in after && after.portsFace === undefined).toBe(true);
    const up = { ...doc, racks: [bracket(3)] };
    expect(diffDocuments(up, doc).entries.flatMap((e) => e.fields).map((f) => f.label)).toEqual(['Ports face']);
  });
});

describe('going to a bracket and back', () => {
  const cabinet = (h: number, more: Partial<Rack> = {}) => createRack('Hall', h, { id: 'b', postType: 'wall', presetId: `wall-${h}u`, depthMm: 400, ...more });
  const to = { wall: true, build: 'bracket' } as const;

  it('keeps gear where it is when it fits, and moves what is above the sixth unit', () => {
    expect(planRebuild(cabinet(4), [dev('a', 4)], to)).toMatchObject({ after: { presetId: 'bracket-4u', ruHeight: 4, depthMm: 400 }, moves: [], left: [] });
    const plan = planRebuild(cabinet(12), [dev('low', 6), dev('high', 12), dev('two', 10, { ruSpan: 2 })], to);
    expect(plan.after.ruHeight).toBe(6);
    expect(plan.left).toEqual([]);
    expect(plan.moves.map((m) => [m.device.id, m.ru])).toEqual([['two', 4], ['high', 3]]);
  });

  it('says what has no room, by name', () => {
    const full = Array.from({ length: 8 }, (_, i) => dev(`sw-${i + 1}`, i + 1));
    const { left } = planRebuild(cabinet(12), full, to);
    expect(left.map((d) => d.id)).toEqual(['sw-7', 'sw-8']);
    expect(noRoomText(left)).toBe('A vertical bracket has 6U at most. There is no room for sw-7 and sw-8. Move them to another rack first.');
    expect(noRoomText(full.slice(0, 5))).toContain('sw-1, sw-2, sw-3 and 2 more');
  });

  describe('in the project', () => {
    const s = () => useProjectStore.getState();
    beforeEach(() => s().newProject('2026-01-01T00:00:00.000Z'));
    const load = (rack: Rack, devices: Device[]) => {
      const doc = createEmptyDocument('2026-01-01T00:00:00.000Z');
      s().loadDoc({ ...doc, racks: [rack], devices: devices.map((d) => ({ ...d, layerId: doc.layers[0]!.id })) });
    };
    const where = () => s().devicesAll().map((d) => [d.id, d.ru]);

    it('is one step to undo, and nothing changes when something has no room', () => {
      load(cabinet(12), [dev('a', 2), dev('z', 12)]);
      const before = JSON.stringify([s().racksAll(), where()]);
      expect(s().rebuildRack('b', to).moves).toHaveLength(1);
      expect(isBracket(s().racksAll()[0]!)).toBe(true);
      expect(where()).toEqual([['a', 2], ['z', 6]]);
      s().undo();
      expect(JSON.stringify([s().racksAll(), where()])).toBe(before);
      load(cabinet(12), Array.from({ length: 8 }, (_, i) => dev(`d${i}`, i + 1)));
      expect(s().rebuildRack('b', to).left).toHaveLength(2);
      expect(isBracket(s().racksAll()[0]!)).toBe(false);
    });

    it('goes back to a cabinet or to the floor with its gear', () => {
      load(bracket(4), [dev('a', 1), dev('z', 4)]);
      s().rebuildRack('b', { wall: true, build: 'closed' });
      expect(s().racksAll()[0]).toMatchObject({ postType: 'wall', presetId: 'wall-4u', ruHeight: 4 });
      s().rebuildRack('b', { wall: false, build: 'closed' });
      expect(s().racksAll()[0]).toMatchObject({ postType: 'four-post', ruHeight: 4 });
      expect(where()).toEqual([['a', 1], ['z', 4]]);
    });

    it('never gets more than six units, except from a file', () => {
      load(bracket(4), []);
      s().updateRack('b', {}, { ruHeight: 40 });
      expect(s().racksAll()[0]!.ruHeight).toBe(6);
      load(bracket(4, { ruHeight: 9 }), []);
      s().updateRack('b', {}, { ruHeight: 40 });
      expect(s().racksAll()[0]!.ruHeight).toBe(9);
    });
  });
});

describe('in files', () => {
  it('is a wall rack to versions that do not know it, and loses nothing on the way', () => {
    const doc = buildRackProject({ template: templateById('home-bracket-4u')! }, '2026-01-01T00:00:00.000Z');
    expect(doc.schemaVersion).toBe(8);
    expect(doc.racks[0]).toMatchObject({ postType: 'wall', presetId: 'bracket-4u', ruHeight: 4 });
    expect(doc.rackCables!.length).toBe(12);
    const back = loadDocument(JSON.stringify(doc));
    expect(back.ok && back.doc.racks).toEqual(doc.racks);
  });

  it('stays a bracket in a safe copy, where a made-up preset does not go along', () => {
    const doc = { ...createEmptyDocument('2026-01-01T00:00:00.000Z'), racks: [bracket(3), createRack('x', 9, { postType: 'wall', presetId: 'secret-place' })] };
    const safe = redactDocument(doc, { hideHardware: true }, '2026-01-01T00:00:00.000Z').doc;
    expect(safe.racks.map((r) => r.presetId)).toEqual(['bracket-3u', undefined]);
  });
});
