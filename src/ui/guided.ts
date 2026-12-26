/**
 * The guided example asks the bottom panel to open on its finding. What to do then is said by a
 * tour (src/tour, `repair`). The example is an ordinary project in every other way.
 */
import { create } from 'zustand';

interface Guided {
  /** The panel has yet to open on the finding. It may load after the example does. */
  asks: boolean;
  start(): void;
  /** True once for each request. */
  take(): boolean;
}

export const useGuided = create<Guided>((set, get) => ({
  asks: false,
  start: () => set({ asks: true }),
  take: () => {
    const { asks } = get();
    if (asks) set({ asks: false });
    return asks;
  },
}));
