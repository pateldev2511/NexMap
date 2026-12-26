/**
 * The logo for new projects: a preference of this browser, not of any project. In a small
 * database of its own, because two pictures are too large for where the settings are kept.
 * Nothing here throws: without storage, new projects simply start without a logo.
 */
import { brandOf, type Brand } from '@/model/logo';
import type { ProjectMeta } from '@/model/types';

export const LOGO_DB = 'nexmap-logo';
const STORE = 'logo';
const KEY = 'new-projects';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB unavailable'));
    const req = indexedDB.open(LOGO_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('busy'));
  });
}

async function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    // Opened for each use, so it never stands in the way of clearing local data.
    db.close();
  }
}

/** As it was last read, so that a new project needn't wait for the database. */
let last: Brand | null = null;
export const lastDefaultLogo = (): Brand | null => last;

/** The logo new projects start with, or null. Checked like one from a file. */
export const readDefaultLogo = async (): Promise<Brand | null> => (last = await read());

async function read(): Promise<Brand | null> {
  try {
    const kept = (await run('readonly', (s) => s.get(KEY) as IDBRequest<Partial<Brand> | undefined>)) ?? null;
    if (!kept) return null;
    const logo = { light: kept.light?.id, dark: kept.dark?.id, organisation: kept.organisation };
    return brandOf({ logo } as ProjectMeta, [kept.light, kept.dark]);
  } catch {
    return null;
  }
}

/** Keep `brand` for new projects; null forgets it. False when this browser wouldn't. */
export async function writeDefaultLogo(brand: Brand | null): Promise<boolean> {
  try {
    await run<unknown>('readwrite', (s) => (brand ? s.put(brand, KEY) : s.delete(KEY)) as IDBRequest<unknown>);
    last = brand;
    return true;
  } catch {
    return false;
  }
}

/** Settings → Clear all local data. */
export function clearDefaultLogo(): Promise<void> {
  return new Promise((done) => {
    if (typeof indexedDB === 'undefined') return done();
    const req = indexedDB.deleteDatabase(LOGO_DB);
    req.onsuccess = req.onerror = req.onblocked = () => done();
  });
}
