/**
 * Which tour is going on, and which this person has had. Small: it is part of the start of the
 * app. What the tours say is in steps.ts, and what they do in acts.ts, loaded when one begins.
 */
import { create } from 'zustand';
import { readPref, writePref } from '@/lib/prefs';
import { useProjectStore } from '@/store/projectStore';

/** What a tour is called in the browser's storage once it was shown. Never changes. */
export type TourKey = 'diagram' | 'racks' | 'cables' | 'repair';

const SEEN = 'nexmap.tours';

export function toursSeen(): TourKey[] {
  return (readPref(SEEN) ?? '').split(' ').filter(Boolean) as TourKey[];
}
export function markSeen(...keys: TourKey[]): void {
  writePref(SEEN, [...new Set([...toursSeen(), ...keys])].join(' '));
}

/**
 * The tours of the versions that have one: `Show me` in What's new. A version is what it begins
 * with, so that fixes in between change nothing.
 */
const OF_VERSION: readonly (readonly [string, TourKey])[] = [
  ['0.14.', 'cables'],
  ['0.13.', 'cables'],
];
export const tourOf = (versions: readonly string[]): TourKey | null =>
  OF_VERSION.find(([begins]) => versions.some((v) => v.startsWith(begins)))?.[1] ?? null;

/**
 * A program drives this browser: a test, or somebody's script. A tour nobody asked for would
 * only be in its way. It can still be started from the menu.
 */
const isDriven = (): boolean => navigator.webdriver === true;

/** Whether a tour may begin by itself. */
export const isDue = (key: TourKey): boolean => !isDriven() && !toursSeen().includes(key);

interface Touring {
  key: TourKey | null;
  /** It runs on a sample, which is thrown away at its end. */
  sample: boolean;
  /** `docIdentity` of the design it is about. When another one is opened, the tour is over. */
  doc: number | null;
  begin(key: TourKey, sample?: boolean): void;
  end(): void;
}

export const useTour = create<Touring>((set) => ({
  key: null,
  sample: false,
  doc: null,
  begin: (key, sample = false) => {
    markSeen(key);
    set({ key, sample, doc: useProjectStore.getState().docIdentity });
  },
  end: () => set({ key: null, sample: false }),
}));
