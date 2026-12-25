import { describe, expect, it } from 'vitest';
import { designerFor, openingDesigner, projectSides } from './projectKind';
import { PARKED } from './parked';
import { createDevice, createEmptyDocument, createLink, createRack } from './schema';
import type { NexMapDocument, TextObject } from './types';

const NOW = '2026-01-01T00:00:00.000Z';
const doc = (over: Partial<NexMapDocument> = {}): NexMapDocument => ({ ...createEmptyDocument(NOW), ...over });
const rack = createRack('R');
const drawn = createDevice('router', 0, 0, 'L');
const racked = createDevice('switch', PARKED, PARKED, 'L', { rackId: rack.id, ru: 1 });
const note = (rackScope?: string): TextObject => ({
  id: 'n', kind: 'text', x: 0, y: 0, width: 10, height: 10, layerId: 'L', blocks: [], ...(rackScope ? { rackScope } : {}),
}) as unknown as TextObject;

describe('projectSides', () => {
  it.each([
    ['an empty project', doc(), false, false],
    ['a drawn device', doc({ devices: [drawn] }), true, false],
    ['only racks', doc({ racks: [rack], devices: [racked] }), false, true],
    ['rack gear that is out of its rack', doc({ devices: [{ ...racked, rackId: undefined }] }), false, true],
    ['a rack with its callouts', doc({ racks: [rack], objects: [note(rack.id)] }), false, true],
    ['a note on the canvas', doc({ objects: [note()] }), true, false],
    ['an IP plan without devices', doc({ subnets: [{ id: 's', cidr: '192.0.2.0/24' }] }), true, false],
    ['a VLAN beside racks', doc({ racks: [rack], vlans: [{ id: 'v', vlanId: 1, name: 'x' }] }), true, true],
    ['a declared rule', doc({ invariants: ['every-device-named'] }), true, false],
    ['both', doc({ racks: [rack], devices: [racked, drawn] }), true, true],
  ])('%s', (_, d, network, isRack) => {
    expect(projectSides(d)).toEqual({ network, rack: isRack });
  });

  it('survives a document with missing lists', () => {
    expect(projectSides({ devices: undefined } as never)).toEqual({ network: false, rack: false });
    expect(designerFor({} as never)).toBeNull();
  });
});

describe('designerFor', () => {
  it('drawn gear that all stands in racks, with nothing connecting it, is still a rack project', () => {
    const inRack = { ...drawn, rackId: rack.id, ru: 1 };
    expect(designerFor(doc({ racks: [rack], devices: [inRack] }))).toBe('rack');
    const other = { ...drawn, id: 'other', rackId: rack.id, ru: 2 };
    expect(designerFor(doc({ racks: [rack], devices: [inRack, other], links: [createLink(inRack.id, other.id, 'L')] }))).toBe('network');
  });
});

describe('openingDesigner', () => {
  const racks = doc({ racks: [rack], devices: [racked] });
  const network = doc({ devices: [drawn] });
  const both = doc({ racks: [rack], devices: [racked, drawn] });
  it('the last used designer comes first', () => {
    expect(openingDesigner(racks, 'network', 'rack')).toBe('network');
    expect(openingDesigner(network, 'rack', null)).toBe('rack');
  });
  it('a project with one side opens there, whatever is on screen', () => {
    expect(openingDesigner(racks, null, 'network')).toBe('rack');
    expect(openingDesigner(network, null, 'rack')).toBe('network');
  });
  it('a project with both, or nothing, stays in the designer on screen', () => {
    for (const d of [both, doc()]) {
      expect(openingDesigner(d, null, 'rack')).toBe('rack');
      expect(openingDesigner(d, null, 'network')).toBe('network');
      expect(openingDesigner(d, null, null)).toBe('network');
    }
  });
});
