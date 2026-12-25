/**
 * The magnet decides what gets cabled, so its rules are pinned here rather than through
 * jsdom gestures (which can't do pointer capture or layout). Real drags: e2e/cabling-feel.
 */
import { describe, expect, it } from 'vitest';
import type { Device, DeviceType, RackCable } from '@/model/types';
import type { PortTarget } from './portHit';
import {
  betweenCheck,
  fitCheck,
  followingPairs,
  portKey,
  powerPortKeys,
  resolveGrip,
  snapPort,
  usedPorts,
  type DeviceBox,
} from './portSnap';

const N = 4;
/** Devices are 200×20 strips stacked every 30px, with four 10×10 jacks from x=100. */
const portsOf = (id: string, row: number): PortTarget[] =>
  Array.from({ length: N }, (_, i) => ({
    deviceId: id, ifaceId: `${id}${i + 1}`, x: 100 + i * 20, y: row * 30 + 5, w: 10, h: 10,
  }));
const boxOf = (id: string, row: number): DeviceBox => ({ id, box: { x: 0, y: row * 30, w: 200, h: 20 } });
const cable = (id: string, a: string, b: string): RackCable => ({
  id, color: '#fff',
  aEnd: { deviceId: a[0]!, ifaceId: a },
  bEnd: { deviceId: b[0]!, ifaceId: b },
});
const device = (id: string, type: DeviceType = 'switch', n = N): Device => ({
  id, kind: 'device', type, name: id, x: 0, y: 0, width: 1, height: 1, layerId: 'L',
  interfaces: Array.from({ length: n }, (_, i) => ({ id: `${id}${i + 1}`, name: `${i + 1}` })),
});
const scene = (cables: RackCable[] = [], devices = [device('a'), device('b')]) => ({
  ports: [...portsOf('a', 0), ...portsOf('b', 1)],
  boxes: [boxOf('a', 0), boxOf('b', 1)],
  used: usedPorts(cables),
  power: powerPortKeys(devices),
  misfit: fitCheck(devices),
  between: betweenCheck(devices),
  cables,
});
const src = portsOf('a', 0)[0]!;
const REACH = 26;

describe('snapPort', () => {
  it('takes the exact jack under the pointer', () => {
    expect(snapPort(scene(), src, 145, 40, REACH)).toMatchObject({ port: { ifaceId: 'b3' }, free: true });
  });

  it('reports a taken jack as taken instead of quietly choosing another', () => {
    const s = scene([cable('c', 'b3', 'a4')]);
    expect(snapPort(s, src, 145, 40, REACH)).toMatchObject({ port: { ifaceId: 'b3' }, free: false });
  });

  it('over a device body, takes its first free port in order', () => {
    expect(snapPort(scene(), src, 20, 40, REACH)?.port.ifaceId).toBe('b1');
    expect(snapPort(scene([cable('c', 'b1', 'a4')]), src, 190, 40, REACH)?.port.ifaceId).toBe('b2');
  });

  it('over a full device, says it is full', () => {
    const full = ['b1', 'b2', 'b3', 'b4'].map((p, i) => cable(p, p, `x${i}`));
    expect(snapPort(scene(full), src, 20, 40, REACH)?.free).toBe(false);
  });

  it('pulls in from open space only within reach', () => {
    expect(snapPort(scene(), src, 105, 60, REACH)?.port.ifaceId).toBe('b1');
    expect(snapPort(scene(), src, 105, 120, REACH)).toBeNull();
  });

  it('never snaps back onto the source device unless a jack is hit exactly', () => {
    expect(snapPort(scene(), src, 20, 10, REACH)).toBeNull(); // body
    expect(snapPort(scene(), src, 105, 10, REACH)).toBeNull(); // the source jack itself
    expect(snapPort(scene(), src, 125, 10, REACH)?.port.ifaceId).toBe('a2'); // deliberate loop
  });

  it('refuses a mains outlet for a data cable, and says why', () => {
    const s = scene([], [device('a'), device('b', 'ups')]);
    for (const x of [20, 145]) {
      const snap = snapPort(s, src, x, 40, REACH);
      expect(snap?.free).toBe(false);
      expect(snap?.why).toContain('is a power outlet');
    }
    expect(snapPort(s, src, 105, 60, REACH)).toBeNull(); // the magnet leaves it alone
  });

  it('over a device body, takes the first port that fits', () => {
    const b = device('b');
    b.interfaces![0]!.name = 'PSU-A';
    b.interfaces![1]!.kind = 'LC';
    const a = device('a');
    a.interfaces![0]!.kind = 'RJ45';
    expect(snapPort(scene([], [a, b]), src, 20, 40, REACH)).toMatchObject({ port: { ifaceId: 'b3' }, free: true });
  });

  it('when jacks are too small to aim at, a landing on one means the device', () => {
    expect(snapPort(scene(), src, 145, 40, REACH, false)?.port.ifaceId).toBe('b1');
  });
});

describe('resolveGrip — port vs device (E20)', () => {
  const at = { x: 105, y: 10 };
  it('a visible jack starts a cable; below the near tier the device gets the press', () => {
    expect(resolveGrip(scene(), { jacksHittable: true, tool: false, ...at })?.source.ifaceId).toBe('a1');
    expect(resolveGrip(scene(), { jacksHittable: false, tool: false, ...at })).toBeNull();
  });

  it('a press off the jacks belongs to the device — unless the Cable tool is on', () => {
    const body = { x: 20, y: 10 };
    expect(resolveGrip(scene(), { jacksHittable: true, tool: false, ...body })).toBeNull();
    expect(resolveGrip(scene(), { jacksHittable: false, tool: true, ...body })?.source.ifaceId).toBe('a1');
    expect(resolveGrip(scene(), { jacksHittable: true, tool: true, x: -500, y: -500 })).toBeNull();
  });

  it('a taken jack hands over its plug, held from the far end', () => {
    const s = scene([cable('c', 'a1', 'b2')]);
    expect(resolveGrip(s, { jacksHittable: true, tool: false, ...at })).toMatchObject({
      source: { ifaceId: 'b2' },
      replug: { cableId: 'c', end: 'a', origin: { ifaceId: 'a1' } },
    });
  });

  it('is not grabbable when the far plug is out of view', () => {
    const s = scene([cable('c', 'a1', 'z9')]);
    expect(resolveGrip(s, { jacksHittable: true, tool: false, ...at })).toBeNull();
  });
});

describe('followingPairs', () => {
  const last = { a: { deviceId: 'a', ifaceId: 'a1' }, b: { deviceId: 'b', ifaceId: 'b1' } };
  const names = (used: RackCable[], b = device('b')) =>
    followingPairs(device('a'), b, last, usedPorts(used)).map((p) => `${p.a.ifaceId}-${p.b.ifaceId}`);

  it('walks both devices in step', () => {
    expect(names([])).toEqual(['a2-b2', 'a3-b3', 'a4-b4']);
  });
  it('skips a taken pair without shifting the rest out of line', () => {
    expect(names([cable('c', 'a3', 'x1')])).toEqual(['a2-b2', 'a4-b4']);
  });
  it('skips a pair that does not fit', () => {
    const b = device('b');
    b.interfaces![2]!.name = 'PSU-A';
    b.interfaces![2]!.kind = 'C14';
    expect(names([], b)).toEqual(['a2-b2', 'a3-b4']);
  });
  it('stops at the shorter device', () => {
    expect(names([], device('b', 'switch', 2))).toEqual(['a2-b2']);
  });
});

it('usedPorts can treat a held cable as already out', () => {
  const c = cable('c', 'a1', 'b1');
  expect(usedPorts([c]).has(portKey(c.aEnd))).toBe(true);
  expect(usedPorts([c], 'c').size).toBe(0);
});
