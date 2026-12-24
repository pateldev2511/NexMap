import { describe, expect, it } from 'vitest';
import type { Device } from '@/model/types';
import { distanceToDevice, nearestDevice } from './linkSnap';

const dev = (id: string, x: number): Device => ({
  id, kind: 'device', type: 'switch', name: id, x, y: 0, width: 50, height: 40, layerId: 'L',
});
const all = [dev('a', 0), dev('b', 200)];

describe('nearestDevice', () => {
  it('grabs within reach of the edge, not the centre', () => {
    expect(nearestDevice(all, { x: 170, y: 20 }, 40)?.id).toBe('b');
    expect(nearestDevice(all, { x: 120, y: 20 }, 40)).toBeNull();
  });
  it('never returns the source', () => {
    expect(nearestDevice(all, { x: 60, y: 20 }, 40, 'a')).toBeNull();
  });
  it('is zero inside the box', () => {
    expect(distanceToDevice(all[0]!, { x: 10, y: 10 })).toBe(0);
  });
});
