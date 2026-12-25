/**
 * The little of IndexedDB that drafts use, in memory: one database whose read-write
 * transactions run one after the other, as in a browser, so races between two "tabs" are
 * real. jsdom has none.
 */
type Rec = Record<string, unknown>;
interface Req {
  result?: unknown;
  onsuccess?: () => void;
  onerror?: () => void;
  onupgradeneeded?: () => void;
}

export function memoryIndexedDb(keyPath: string) {
  const records = new Map<string, Rec>();
  let last: Promise<unknown> = Promise.resolve();
  const tick = () => new Promise<void>((r) => setTimeout(r, 0));

  const transaction = () => {
    const jobs: (() => void)[] = [];
    const tx: { oncomplete?: () => void; onabort?: () => void; objectStore: () => unknown } = {
      objectStore: () => ({
        get: (key: string) => queue(() => records.get(key)),
        getAll: () => queue(() => [...records.values()]),
        put: (value: Rec) => queue(() => void records.set(value[keyPath] as string, structuredClone(value))),
        delete: (key: string) => queue(() => void records.delete(key)),
      }),
    };
    const queue = (run: () => unknown): Req => {
      const req: Req = {};
      jobs.push(() => {
        req.result = run();
        req.onsuccess?.();
      });
      return req;
    };
    last = last.then(async () => {
      await tick();
      while (jobs.length) {
        jobs.shift()!();
        await tick();
      }
      tx.oncomplete?.();
    });
    return tx;
  };

  const db = { objectStoreNames: { contains: () => true }, transaction };
  const indexedDB = {
    open: () => {
      const req: Req = {};
      setTimeout(() => {
        req.result = db;
        req.onsuccess?.();
      }, 0);
      return req;
    },
  };
  return { indexedDB, records };
}
