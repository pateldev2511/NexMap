/**
 * The guided example: which open project it is, and the request to show its finding. Kept for
 * the session only. The example is an ordinary project in every other way, and saving, sending or
 * opening its file again says nothing about a lesson.
 */
import { create } from 'zustand';
import { useProjectStore } from '@/store/projectStore';

interface Guided {
  /** `docIdentity` of the example, while it is open. */
  doc: number | null;
  /** The panel has yet to open on the finding. It may load after the example does. */
  asks: boolean;
  start(): void;
  /** True once for each request. */
  take(): boolean;
  finish(): void;
}

export const useGuided = create<Guided>((set, get) => ({
  doc: null,
  asks: false,
  start: () => set({ doc: useProjectStore.getState().docIdentity, asks: true }),
  take: () => {
    const { asks } = get();
    if (asks) set({ asks: false });
    return asks;
  },
  finish: () => set({ doc: null, asks: false }),
}));
