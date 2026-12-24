/**
 * The "Colour by" view: which one is on, and which groups are picked out in the legend.
 * A way of looking at the design, so it lives here and never in the document or its undo.
 */
import { useMemo } from 'react';
import { create } from 'zustand';
import { useProjectStore } from '@/store/projectStore';
import { computeColourView, membersOf, type ColourBy, type ColourView } from '@/model/colourBy';

interface ColourState {
  by: ColourBy | null;
  /** Groups isolated by clicking the legend; empty = all shown. */
  isolated: ReadonlySet<string>;
  /** The group under the pointer in the legend. */
  hovered: string | null;
  /** Where the view menu is open (client coordinates), or null. */
  menuAt: { left: number; top: number } | null;
  setBy(by: ColourBy | null): void;
  toggleGroup(key: string): void;
  showAll(): void;
  hover(key: string | null): void;
  openMenu(at: { left: number; top: number } | null): void;
}

const NONE: ReadonlySet<string> = new Set();

export const useColourStore = create<ColourState>((set, get) => ({
  by: null,
  isolated: NONE,
  hovered: null,
  menuAt: null,
  setBy(by) {
    set({ by, isolated: NONE, hovered: null, menuAt: null });
  },
  toggleGroup(key) {
    const next = new Set(get().isolated);
    if (!next.delete(key)) next.add(key);
    set({ isolated: next });
  },
  showAll() {
    set({ isolated: NONE, hovered: null });
  },
  hover(key) {
    if (get().hovered !== key) set({ hovered: key });
  },
  openMenu(at) {
    set({ menuAt: at });
  },
}));

// Colours are remembered per view while a document stays open, so an edit never recolours
// the groups that were already there.
const views = new Map<ColourBy, ColourView>();
let viewsOf = -1;

/** The view of the open design as it stands now. */
export function currentColourView(by: ColourBy): ColourView {
  const st = useProjectStore.getState();
  if (st.docIdentity !== viewsOf) {
    views.clear();
    viewsOf = st.docIdentity;
  }
  const view = computeColourView(
    {
      devices: st.devicesAll(),
      links: st.linksAll(),
      vlans: st.vlansAll(),
      subnets: st.subnetsAll(),
      locations: st.locationsAll(),
      racks: st.racksAll(),
      rackCables: st.rackCablesAll(),
    },
    by,
    views.get(by),
  );
  views.set(by, view);
  return view;
}

/** Clear the picked-out groups. True when there were any (one Escape layer). */
export function clearIsolated(): boolean {
  const { by, isolated, showAll } = useColourStore.getState();
  if (!by || isolated.size === 0) return false;
  showAll();
  return true;
}

export interface CanvasColour {
  view: ColourView;
  /** What stays lit while groups are picked out; null = everything. */
  lit: { devices: ReadonlySet<string>; links: ReadonlySet<string> } | null;
}

/**
 * The view for the canvas, or null when none is on (or Flow is: the stress-test has its own
 * colours). Refreshes with validation, shortly after an edit settles — never per drag frame.
 */
export function useCanvasColour(): CanvasColour | null {
  const by = useColourStore((s) => s.by);
  const isolated = useColourStore((s) => s.isolated);
  const hovered = useColourStore((s) => s.hovered);
  const off = useProjectStore((s) => s.flowMode);
  const checked = useProjectStore((s) => s.ruleCheckRev);
  const doc = useProjectStore((s) => s.docIdentity);
  const view = useMemo(
    () => (by && !off ? currentColourView(by) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- both are "the design changed" signals
    [by, off, checked, doc],
  );
  const lit = useMemo(() => {
    if (!view) return null;
    const known = new Set([...view.groups.map((g) => g.key), 'none']);
    const keys = new Set([...isolated, ...(hovered ? [hovered] : [])].filter((k) => known.has(k)));
    if (keys.size === 0) return null;
    const st = useProjectStore.getState();
    return membersOf(view, keys, st.devicesAll().map((d) => d.id), st.linksAll().map((l) => l.id));
  }, [view, isolated, hovered]);
  return useMemo(() => (view ? { view, lit } : null), [view, lit]);
}
