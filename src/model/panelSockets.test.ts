/** Joined front and rear ports are one socket: for the checks, the drawing and the cabling. */
import { beforeEach, describe, expect, it } from 'vitest';
import { deviceSockets, devicePortLayout } from '@/rack/portLayouts';
import { fitCheck, followingPairs, snapPort, usedPorts } from '@/rack/portSnap';
import { RACK_DEVICE_PRESETS } from '@/rack/rackDevicePresets';
import { RACK_TEMPLATES } from '@/rack/rackTemplates';
import { useProjectStore } from '@/store/projectStore';
import { patchPanelOverCapacity } from './panelDensity';
import { createDevice, createInterface } from './schema';
import { validate } from './validate';

const s = () => useProjectStore.getState();
const PANEL = { x: 0, y: 0, w: 580, h: 30 };
const make = (key: string) => {
  const p = RACK_DEVICE_PRESETS.find((x) => x.key === key)!;
  return createDevice(p.type, 0, 0, 'L', {
    name: p.label,
    ruSpan: p.span,
    interfaces: Array.from({ length: p.ports }, (_, i) => createInterface(p.portName(i))),
  });
};
/** The same gear, in the store, with its fronts joined to rears. */
function joined(key: string) {
  const d = make(key);
  s().importObjects([d], []);
  const id = s().devicesAll()[0]!.id;
  s().pairPassThrough(id);
  return s().getDevice(id)!;
}
beforeEach(() => s().newProject('2026-01-01T00:00:00.000Z'));

describe('ready-made gear', () => {
  it('raises no finding of its own, plain or with its ports joined', () => {
    for (const p of RACK_DEVICE_PRESETS) {
      expect(validate({ devices: [make(p.key)], links: [] }), p.label).toEqual([]);
      s().newProject('2026-01-01T00:00:00.000Z');
      expect(validate({ devices: [joined(p.key)], links: [] }), `${p.label}, joined`).toEqual([]);
    }
    for (const t of RACK_TEMPLATES) {
      s().newProject('2026-01-01T00:00:00.000Z');
      s().applyRackTemplate(t);
      for (const d of s().devicesAll()) s().pairPassThrough(d.id);
      s().runValidation();
      expect(s().issues.map((i) => i.message), t.label).toEqual([]);
    }
  });

  it('the finding names a height that ends it', () => {
    const d = { ...make('patch-48'), interfaces: Array.from({ length: 96 }, (_, i) => createInterface(`${i + 1}`)) };
    const [issue] = validate({ devices: [d], links: [] });
    const needs = Number(/needs (\d+)U/.exec(issue!.message)![1]);
    expect(patchPanelOverCapacity(96, needs)).toBe(false);
    expect(patchPanelOverCapacity(96, needs - 1)).toBe(true);
  });
});

describe('a joined panel', () => {
  it('is drawn with as many sockets as before, and a rear port sits behind its front one', () => {
    const d = joined('patch-24');
    expect(d.interfaces).toHaveLength(48);
    expect(deviceSockets(d, PANEL).map(({ x, y, w, h }) => [x, y, w, h])).toEqual(
      devicePortLayout(make('patch-24'), PANEL).map(({ x, y, w, h }) => [x, y, w, h]),
    );
    const at = new Map(devicePortLayout(d, PANEL).map((r) => [r.ifaceId, r]));
    expect(at.size).toBe(48);
    for (const i of d.interfaces!.filter((x) => x.side === 'rear')) {
      const [rear, front] = [at.get(i.id)!, at.get(i.throughTo!)!];
      expect([rear.x, rear.y]).toEqual([front.x, front.y]);
    }
  });

  it('a run of cables stays on its face', () => {
    const d = joined('patch-24');
    const sw = make('sw-48');
    const pair = { a: { deviceId: d.id, ifaceId: d.interfaces![0]!.id }, b: { deviceId: sw.id, ifaceId: sw.interfaces![0]!.id } };
    expect(followingPairs(d, sw, pair, new Map())).toHaveLength(23);
  });

  it('a second cable on a taken socket goes to the back of it', () => {
    const d = joined('patch-24');
    const sw = make('sw-8');
    const ports = devicePortLayout(d, PANEL).map((r) => ({ ...r, deviceId: d.id }));
    const [front, rear] = [ports[0]!, ports.find((p) => p.ifaceId === d.interfaces![0]!.throughTo)!];
    const source = { deviceId: sw.id, ifaceId: sw.interfaces![0]!.id, x: 900, y: 900, w: 1, h: 1 };
    const scene = (cables: never[]) => ({ ports, boxes: [], used: usedPorts(cables), power: new Set<string>(), misfit: fitCheck([d, sw]) });
    const cable = (a: typeof front) => ({ id: a.ifaceId, aEnd: a, bEnd: { deviceId: 'x', ifaceId: 'x' }, color: '#000' }) as never;
    const aim = (cables: never[]) => snapPort(scene(cables), source, front.x + 2, front.y + 2, 26);
    expect(aim([])).toMatchObject({ port: { ifaceId: front.ifaceId }, free: true });
    expect(aim([cable(front)])).toMatchObject({ port: { ifaceId: rear.ifaceId }, free: true });
    expect(aim([cable(front), cable(rear)])).toMatchObject({ free: false });
  });
});
