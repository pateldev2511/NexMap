/** Joining two ports with something in between: what is added, how it is undone, and what is remembered. */
import { beforeEach, describe, expect, it } from 'vitest';
import { answer, type Way } from '@/model/between';
import { endAt } from '@/model/portFit';
import { createDevice, createInterface, createLink } from '@/model/schema';
import type { DeviceType } from '@/model/types';
import { bomExtras } from '@/rack/rackBom';
import { analyzeCabling } from '@/rack/rackHealth';
import { useProjectStore } from './projectStore';

const s = () => useProjectStore.getState();
let rack = '';
beforeEach(() => {
  s().newProject('2026-01-01T00:00:00.000Z');
  rack = s().addRack('A');
});
function gear(type: DeviceType, name: string, ru: number, kinds: string[]) {
  const d = createDevice(type, 0, 0, s().defaultLayerId(), { name, rackId: rack, ru, ruSpan: 1, interfaces: kinds.map((kind, i) => createInterface(`p${i + 1}`, { kind })) });
  s().importObjects([d], []);
  return (i: number) => ({ deviceId: d.id, ifaceId: d.interfaces![i]!.id });
}
const way = (a: ReturnType<ReturnType<typeof gear>>, b: typeof a, key: string): { way: Way } => {
  const at = (e: typeof a) => endAt((id) => s().getDevice(id), e)!;
  const found = answer(at(a), at(b));
  if (found.is !== 'between') throw new Error(found.is);
  return { way: found.ways.find((w) => w.key === key)! };
};
const module = (e: { deviceId: string; ifaceId: string }) => s().getDevice(e.deviceId)!.interfaces!.find((i) => i.id === e.ifaceId)!.module;
const issues = () => analyzeCabling(s().devicesAll(), s().rackCablesAll()).issues.map((i) => i.code).filter((c) => c !== 'rack-spof');

it('a pair that needs something is refused until somebody says what', () => {
  const [sw, srv] = [gear('switch', 'sw', 10, ['SFP+']), gear('server', 'srv', 5, ['RJ45'])];
  expect(s().connectRackCable(sw(0), srv(0), null)).toBeNull();
  expect(s().joinRefusal()).toContain('An SFP port is empty until a module is in it');
  const id = s().connectRackCable(sw(0), srv(0), null, undefined, undefined, way(sw(0), srv(0), 'copper-10g'));
  expect(id).toBeTruthy();
  expect(module(sw(0))).toBe('10gbase-t');
  expect(issues()).toEqual([]);
  expect(bomExtras(s().devicesAll(), s().rackCablesAll())).toEqual([{ qty: 1, name: 'Cat 6A', type: 'Cable' }, { qty: 1, name: 'SFP+ copper module, 10G (10GBASE-T)', type: 'Module' }]);
  s().undo(); // the cable and its module are one step
  expect([s().rackCablesAll().length, module(sw(0))]).toEqual([0, undefined]);
});

it('a converter is a small device with two ports and a supply, in the same rack', () => {
  const [sw, panel] = [gear('switch', 'sw', 10, ['RJ45']), gear('patch-panel', 'fibre', 12, ['LC single-mode'])];
  const before = s().devicesAll().length;
  s().connectRackCable(sw(0), panel(0), null, 'P-1', 6, way(sw(0), panel(0), 'converter'));
  const box = s().devicesAll().find((d) => d.name === 'Media converter')!;
  expect(box).toMatchObject({ rackId: rack, ru: 9, bay: 'left', topologyRole: 'physical-only' });
  expect(box.interfaces!.map((i) => i.kind)).toEqual(['RJ45', 'LC single-mode', 'C14']);
  expect(box.parts!.map((p) => p.kind)).toEqual(['ports', 'supply']);
  expect(s().rackCablesAll().map((c) => c.label)).toEqual(['P-1', 'P-1']);
  expect(issues()).toEqual([]);
  s().undo();
  expect(s().devicesAll()).toHaveLength(before);
});

it('says so when there is no room for the converter', () => {
  s().updateRack(rack, { ruHeight: 42 }, { ruHeight: 2 });
  const [sw, srv] = [gear('switch', 'sw', 1, ['RJ45']), gear('server', 'srv', 2, ['LC'])];
  expect(s().connectRackCable(sw(0), srv(0), null, undefined, undefined, way(sw(0), srv(0), 'converter'))).toBeNull();
  expect(s().joinRefusal()).toContain('no free U in A');
});

it('a breakout cable takes four legs, and asks once', () => {
  const [spine, srv] = [gear('switch', 'spine', 10, ['QSFP28']), gear('server', 'srv', 5, Array(5).fill('SFP28') as string[])];
  s().connectRackCable(spine(0), srv(0), null, undefined, undefined, way(spine(0), srv(0), 'breakout'));
  for (const i of [1, 2, 3]) expect(s().connectRackCable(spine(0), srv(i), null), `leg ${i + 1}`).toBeTruthy();
  expect(s().connectRackCable(spine(0), srv(4), null)).toBeNull();
  expect(s().rackCablesAll().every((c) => c.kind === 'breakout')).toBe(true);
  expect(bomExtras(s().devicesAll(), s().rackCablesAll())).toEqual([{ qty: 1, name: 'Breakout cable, QSFP28 to SFP28', type: 'Cable' }]);
  expect(issues()).toEqual([]);
});

it('two cages are joined with a DAC, and can become fibre later', () => {
  const [a, b] = [gear('switch', 'a', 10, ['SFP+']), gear('switch', 'b', 5, ['SFP+'])];
  const id = s().connectRackCable(a(0), b(0), null)!;
  expect(s().getRackCable(id)).not.toHaveProperty('kind'); // worked out, so not written down
  expect(s().settleRackCable(id, way(a(0), b(0), 'optics-single'))).toBeNull();
  expect([module(a(0)), module(b(0))]).toEqual(['10gbase-lr', '10gbase-lr']);
  expect(s().rackCablesAll()).toHaveLength(1);
  s().undo();
  expect(module(a(0))).toBeUndefined();
});

it('joined as it is: kept, marked and noted', () => {
  const [sw, srv] = [gear('switch', 'sw', 10, ['SFP+']), gear('server', 'srv', 5, ['RJ45'])];
  const id = s().connectRackCable(sw(0), srv(0), null, undefined, undefined, { asIs: true })!;
  expect(s().getRackCable(id)!.asIs).toBe(true);
  expect(issues()).toEqual(['rack-port-as-is']);
  s().runValidation();
  expect(s().issues.find((i) => i.code === 'port-as-is')).toMatchObject({ severity: 'info', fixes: { cableId: id } });
  s().settleRackCable(id, way(sw(0), srv(0), 'copper-1g'));
  expect(s().getRackCable(id)!.asIs).toBeUndefined();
  expect(issues()).toEqual([]);
});

it('an answer is remembered in the design, saved with it, and taken back', () => {
  const [sw, srv] = [gear('switch', 'sw', 10, ['SFP+', 'SFP+', 'SFP+']), gear('server', 'srv', 5, ['RJ45', 'RJ45', 'RJ45'])];
  expect(s().getDocument()).not.toHaveProperty('joinChoices');
  s().rememberJoin('cage-jack', 'copper-1g');
  expect(s().connectRackCable(sw(0), srv(0), null)).toBeTruthy();
  expect(module(sw(0))).toBe('1000base-t');
  const doc = s().getDocument();
  expect(doc.joinChoices).toEqual({ 'cage-jack': 'copper-1g' });
  s().loadDoc(JSON.parse(JSON.stringify(doc)));
  expect(s().connectRackCable(sw(1), srv(1), null)).toBeTruthy();
  s().rememberJoin('cage-jack', null);
  expect(s().getDocument()).not.toHaveProperty('joinChoices');
  expect(s().connectRackCable(sw(2), srv(2), null)).toBeNull();
  s().undo();
  expect(s().joinChoices()).toEqual({ 'cage-jack': 'copper-1g' });
});

it('many cables take one answer, as one step', () => {
  const n = 12;
  const [sw, srv] = [gear('switch', 'sw', 10, Array(n).fill('SFP+') as string[]), gear('server', 'srv', 5, Array(n).fill('RJ45') as string[])];
  const runs = Array.from({ length: n }, (_, i) => ({ aEnd: sw(i), bEnd: srv(i), color: null }));
  expect(s().connectRackCables(runs)).toBe(0);
  expect(s().connectRackCables(runs, (f) => ({ way: f.ways[0]! }))).toBe(n);
  expect(s().getDevice(sw(0).deviceId)!.interfaces!.every((i) => i.module === '10gbase-t')).toBe(true);
  s().undo();
  expect(s().getDevice(sw(0).deviceId)!.interfaces!.some((i) => i.module)).toBe(false);
  s().redo();
  expect(s().getDevice(sw(0).deviceId)!.interfaces!.filter((i) => i.module)).toHaveLength(n);
});

it('a connection on the diagram is put right with modules or a converter', () => {
  const [sw, srv] = [gear('switch', 'sw', 10, ['SFP+']), gear('server', 'srv', 5, ['RJ45'])];
  const link = createLink(sw(0).deviceId, srv(0).deviceId, s().defaultLayerId(), { sourceIfaceId: sw(0).ifaceId, targetIfaceId: srv(0).ifaceId });
  s().importObjects([], [link]);
  s().runValidation();
  expect(s().issues.find((i) => i.code === 'port-between')).toMatchObject({ severity: 'info', fixes: { linkId: link.id } });
  expect(s().settleLink(link.id, way(sw(0), srv(0), 'converter'))).toBeNull();
  expect(s().linksAll()).toHaveLength(2);
  expect(s().devicesAll().some((d) => d.name === 'Media converter' && !d.rackId)).toBe(true);
  expect(s().issues.filter((i) => i.code === 'port-between')).toEqual([]);
  s().undo();
  expect(s().linksAll()).toHaveLength(1);
});

describe('building a device', () => {
  it('takes cables and connections of ports that go, and renames those that stay', () => {
    const [a, b] = [gear('switch', 'a', 10, ['RJ45', 'RJ45']), gear('switch', 'b', 5, ['RJ45', 'RJ45'])];
    s().connectRackCable(a(0), b(0), null);
    s().connectRackCable(a(1), b(1), null);
    const link = createLink(a(1).deviceId, b(1).deviceId, s().defaultLayerId(), { sourceIfaceId: a(1).ifaceId, sourceInterface: 'p2' });
    s().importObjects([], [link]);
    const d = s().getDevice(a(0).deviceId)!;
    s().buildDevice(d.id, { interfaces: [{ ...d.interfaces![1]!, name: 'uplink' }] }, 'test');
    expect(s().rackCablesAll()).toHaveLength(1);
    expect(s().getLink(link.id)!.sourceInterface).toBe('uplink');
    s().undo();
    expect([s().rackCablesAll().length, s().getLink(link.id)!.sourceInterface]).toEqual([2, 'p2']);
  });
  it('writes nothing about parts into a design that has none', () => {
    gear('switch', 'a', 10, ['RJ45']);
    const text = JSON.stringify(s().getDocument());
    for (const word of ['parts', 'partId', 'module', 'joinChoices', 'portLayouts', 'asIs', 'redundancy']) expect(text).not.toContain(`"${word}"`);
  });
});
