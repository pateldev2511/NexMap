/**
 * The path check's side of the canvas: the route it found, and "click a device to choose
 * this end". View state only — the question itself lives in the Path check tab.
 */
import { create } from 'zustand';
import type { ReachVerdict } from '@/sim/reachability';

export type PathEnd = 'from' | 'to';

export interface PathRoute {
  verdict: ReachVerdict;
  /** First to last; a device appears twice when traffic turns back at a router. */
  deviceIds: readonly string[];
  linkIds: readonly string[];
}

interface PathState {
  route: PathRoute | null;
  /** The end the next device click chooses. */
  picking: PathEnd | null;
  onPick: ((end: PathEnd, deviceId: string) => PathEnd | null) | null;
  setRoute(route: PathRoute | null): void;
  /** `onPick` gets the device and says which end to pick next, or null when done. */
  startPick(end: PathEnd, onPick: (end: PathEnd, deviceId: string) => PathEnd | null): void;
  stopPick(): void;
}

export const usePathStore = create<PathState>((set) => ({
  route: null,
  picking: null,
  onPick: null,
  setRoute: (route) => set({ route }),
  startPick: (picking, onPick) => set({ picking, onPick }),
  stopPick: () => set({ picking: null, onPick: null }),
}));

/** True while a device click means "this end", not "select". */
export const isPickingPath = () => usePathStore.getState().picking !== null;

/** Take a clicked device as the end being picked. */
export function pickPathEnd(deviceId: string): void {
  const { picking, onPick, stopPick } = usePathStore.getState();
  if (!picking || !onPick) return;
  const next = onPick(picking, deviceId);
  if (next) usePathStore.setState({ picking: next });
  else stopPick();
}
