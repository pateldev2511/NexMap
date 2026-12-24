import { describe, expect, it } from 'vitest';
import { planShift } from './rackMove';
import type { Device, Rack } from '@/model/types';

const racks: Rack[] = [{ id: 'a', name: 'A', ruHeight: 42 }, { id: 'b', name: 'B', ruHeight: 12 }];
const dev = (id: string, rackId: string, ru: number): Device => ({
  id, kind: 'device', type: 'server', name: id, x: 0, y: 0, width: 1, height: 1, layerId: 'L', rackId, ru, ruSpan: 1,
});

describe('planShift', () => {
  it('moves neighbours together: they don’t block each other', () => {
    const plan = planShift(racks, [dev('1', 'a', 5), dev('2', 'a', 6)], ['1', '2'], 1);
    expect(plan).toEqual({ ok: true, moves: [{ id: '1', ru: 6 }, { id: '2', ru: 7 }] });
  });
  it('moves none when one is blocked, and says which', () => {
    const plan = planShift(racks, [dev('1', 'a', 5), dev('2', 'a', 20), dev('x', 'a', 21)], ['1', '2'], 1);
    expect(plan).toEqual({ ok: false, id: '2', fit: { ok: false, reason: 'occupied' } });
  });
  it('checks each unit against its own rack', () => {
    expect(planShift(racks, [dev('1', 'a', 12), dev('2', 'b', 12)], ['1', '2'], 1)).toMatchObject({ ok: false, id: '2' });
  });
});
