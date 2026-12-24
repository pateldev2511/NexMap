/**
 * How each VLAN is drawn on a connection: its colour and its name. Pure. The colour set in
 * the VLANs tab wins; otherwise each id gets its own from a fixed palette, so a VLAN keeps
 * one colour across the whole design and in every export.
 */
import { parseVlanList } from './colourBy';
import { safeColor } from './schema';
import type { Link, Vlan } from './types';

export interface VlanLook {
  id: number;
  name?: string;
  color: string;
}

/** Strong enough as a thin line on white paper and on the dark canvas. No alarm red or amber. */
export const VLAN_COLOURS = [
  '#2f6fed', '#1a9c5b', '#e0700f', '#9446dd', '#0b91b5',
  '#d83a78', '#8a7410', '#5a55e0', '#0f8f86', '#b4532a',
] as const;

export function vlanLooks(vlans: readonly Vlan[], links: readonly Link[]): Map<number, VlanLook> {
  const table = new Map<number, Vlan>();
  for (const v of vlans) if (!table.has(v.vlanId)) table.set(v.vlanId, v);
  const ids = new Set(table.keys());
  for (const l of links) if (l.vlan) for (const v of parseVlanList(l.vlan)) ids.add(v);

  const n = VLAN_COLOURS.length;
  const used = new Array<number>(n).fill(0);
  const out = new Map<number, VlanLook>();
  for (const id of [...ids].sort((a, b) => a - b)) {
    const v = table.get(id);
    const own = v?.color ? safeColor(v.color, '') : '';
    let color = own;
    if (!color) {
      // 10, 20, 30… and 1, 2, 3… both land on different colours before any repeats.
      const want = (id % 10 === 0 ? id / 10 : id) % n;
      const least = Math.min(...used);
      let i = want;
      while (used[i] !== least) i = (i + 1) % n;
      used[i]!++;
      color = VLAN_COLOURS[i]!;
    }
    const name = typeof v?.name === 'string' ? v.name.trim() : '';
    out.set(id, name ? { id, name, color } : { id, color });
  }
  return out;
}
