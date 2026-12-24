import { describe, expect, it } from 'vitest';
import { VLAN_COLOURS, vlanLooks } from './vlanLook';
import type { Link, Vlan } from './types';

const v = (vlanId: number, over: Partial<Vlan> = {}) => ({ id: `v${vlanId}`, vlanId, name: '', ...over }) as Vlan;

describe('vlanLooks', () => {
  it('gives the usual numbering different colours', () => {
    for (const ids of [[10, 20, 30, 40, 50, 60, 70, 80, 90, 100], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]]) {
      const looks = vlanLooks(ids.map((i) => v(i)), []);
      expect(new Set([...looks.values()].map((l) => l.color)).size).toBe(VLAN_COLOURS.length);
    }
  });
  it('uses the colour and name set in the table, never an unsafe one', () => {
    const looks = vlanLooks([v(10, { name: ' Users ', color: '#123456' }), v(20, { color: 'red" onload="x' })], []);
    expect(looks.get(10)).toEqual({ id: 10, name: 'Users', color: '#123456' });
    expect(VLAN_COLOURS).toContain(looks.get(20)!.color);
  });
  it('knows VLANs only a connection mentions', () => {
    expect(vlanLooks([], [{ vlan: '7,8' } as Link]).has(8)).toBe(true);
  });
});
