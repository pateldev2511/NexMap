import { useRef } from 'react';
import type { ColourView } from '@/model/colourBy';
import { vlanLooks, type VlanLook } from '@/model/vlanLook';
import { useProjectStore } from '@/store/projectStore';

/**
 * How the canvas draws each VLAN. The same map as long as nothing about it changed, because
 * every cable is memoized on it. While colouring by VLAN it follows that view and its legend;
 * a blueprint has one ink.
 */
export function useVlanLooks(view: ColourView | null, oneInk: boolean): ReadonlyMap<number, VlanLook> {
  useProjectStore((s) => s.rev);
  const kept = useRef<{ sig: string; map: ReadonlyMap<number, VlanLook> }>({ sig: '', map: new Map() });
  const st = useProjectStore.getState();
  const map = vlanLooks(st.vlansAll(), st.linksAll());
  if (oneInk) for (const [id, v] of map) map.set(id, { ...v, color: 'var(--chrome-fg)' });
  else if (view?.by === 'vlan')
    for (const g of view.groups) {
      const id = Number(g.key.slice('vlan:'.length));
      const v = map.get(id);
      if (v) map.set(id, { ...v, color: `var(--cb-${g.hue})` });
    }
  const sig = JSON.stringify([...map.values()]);
  if (sig !== kept.current.sig) kept.current = { sig, map };
  return kept.current.map;
}
