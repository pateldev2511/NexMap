/**
 * One editor per project, across tabs, with the Web Locks API (eng review DA-E2 — chosen
 * over a racy "prefer read-only" heuristic). The tab that holds a project's lock may edit and
 * autosave it. Any other tab shows that project view-only until the holder closes it or its
 * tab, and is then promoted (a lock is released by itself when its page goes away). Tabs with
 * different projects don't meet.
 *
 * Without Web Locks (older Safari) every tab is granted: there is no safe way to detect
 * contention without them, and each autosave write is still atomic.
 */

interface LockOptions {
  mode?: 'exclusive' | 'shared';
  ifAvailable?: boolean;
  signal?: AbortSignal;
}

interface LockManagerLike {
  request(
    name: string,
    options: LockOptions,
    cb: (lock: unknown | null) => Promise<void>,
  ): Promise<void>;
  query?(): Promise<{ held?: { name?: string }[] }>;
}

function lockManager(): LockManagerLike | null {
  const nav = navigator as unknown as { locks?: LockManagerLike };
  return nav.locks ?? null;
}

/**
 * Up to 0.7 one lock covered every project. A tab still running that version holds it alone
 * and may write any draft, so each hold also shares it: the two never edit at the same time.
 */
const LEGACY_LOCK = 'nexmap-writer';
const PREFIX = 'nexmap-project:';

interface Taken {
  free(): void;
  /** Resolves once the browser has really let the lock go. */
  done: Promise<void>;
}

function request(locks: LockManagerLike, name: string, options: LockOptions): Promise<Taken | null> {
  return new Promise((resolve, reject) => {
    let free!: () => void;
    const kept = new Promise<void>((r) => (free = r));
    const run = locks.request(name, options, (lock) => {
      if (!lock) {
        resolve(null);
        return Promise.resolve();
      }
      resolve({ free, done: run.catch(() => undefined) });
      return kept;
    });
    run.catch(reject);
  });
}

/** Take a lock now, or say so with `onWait` and queue for it. Null when given up. */
async function take(
  locks: LockManagerLike,
  name: string,
  mode: 'exclusive' | 'shared',
  signal: AbortSignal,
  onWait: () => void,
): Promise<Taken | null> {
  if (signal.aborted) return null;
  try {
    const now = await request(locks, name, { mode, ifAvailable: true });
    if (now) return now;
  } catch {
    // Web Locks are there but refuse to work (a locked-down context): as without them.
    return { free: () => {}, done: Promise.resolve() };
  }
  onWait();
  try {
    return await request(locks, name, { mode, signal });
  } catch {
    return null; // given up while waiting
  }
}

/** Projects this tab is letting go of: asking for one again waits until it is really free. */
const leaving = new Map<string, Promise<void>>();

export interface ProjectHold {
  /** The first answer: true when this tab has the project, false when another tab does. */
  first: Promise<boolean>;
  /** Whether this tab has it at this moment. */
  readonly held: boolean;
  /** Let it go, or stop waiting for it. Resolves once other tabs can have it. */
  release(): Promise<void>;
}

/**
 * Ask to be the one tab that edits a project. If another tab has it, this one waits in line,
 * and `onPromoted` runs when its turn comes.
 */
export function holdProject(projectId: string, onPromoted?: () => void): ProjectHold {
  const locks = lockManager();
  if (!locks) return { first: Promise.resolve(true), held: true, release: () => Promise.resolve() };

  const name = PREFIX + projectId;
  const stop = new AbortController();
  const taken: Taken[] = [];
  let held = false;
  let waited = false;
  let releasing: Promise<void> | null = null;
  let answer!: (held: boolean) => void;
  const first = new Promise<boolean>((r) => (answer = r));
  const onWait = () => {
    waited = true;
    answer(false);
  };

  const run = (async () => {
    await leaving.get(projectId);
    for (const [lock, mode] of [[LEGACY_LOCK, 'shared'], [name, 'exclusive']] as const) {
      const got = await take(locks, lock, mode, stop.signal, onWait);
      if (got) taken.push(got);
      if (!got || stop.signal.aborted) {
        answer(false);
        return;
      }
    }
    held = true;
    answer(true);
    if (waited) onPromoted?.();
  })();

  return {
    first,
    get held() {
      return held;
    },
    release() {
      if (releasing) return releasing;
      held = false;
      stop.abort();
      const freed = run.then(async () => {
        for (const t of taken) t.free();
        await Promise.all(taken.map((t) => t.done));
      });
      releasing = freed;
      leaving.set(projectId, freed);
      void freed.then(() => {
        if (leaving.get(projectId) === freed) leaving.delete(projectId);
      });
      return freed;
    },
  };
}

/** The projects some tab is editing right now, this one included. Empty when it can't be told. */
export async function projectsInUse(): Promise<Set<string>> {
  try {
    const held = (await lockManager()?.query?.())?.held ?? [];
    return new Set(
      held.flatMap(({ name }) => (name?.startsWith(PREFIX) ? [name.slice(PREFIX.length)] : [])),
    );
  } catch {
    return new Set();
  }
}
