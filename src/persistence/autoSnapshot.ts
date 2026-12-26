/**
 * Automatic versions: one when a project is opened, one before each large edit
 * (import, NexText, template, automatic fixes) and at most one per interval of
 * editing. Reads the store; never writes to it, and never from a view-only tab.
 */
import { onBeforeBigEdit, useProjectStore } from '@/store/projectStore';
import { hasMeaningfulWork } from './draft';
import { documentChanged } from './usePersistence';
import { saveSnapshot } from './snapshots';
import type { SnapshotReason } from './snapshotModel';

export const AUTO_INTERVAL_MS = 10 * 60_000;

function whenIdle(fn: () => void): void {
  if ('requestIdleCallback' in window) window.requestIdleCallback(fn, { timeout: 2000 });
  else setTimeout(fn, 200);
}

/** Start taking automatic versions; returns the function that stops. */
export function startAutoSnapshots(): () => void {
  const store = useProjectStore.getState;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  const disarm = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const capture = (reason: SnapshotReason) => {
    if (stopped || store().readOnly || store().sample) return;
    disarm();
    const doc = store().getDocument();
    if (hasMeaningfulWork(doc)) void saveSnapshot(doc, { reason });
  };
  /** Run once the page is idle, if the same project is still open. */
  const captureSoon = (reason: 'opened' | 'auto') => {
    const identity = store().docIdentity;
    whenIdle(() => {
      if (store().docIdentity !== identity) return;
      // Already edited: no longer "as opened". That edit started the interval instead.
      if (reason === 'opened' && store().docRevision !== 0) return;
      capture(reason);
    });
  };

  const offStore = useProjectStore.subscribe((s, prev) => {
    if (s.sample || prev.sample) return; // never kept, and what waits behind it stays as it is
    if (s.docIdentity !== prev.docIdentity) {
      disarm();
      captureSoon('opened');
    } else if (!timer && !s.readOnly && documentChanged(s, prev)) {
      timer = setTimeout(() => {
        timer = null;
        captureSoon('auto');
      }, AUTO_INTERVAL_MS);
    }
  });
  const offBig = onBeforeBigEdit(capture);
  return () => {
    stopped = true;
    disarm();
    offStore();
    offBig();
  };
}
