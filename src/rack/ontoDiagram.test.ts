import { beforeEach, describe, expect, it } from 'vitest';
import { useProjectStore } from '@/store/projectStore';
import { buildDiagramSvg } from '@/io/export/diagram';
import { isParked } from '@/model/parked';
import { waitingGear } from './ontoDiagram';

const s = () => useProjectStore.getState();
const named = (n: string) => s().devicesAll().find((d) => d.name === n)!;
let rack: string;

function mount(type: 'switch' | 'firewall' | 'patch-panel' | 'ups', name: string, ru: number) {
  const id = s().mountNewDevice(type, { name }, rack, { ru, ruSpan: 1, side: 'front', bay: 'full', mount: 'rack', depth: 'full' })!;
  if (type !== 'ups') s().updateDevice(id, {}, { interfaces: [0, 1].map((i) => ({ id: `${name}-${i}`, name: `Gi0/${i}`, speed: '10G' })) });
  return id;
}
const cable = (a: string, b: string) =>
  s().connectRackCable({ deviceId: named(a.slice(0, -2)).id, ifaceId: a }, { deviceId: named(b.slice(0, -2)).id, ifaceId: b }, '#2563eb');

beforeEach(() => {
  s().newProject('2026-01-01T00:00:00.000Z');
  rack = s().addRack('R1');
  mount('firewall', 'fw', 10);
  mount('switch', 'sw', 9);
  mount('patch-panel', 'pp', 8);
  mount('ups', 'ups', 1);
  s().endEdit();
});

describe('rack gear and the network diagram', () => {
  it('waits off the diagram: not in its size, its export or Select all', () => {
    expect(s().devicesAll().every(isParked)).toBe(true);
    expect(s().contentBounds()).toEqual({ x: 0, y: 0, width: 0, height: 0 });
    s().selectAll();
    expect(s().selection.size).toBe(0);
    const svg = buildDiagramSvg({ devices: s().devicesAll(), links: [], objects: [], projectName: '' }, { background: '#fff', includeLabels: true });
    expect(svg).not.toContain('>fw<');
  });

  it('is added in one undoable step, wired as it is cabled, power and panels left out', () => {
    cable('fw-0', 'sw-1');
    expect(waitingGear(s().devicesAll()).map((d) => d.name)).toEqual(['fw', 'sw']);
    expect(s().addRackGearToDiagram()).toBe(2);
    expect(s().linksAll()).toHaveLength(1);
    const l = s().linksAll()[0]!;
    expect([l.sourceInterface, l.targetInterface].sort()).toEqual(['Gi0/0', 'Gi0/1']);
    expect(l.bandwidth).toBe('10G');
    expect([isParked(named('fw')), isParked(named('ups')), isParked(named('pp'))]).toEqual([false, true, true]);
    expect(named('fw').rackId).toBe(rack); // still in its rack
    s().undo();
    expect(s().linksAll()).toHaveLength(0);
    expect(isParked(named('fw'))).toBe(true);
  });

  it('goes beside what is drawn, which does not move, and only new gear is connected', () => {
    const drawn = s().addDeviceAt('router', 400, 300);
    const before = { ...s().getDevice(drawn)! };
    s().addRackGearToDiagram();
    expect(s().getDevice(drawn)).toMatchObject({ x: before.x, y: before.y });
    expect(named('fw').x).toBeGreaterThan(before.x + before.width);
    cable('fw-0', 'sw-1');
    expect(s().addRackGearToDiagram()).toBe(0);
    expect(s().linksAll()).toHaveLength(0);
  });

  it('Select all leaves what is on a hidden layer', () => {
    const id = s().addDeviceAt('router', 0, 0);
    const layer = s().getDevice(id)!.layerId;
    s().selectAll();
    expect([...s().selection]).toEqual([id]);
    s().setLayerVisible(layer, false);
    s().selectAll();
    expect(s().selection.size).toBe(0);
  });
});
