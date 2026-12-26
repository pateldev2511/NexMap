/** Works on pictures away from the interface, one at a time. The page ends it when one takes too long. */
import { PictureError } from './error';
import type { PictureAnswer, PictureJob } from './pipeline';
import { workerStage } from './stage';
import { checkKept, takeIn } from './work';

const scope = self as unknown as { postMessage(m: PictureAnswer): void; onmessage: ((e: MessageEvent<PictureJob>) => void) | null };

// Nothing here needs the network or anything that is stored, so nothing here has it.
for (const name of ['fetch', 'XMLHttpRequest', 'WebSocket', 'WebTransport', 'EventSource', 'importScripts', 'indexedDB', 'caches', 'BroadcastChannel', 'Worker'])
  try {
    Object.defineProperty(self, name, { value: undefined, writable: false, configurable: false });
  } catch {
    // Some browsers don't let go of all of them; the content policy still holds.
  }

function canDraw(): boolean {
  try {
    return typeof createImageBitmap === 'function' && !!new OffscreenCanvas(1, 1).getContext('2d');
  } catch {
    return false;
  }
}

const inTime = () => undefined; // the page ends this worker

scope.onmessage = async ({ data: job }) => {
  if (!canDraw()) return scope.postMessage({ id: job.id, ok: false, why: 'no-canvas' });
  try {
    const value = job.kind === 'take' ? await takeIn(workerStage, job.file, inTime) : await checkKept(workerStage, job.picture, inTime);
    scope.postMessage({ id: job.id, ok: true, value });
  } catch (e) {
    scope.postMessage({ id: job.id, ok: false, why: 'refused', message: e instanceof PictureError ? e.message : null });
  }
};

scope.postMessage({ ready: true });
