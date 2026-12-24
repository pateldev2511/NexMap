import { describe, expect, it } from 'vitest';
import { gearSpan, placingFor, positionLabel, unplacedGear } from './unplaced';
import type { Device, Rack } from '@/model/types';

const racks: Rack[] = [{ id: 'r', name: 'R', ruHeight: 24 }];
const dev = (id: string, over: Partial<Device> = {}): Device => ({
  id, kind: 'device', type: 'server', name: id, x: 0, y: 0, width: 1, height: 1, layerId: 'L', ...over,
});

describe('unplacedGear', () => {
  it('lists rackable gear in no rack, including what a deleted rack left behind', () => {
    const list = [
      dev('mounted', { rackId: 'r', ru: 1 }),
      dev('drawn', { type: 'switch' }),
      dev('left-behind', { rackId: 'gone', ru: 3 }),
      dev('blank', { type: 'generic', ruSpan: 1 }),
    ];
    expect(unplacedGear(list, racks).map((d) => d.id)).toEqual(['drawn', 'left-behind', 'blank']);
  });
  it('leaves out what only belongs to the network drawing', () => {
    expect(unplacedGear([dev('pc', { type: 'end-user' }), dev('net', { type: 'cloud' }), dev('node', { type: 'generic' })], racks)).toEqual([]);
  });
});

describe('placing an existing unit', () => {
  it('keeps its height, else takes its model’s', () => {
    expect(gearSpan(dev('a', { ruSpan: 3 }))).toBe(3);
    expect(gearSpan(dev('b', { vendor: 'Dell', model: 'PowerEdge R750' }))).toBe(2);
  });
  it('a full-height strip fits the rack it goes into', () => {
    const pdu = dev('p', { type: 'ups', mount: 'rail', ruSpan: 42 });
    expect(placingFor(pdu, 24)).toMatchObject({ deviceId: 'p', mount: 'rail', fullHeight: true });
    expect(placingFor(dev('q', { type: 'ups', mount: 'rail', ruSpan: 6 }), 24).fullHeight).toBe(false);
  });
});

it('positionLabel says where a unit is, or that it is nowhere', () => {
  expect(positionLabel(dev('a', { ruSpan: 2 }), racks)).toBe('Not in a rack');
  expect(positionLabel(dev('a', { rackId: 'r', ru: 5 }), racks)).toBe('U5 · front · full');
  expect(positionLabel(dev('p', { rackId: 'r', ru: 1, ruSpan: 6, mount: 'rail', side: 'rear', bay: 'left' }), racks)).toBe('U1–6 · rear rail · left channel');
});
