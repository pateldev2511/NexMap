/**
 * The one way a picture gets into NexMap, for whatever it is used. The page only hands over a
 * file and gets back a checked, redrawn picture or a sentence that says why not. The work is
 * done in a worker, which is ended when it takes too long or nobody waits for it any more, so a
 * file made to cause trouble can hold up nothing.
 */
import { PictureError } from './error';
import { LIMITS, tooManyBytes, type KeptPicture, type SmallVersion, type TakenIn } from './limits';

export { PictureError };

type Wanted = { kind: 'take'; file: Blob } | { kind: 'check'; picture: Pick<KeptPicture, 'id' | 'href'> };
export type PictureJob = Wanted & { id: number };
export type PictureAnswer = { ready: true } | { id: number; ok: true; value: TakenIn | SmallVersion[] } | { id: number; ok: false; why: 'no-canvas' } | { id: number; ok: false; why: 'refused'; message: string | null };

export const PATIENCE_MS = { take: 10_000, check: 5_000 } as const;
/** A worker whose code hasn't come by then is given up, and the page does the work. */
const LOAD_MS = 15_000;
/** An idle worker is let go after this. */
const IDLE_MS = 20_000;
const TOO_LONG = 'This picture takes too long to draw. Use a simpler one, or a PNG.';
const FAILED = 'This picture could not be used. Try another one.';

export class PictureCancelled extends Error {
  override name = 'PictureCancelled';
}

let worker: Worker | null = null;
/** It has loaded and can answer. */
let ready = false;
let idle: ReturnType<typeof setTimeout> | undefined;
/** Once a browser has shown that it can't draw in a worker, the page does it. */
let onPage = false;
let ids = 0;
let last: Promise<unknown> = Promise.resolve();

function end(): void {
  clearTimeout(idle);
  worker?.terminate();
  worker = null;
  ready = false;
}

function start(): Worker | null {
  clearTimeout(idle);
  if (worker) return worker;
  try {
    worker = new Worker(new URL('./picture.worker.ts', import.meta.url), { type: 'module', name: 'nexmap-pictures' });
  } catch {
    onPage = true;
  }
  return worker;
}

const cancelled = () => new PictureCancelled('Nobody waits for this picture any more');

/** On the page there is no ending it from outside: it looks at the clock itself, between two strokes. */
async function here(job: Wanted, patience: number, signal?: AbortSignal): Promise<TakenIn | SmallVersion[]> {
  const [{ pageStage }, { checkKept, takeIn }] = await Promise.all([import('./stage'), import('./work')]);
  const until = performance.now() + patience;
  const onTime = () => {
    if (signal?.aborted) throw cancelled();
    if (performance.now() > until) throw new PictureError(TOO_LONG);
  };
  try {
    return job.kind === 'take' ? await takeIn(pageStage, job.file, onTime) : await checkKept(pageStage, job.picture, onTime);
  } catch (e) {
    if (e instanceof PictureError || e instanceof PictureCancelled) throw e;
    throw new PictureError(FAILED);
  }
}

function away(on: Worker, job: Wanted, patience: number, signal?: AbortSignal): Promise<TakenIn | SmallVersion[] | 'no-canvas'> {
  const id = ++ids;
  return new Promise((resolve, reject) => {
    const done = (settle: () => void, stop = false) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      on.onmessage = on.onerror = null;
      if (stop) end();
      else idle = setTimeout(end, IDLE_MS);
      settle();
    };
    const onAbort = () => done(() => reject(cancelled()), true);
    const late = () => done(() => reject(new PictureError(TOO_LONG)), true);
    let timer = ready ? setTimeout(late, patience) : setTimeout(() => done(() => resolve('no-canvas'), true), LOAD_MS);
    signal?.addEventListener('abort', onAbort);
    on.onmessage = ({ data }: MessageEvent<PictureAnswer>) => {
      if ('ready' in data) {
        ready = true;
        clearTimeout(timer);
        timer = setTimeout(late, patience);
        return;
      }
      if (data.id !== id) return;
      if (data.ok) done(() => resolve(data.value));
      else if (data.why === 'no-canvas') done(() => resolve('no-canvas'), true);
      else done(() => reject(new PictureError(data.message ?? FAILED)));
    };
    // Its code didn't load: the page does the work. If it broke at the work, the page mustn't try the same.
    on.onerror = (e) => {
      e.preventDefault?.();
      const wasReady = ready;
      done(() => (wasReady ? reject(new PictureError(FAILED)) : resolve('no-canvas')), true);
    };
    on.postMessage({ ...job, id } satisfies PictureJob);
  });
}

function run(job: Wanted, signal?: AbortSignal): Promise<TakenIn | SmallVersion[]> {
  const turn = async () => {
    if (signal?.aborted) throw cancelled();
    const patience = PATIENCE_MS[job.kind];
    const on = onPage ? null : start();
    if (!on) return here(job, patience, signal);
    const out = await away(on, job, patience, signal);
    if (out !== 'no-canvas') return out;
    onPage = true;
    return here(job, patience, signal);
  };
  // One after another: two large pictures at once would need twice the memory.
  const next = last.then(turn, turn);
  last = next.catch(() => undefined);
  return next;
}

/** Check and redraw a file somebody chose. Rejects with a PictureError, whose message is for the user. */
export function takePicture(file: Blob, signal?: AbortSignal): Promise<TakenIn> {
  // Before the worker reads a byte of it.
  if (file.size > LIMITS.fileBytes)
    return Promise.reject(new PictureError(tooManyBytes(file.size)));
  return run({ kind: 'take', file }, signal) as Promise<TakenIn>;
}

/** Check a picture out of a project, and make the small versions that are shown. */
export const checkPicture = (picture: Pick<KeptPicture, 'id' | 'href'>): Promise<SmallVersion[]> => run({ kind: 'check', picture: { id: picture.id, href: picture.href } }) as Promise<SmallVersion[]>;

export function resetPipelineForTests(): void {
  end();
  onPage = false;
  last = Promise.resolve();
}
