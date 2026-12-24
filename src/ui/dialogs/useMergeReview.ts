import { useMemo, useState } from 'react';
import { useProjectStore } from '@/store/projectStore';
import {
  applicable,
  compileMerge,
  matchDevices,
  planMerge,
  NAMELESS,
  type MergeChange,
  type MergeEdits,
  type PastedOutput,
  type Target,
} from '@/io/import/mergePlan';

/** `Match`, plus the guess only the screen can make: the device selected on the canvas. */
export interface ReviewMatch {
  target: Target;
  by?: 'name' | 'serial' | 'address' | 'ambiguous' | 'selection';
  candidates: string[];
}

export interface MergeReviewState {
  matches: ReadonlyMap<string, ReviewMatch>;
  targets: ReadonlyMap<string, Target>;
  setTarget(key: string, target: Target): void;
  changes: MergeChange[];
  isOn(c: MergeChange): boolean;
  setOn(changes: readonly MergeChange[], on: boolean): void;
  /** What Import will apply: ticked, and with everything it depends on ticked too. */
  picked: MergeChange[];
  edits(): MergeEdits;
}

const NOTHING: PastedOutput = {
  devices: [],
  links: [],
  warnings: [],
  skipped: 0,
  showKinds: [],
  factKinds: [],
};

/**
 * The review of one paste: which design device each pasted one is, and which changes are
 * ticked. Everything starts ticked except conflicts, which wait for a decision. Choosing
 * another target re-plans; the user's own ticks are kept.
 */
export function useMergeReview(input: PastedOutput | null): MergeReviewState {
  const pasted = input ?? NOTHING;
  const rev = useProjectStore((s) => s.rev);
  const [choice, setChoice] = useState<{ of: PastedOutput; targets: Record<string, Target>; ticks: Record<string, boolean> }>({
    of: pasted,
    targets: {},
    ticks: {},
  });
  // A new paste starts from scratch.
  const chosen = choice.of === pasted ? choice : { of: pasted, targets: {}, ticks: {} };

  const matches = useMemo(() => {
    void rev;
    const st = useProjectStore.getState();
    const out = new Map<string, ReviewMatch>(matchDevices(pasted, st.devicesAll()));
    // Output with no name on it is most likely from the device the user is looking at.
    const selected = [...st.selection].filter((id) => st.devicesAll().some((d) => d.id === id));
    const nameless = pasted.devices.filter((d) => d.name === NAMELESS && d.facts);
    if (selected.length === 1 && nameless.length === 1 && out.get(nameless[0]!.key)?.target === 'new') {
      out.set(nameless[0]!.key, { target: selected[0]!, by: 'selection', candidates: [] });
    }
    return out;
  }, [pasted, rev]);

  const targets = useMemo(
    () => new Map(pasted.devices.map((d) => [d.key, chosen.targets[d.key] ?? matches.get(d.key)?.target ?? 'new'])),
    [pasted, chosen.targets, matches],
  );

  const changes = useMemo(() => {
    void rev;
    const st = useProjectStore.getState();
    return planMerge({
      pasted,
      devices: st.devicesAll(),
      links: st.linksAll(),
      vlans: st.vlansAll(),
      layerId: st.defaultLayerId(),
      targets,
    });
  }, [pasted, targets, rev]);

  const ticks = chosen.ticks;
  const isOn = (c: MergeChange) => ticks[c.id] ?? c.group !== 'conflict';
  const picked = useMemo(
    () => applicable(changes, (c) => ticks[c.id] ?? c.group !== 'conflict'),
    [changes, ticks],
  );

  return {
    matches,
    targets,
    setTarget: (key, target) => {
      const next = { ...chosen.targets, [key]: target };
      // Two pasted devices can't both be the same one: the latest choice wins.
      if (target !== 'new' && target !== 'skip') {
        for (const [other, t] of targets) if (other !== key && t === target) next[other] = 'skip';
      }
      setChoice({ ...chosen, targets: next });
    },
    changes,
    isOn,
    setOn: (list, on) =>
      setChoice({ ...chosen, ticks: { ...chosen.ticks, ...Object.fromEntries(list.map((c) => [c.id, on])) } }),
    picked,
    edits: () => compileMerge(picked, useProjectStore.getState().devicesAll()),
  };
}
