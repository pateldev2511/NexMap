/**
 * Where version history is kept: its own IndexedDB database, apart from the autosave
 * drafts, so nothing here (an upgrade, a failure, a blocked connection) can hold up
 * autosave. Descriptions and documents are separate stores, so listing versions never
 * reads the documents. Every write is one atomic transaction.
 */
import { PICTURE_KEY, type SnapshotMeta } from './snapshotModel';

export interface SnapshotBackend {
  all(): Promise<SnapshotMeta[]>;
  bytes(id: string): Promise<Uint8Array | null>;
  /** Add one version, with those of its pictures that aren't stored yet, and drop others, all or nothing. */
  add(meta: SnapshotMeta, bytes: Uint8Array, drop: readonly string[], pictures?: ReadonlyMap<string, Uint8Array>): Promise<void>;
  /** Change a description. Does nothing if that version is gone. */
  patch(id: string, change: (m: SnapshotMeta) => SnapshotMeta): Promise<void>;
  remove(ids: readonly string[]): Promise<void>;
  destroy(): Promise<void>;
}

export const HISTORY_DB = 'nexmap-history';
const META = 'versions';
const DATA = 'documents';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  const p = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(HISTORY_DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(META, { keyPath: 'id' });
      req.result.createObjectStore(DATA);
    };
    req.onsuccess = () => {
      const db = req.result;
      // Another tab is clearing local data: let go, so it isn't blocked.
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      db.onclose = () => {
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
    req.onblocked = () => reject(new Error('Version history is busy in another tab.'));
  });
  dbPromise = p;
  p.catch(() => {
    if (dbPromise === p) dbPromise = null; // never cache a failure
  });
  return p;
}

async function run<T>(
  mode: IDBTransactionMode,
  work: (tx: IDBTransaction) => IDBRequest<T> | void,
): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([META, DATA], mode);
    const req = work(tx);
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onabort = () => reject(tx.error ?? new Error('Version history could not be written.'));
  });
}

/** Delete the pictures no version has any more. */
function sweep(tx: IDBTransaction): void {
  const pictures = tx.objectStore(DATA).getAllKeys(IDBKeyRange.bound(PICTURE_KEY, `${PICTURE_KEY}\uffff`));
  pictures.onsuccess = () => {
    if (pictures.result.length === 0) return;
    const metas = tx.objectStore(META).getAll() as IDBRequest<SnapshotMeta[]>;
    metas.onsuccess = () => {
      const used = new Set(metas.result.flatMap((m) => (m.pictures ?? []).map((p) => p.key)));
      for (const key of pictures.result) if (!used.has(String(key))) tx.objectStore(DATA).delete(key);
    };
  };
}

export const indexedDbBackend: SnapshotBackend = {
  async all() {
    const list = (await run('readonly', (tx) => tx.objectStore(META).getAll())) as SnapshotMeta[];
    return list.filter((m) => m && typeof m.id === 'string' && typeof m.createdAt === 'string');
  },
  async bytes(id) {
    const v: unknown = await run('readonly', (tx) => tx.objectStore(DATA).get(id));
    return v instanceof Uint8Array ? v : null;
  },
  async add(meta, bytes, drop, pictures) {
    await run('readwrite', (tx) => {
      for (const id of drop) {
        tx.objectStore(META).delete(id);
        tx.objectStore(DATA).delete(id);
      }
      tx.objectStore(META).put(meta);
      tx.objectStore(DATA).put(bytes, meta.id);
      for (const [key, picture] of pictures ?? []) {
        const there = tx.objectStore(DATA).getKey(key);
        there.onsuccess = () => {
          if (there.result === undefined) tx.objectStore(DATA).put(picture, key);
        };
      }
      if (drop.length > 0) sweep(tx);
    });
  },
  async patch(id, change) {
    await run('readwrite', (tx) => {
      const store = tx.objectStore(META);
      const get = store.get(id);
      get.onsuccess = () => {
        const m = get.result as SnapshotMeta | undefined;
        if (m) store.put(change(m));
      };
    });
  },
  async remove(ids) {
    await run('readwrite', (tx) => {
      for (const id of ids) {
        tx.objectStore(META).delete(id);
        tx.objectStore(DATA).delete(id);
      }
      sweep(tx);
    });
  },
  async destroy() {
    if (typeof indexedDB === 'undefined') return;
    const open = await dbPromise?.catch(() => null);
    open?.close();
    dbPromise = null;
    await new Promise<void>((done) => {
      const req = indexedDB.deleteDatabase(HISTORY_DB);
      req.onsuccess = req.onerror = req.onblocked = () => done();
    });
  },
};
