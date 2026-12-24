/** Editing several things at once. Pure: what they share, and what each one changes to. */
import { parseVlanList } from './colourBy';
import type { Link } from './types';

export const MIXED = Symbol('mixed');

/** The value they all have ('' and absent are the same), or MIXED. */
export function shared<T extends object, K extends keyof T>(items: readonly T[], key: K): T[K] | undefined | typeof MIXED {
  const plain = (v: T[K]) => (v === '' ? undefined : v);
  const first = items[0] && plain(items[0][key]);
  return items.every((i) => plain(i[key]) === first) ? first : MIXED;
}

export interface Change<T> {
  id: string;
  before: Partial<T>;
  after: Partial<T>;
}

/** Set `patch` on every item that doesn't have it yet. */
export function setOnAll<T extends { id: string }>(items: readonly T[], patch: Partial<T>): Change<T>[] {
  const keys = Object.keys(patch) as (keyof T)[];
  return items
    .filter((i) => keys.some((k) => i[k] !== patch[k]))
    .map((i) => ({ id: i.id, before: Object.fromEntries(keys.map((k) => [k, i[k]])) as Partial<T>, after: patch }));
}

/** Can this link's VLAN text be rewritten without losing something ("1-4094", a name)? */
const listed = (l: Link) => /^[\d\s,;]*$/.test(l.vlan ?? '');

/** How many of the links carry a VLAN: all, some or none. */
export function carried(links: readonly Link[], vlan: number): 'all' | 'some' | 'none' {
  const n = links.filter((l) => parseVlanList(l.vlan).includes(vlan)).length;
  return n === 0 ? 'none' : n === links.length ? 'all' : 'some';
}

/** Add or remove one VLAN, leaving each link's other VLANs. Links it can't rewrite are left out. */
export function toggleVlan(links: readonly Link[], vlan: number, on: boolean): Change<Link>[] {
  return links.filter(listed).flatMap((l) => {
    const now = parseVlanList(l.vlan);
    if (now.includes(vlan) === on) return [];
    const next = on ? [...now, vlan].sort((a, b) => a - b) : now.filter((v) => v !== vlan);
    const after: Partial<Link> = { vlan: next.length ? next.join(',') : undefined };
    if (next.length > 1 && !l.mode) after.mode = 'trunk';
    return [{ id: l.id, before: { vlan: l.vlan, ...('mode' in after ? { mode: l.mode } : {}) }, after }];
  });
}
