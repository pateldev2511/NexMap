/**
 * Web Locks in memory, for tests with several "tabs": shared and exclusive modes, a fair queue
 * for each name, ifAvailable, signal and query, as the specification has them.
 */
interface Waiting {
  mode: 'exclusive' | 'shared';
  start(): void;
}

export class FakeLocks {
  private held: { name: string; mode: 'exclusive' | 'shared' }[] = [];
  private queues = new Map<string, Waiting[]>();

  private fits(name: string, mode: 'exclusive' | 'shared') {
    const now = this.held.filter((h) => h.name === name);
    return mode === 'shared' ? now.every((h) => h.mode === 'shared') : now.length === 0;
  }

  private pump(name: string) {
    const queue = this.queues.get(name) ?? [];
    while (queue[0] && this.fits(name, queue[0].mode)) queue.shift()!.start();
  }

  async request(
    name: string,
    options: { mode?: 'exclusive' | 'shared'; ifAvailable?: boolean; signal?: AbortSignal },
    cb: (lock: unknown | null) => Promise<void>,
  ): Promise<void> {
    const mode = options.mode ?? 'exclusive';
    await Promise.resolve(); // never decided in the caller's own turn
    const queue = this.queues.get(name) ?? this.queues.set(name, []).get(name)!;
    if (options.ifAvailable && (queue.length > 0 || !this.fits(name, mode))) return cb(null);
    await new Promise<void>((resolve, reject) => {
      const entry: Waiting = {
        mode,
        start: () => {
          this.held.push({ name, mode });
          resolve();
        },
      };
      if (options.signal?.aborted) return reject(new DOMException('aborted', 'AbortError'));
      options.signal?.addEventListener('abort', () => {
        const at = queue.indexOf(entry);
        if (at < 0) return; // already granted
        queue.splice(at, 1);
        reject(new DOMException('aborted', 'AbortError'));
        this.pump(name);
      });
      queue.push(entry);
      this.pump(name);
    });
    try {
      await cb({ name, mode });
    } finally {
      this.held.splice(this.held.findIndex((h) => h.name === name && h.mode === mode), 1);
      this.pump(name);
    }
  }

  async query() {
    return { held: this.held.map((h) => ({ ...h })) };
  }
}

/** Put a fresh one on `navigator`; returns it. */
export function installFakeLocks(): FakeLocks {
  const locks = new FakeLocks();
  Object.defineProperty(navigator, 'locks', { configurable: true, value: locks });
  return locks;
}

export function removeFakeLocks(): void {
  Reflect.deleteProperty(navigator, 'locks');
}
