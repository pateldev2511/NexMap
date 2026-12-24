import { describe, expect, it } from 'vitest';
import { createLink } from './schema';
import { MIXED, carried, setOnAll, shared, toggleVlan } from './bulkEdit';

const link = (id: string, vlan?: string, mode?: 'access' | 'trunk') => ({ ...createLink('a', 'b', 'l', { vlan, mode }), id });

describe('bulk edit', () => {
  it('knows what they share; empty and missing are the same', () => {
    const [x, y] = [{ v: 'Cisco', m: '' }, { v: 'Cisco', m: undefined }];
    expect(shared([x, y], 'v')).toBe('Cisco');
    expect(shared([x, y], 'm')).toBeUndefined();
    expect(shared([x, { v: 'HP', m: '' }], 'v')).toBe(MIXED);
  });

  it('touches only what differs', () => {
    expect(setOnAll([{ id: '1', v: 'a' }, { id: '2', v: 'b' }], { v: 'b' })).toEqual([{ id: '1', before: { v: 'a' }, after: { v: 'b' } }]);
  });

  it('adds and removes one VLAN, keeping the rest', () => {
    const links = [link('1', '10'), link('2', '10,20', 'trunk'), link('3')];
    expect(toggleVlan(links, 20, true).map((c) => [c.id, c.after])).toEqual([
      ['1', { vlan: '10,20', mode: 'trunk' }],
      ['3', { vlan: '20' }],
    ]);
    expect(toggleVlan(links, 10, false).map((c) => [c.id, c.after])).toEqual([['1', { vlan: undefined }], ['2', { vlan: '20' }]]);
    expect([carried(links, 10), carried(links, 99), carried([links[1]!], 20)]).toEqual(['some', 'none', 'all']);
  });

  it('leaves a list it cannot rewrite alone', () => {
    expect(toggleVlan([link('1', '1-4094'), link('2', 'guest')], 10, true)).toEqual([]);
  });
});
