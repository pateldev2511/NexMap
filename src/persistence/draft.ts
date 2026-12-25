/**
 * Autosave draft envelope + IndexedDB persistence (eng review DA-E3/E4, DA-P3).
 *
 * A draft is one atomic IndexedDB record per project. IndexedDB `put` is atomic
 * per transaction, so a write either fully lands or aborts leaving the prior good
 * record intact — that is the "write-new-then-swap, never overwrite in place"
 * guarantee (E3) and partial-write safety (E4). On QuotaExceededError the txn
 * aborts and we surface it rather than corrupting state.
 *
 * The envelope construction is pure and unit-tested; the IndexedDB glue is thin
 * and verified in-browser (jsdom has no real IndexedDB).
 */
import type { NexMapDocument } from '@/model/types';
import { prefKeys, readPref, removePref, writePref } from '@/lib/prefs';

export interface DraftRecord {
  projectId: string;
  name: string;
  generation: number;
  updatedAt: string;
  deviceCount: number;
  doc: NexMapDocument;
  /** The project's file has a password. The draft doesn't, so a recovery must ask for one again. */
  protected?: boolean;
  /** The file that held exactly this when it was written. Absent for work that is in no file. */
  inFile?: string;
}

export function makeDraft(
  doc: NexMapDocument,
  generation: number,
  now: string,
  isProtected = false,
  inFile?: string,
): DraftRecord {
  return {
    projectId: doc.project.id,
    name: doc.project.name,
    generation,
    updatedAt: now,
    deviceCount: doc.devices.length,
    doc,
    ...(isProtected ? { protected: true } : {}),
    ...(inFile ? { inFile } : {}),
  };
}

/** One kind of saved work in a document, for the recovery summary. */
export interface WorkPart {
  count: number;
  /** Singular noun; the caller pluralizes. */
  noun: string;
}

const len = (v: unknown): number => (Array.isArray(v) ? v.length : 0);

/**
 * What a document holds, as non-zero counts in reading order. This is THE
 * "meaningful work" rule (#20), shared by the launch recovery check and the
 * recovery prompt: a rack-only or annotation-only project is real work even with
 * zero devices. Defensive (`len`) because a draft can come from an older build.
 */
export function workSummary(doc: NexMapDocument): WorkPart[] {
  const objects = Array.isArray(doc.objects) ? doc.objects : [];
  const byKind = (k: string) => objects.filter((o) => o?.kind === k).length;
  const parts: WorkPart[] = [
    { count: len(doc.devices), noun: 'device' },
    { count: len(doc.links), noun: 'link' },
    { count: len(doc.racks), noun: 'rack' },
    { count: len(doc.rackCables), noun: 'cable' },
    { count: byKind('text'), noun: 'note' },
    { count: byKind('shape'), noun: 'shape' },
    { count: byKind('image'), noun: 'image' },
    { count: len(doc.subnets), noun: 'subnet' },
    { count: len(doc.vlans), noun: 'VLAN' },
    { count: len(doc.invariants) + len(doc.customRules), noun: 'rule' },
  ];
  return parts.filter((p) => p.count > 0);
}

export function hasMeaningfulWork(doc: NexMapDocument | null | undefined): boolean {
  return !!doc && typeof doc === 'object' && workSummary(doc).length > 0;
}

/** "1 rack · 3 notes" — the counts the recovery prompt shows. */
export function describeWork(doc: NexMapDocument): string {
  return workSummary(doc)
    .map((p) => `${p.count} ${p.noun}${p.count === 1 ? '' : 's'}`)
    .join(' · ');
}

/** A draft is worth offering for recovery if it has meaningful work. */
export function isRecoverable(draft: DraftRecord | null | undefined): draft is DraftRecord {
  return !!draft && hasMeaningfulWork(draft.doc);
}

/**
 * Every draft with work in it, the newest first, one for each project. Several lists may be
 * joined (the database and what an unload left behind): the newer copy of a project wins.
 */
export function recoverableDrafts(...lists: (readonly DraftRecord[])[]): DraftRecord[] {
  const byProject = new Map<string, DraftRecord>();
  for (const d of lists.flat()) {
    const other = byProject.get(d.projectId);
    if (!other || time(d) > time(other)) byProject.set(d.projectId, d);
  }
  // Judged by the newest copy: a project that was emptied on purpose doesn't come back.
  return [...byProject.values()].filter(isRecoverable).sort((a, b) => time(b).localeCompare(time(a)));
}

const time = (d: DraftRecord): string => (typeof d.updatedAt === 'string' ? d.updatedAt : '');

const DB_NAME = 'nexmap';
const DB_VERSION = 1;
const STORE = 'drafts';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  const p = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'projectId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
  dbPromise = p;
  // Never cache a failure: a transient open error must not disable persistence
  // until the tab reloads.
  p.catch(() => {
    if (dbPromise === p) dbPromise = null;
  });
  return p;
}

export type SaveResult =
  | { ok: true }
  | { ok: false; reason: 'quota' | 'unavailable' | 'error'; message: string };

/** Atomically persist a draft. Old record survives if this write fails. */
export const putDraft = (draft: DraftRecord): Promise<SaveResult> => write(draft, false);

/**
 * Persist a draft unless the database already has a newer copy of the project. The look and
 * the write are one transaction, so another tab can't slip a newer copy in between them.
 */
export const putDraftIfNewer = (draft: DraftRecord): Promise<SaveResult> => write(draft, true);

async function write(draft: DraftRecord, onlyIfNewer: boolean): Promise<SaveResult> {
  let db: IDBDatabase;
  try {
    db = await openDb();
  } catch {
    return {
      ok: false,
      reason: 'unavailable',
      message: 'Autosave unavailable (IndexedDB).',
    };
  }
  return new Promise((resolve) => {
    const failed = (err: DOMException | Error | null | undefined) => {
      const quota = err?.name === 'QuotaExceededError';
      resolve({
        ok: false,
        reason: quota ? 'quota' : 'error',
        message: quota
          ? 'Local storage is full — autosave paused. Export your project to keep it safe.'
          : (err?.message ?? 'Autosave failed.'),
      });
    };
    // transaction()/put() throw synchronously on a closing DB or an uncloneable
    // value; that must report a failed autosave, not leave it "Saving…" forever.
    try {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      if (onlyIfNewer) {
        const have = store.get(draft.projectId) as IDBRequest<DraftRecord | undefined>;
        have.onsuccess = () => {
          if (!have.result || time(have.result) < draft.updatedAt) store.put(draft);
        };
        have.onerror = () => failed(have.error);
      } else {
        store.put(draft);
      }
      tx.oncomplete = () => resolve({ ok: true });
      tx.onabort = () => failed(tx.error);
    } catch (e) {
      failed(e as Error);
    }
  });
}

/** A read that says whether it FAILED, so "no draft" and "couldn't look" differ. */
export type DraftRead<T> = { ok: true; value: T } | { ok: false; message: string };

const readFail = (e: unknown, fallback: string): { ok: false; message: string } => ({
  ok: false,
  message: (e as { message?: string } | null)?.message || fallback,
});

function readAll(db: IDBDatabase): Promise<DraftRead<DraftRecord[]>> {
  return new Promise((resolve) => {
    try {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).getAll();
      req.onsuccess = () =>
        resolve({
          ok: true,
          value: ((req.result as DraftRecord[]) ?? []).filter((d) => d && typeof d === 'object'),
        });
      req.onerror = () => resolve(readFail(req.error, 'Reading drafts failed.'));
    } catch (e) {
      resolve(readFail(e, 'Reading drafts failed.'));
    }
  });
}

/** Every draft worth offering (see recoverableDrafts), or a failed read. */
export async function readDrafts(): Promise<DraftRead<DraftRecord[]>> {
  const stashed = readStashedDrafts();
  let db: IDBDatabase;
  try {
    db = await openDb();
  } catch (e) {
    return stashed.length ? { ok: true, value: recoverableDrafts(stashed) } : readFail(e, 'IndexedDB unavailable.');
  }
  const all = await readAll(db);
  if (all.ok) return { ok: true, value: recoverableDrafts(all.value, stashed) };
  return stashed.length ? { ok: true, value: recoverableDrafts(stashed) } : all;
}

/** One project's draft, the newer of the stored one and what an unload left behind. */
export async function readDraft(projectId: string): Promise<DraftRead<DraftRecord | null>> {
  const read = await readStored(projectId);
  if (!read.ok) return read;
  const stash = readStashedDraft(projectId);
  return stash && (!read.value || stash.updatedAt > time(read.value)) ? { ok: true, value: stash } : read;
}

async function readStored(projectId: string): Promise<DraftRead<DraftRecord | null>> {
  let db: IDBDatabase;
  try {
    db = await openDb();
  } catch (e) {
    return readFail(e, 'IndexedDB unavailable.');
  }
  return new Promise((resolve) => {
    try {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(projectId);
      req.onsuccess = () =>
        resolve({ ok: true, value: (req.result as DraftRecord | undefined) ?? null });
      req.onerror = () => resolve(readFail(req.error, 'Reading the draft failed.'));
    } catch (e) {
      resolve(readFail(e, 'Reading the draft failed.'));
    }
  });
}

/** Delete a project's draft for good. False when the browser wouldn't. */
export async function deleteDraft(projectId: string): Promise<boolean> {
  clearStashedDraft(projectId);
  let db: IDBDatabase;
  try {
    db = await openDb();
  } catch {
    return false;
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(projectId);
      tx.oncomplete = () => resolve(true);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

/*
 * Unload stash (#53). An IndexedDB write started in `pagehide` may never commit
 * once the page is torn down, so the edit still inside the autosave debounce is
 * also written SYNCHRONOUSLY to localStorage. The next launch folds it back into
 * IndexedDB (absorbStashedDrafts) when it's newer than that project's record. If
 * the stash can't be written (storage blocked or full), the caller warns before
 * unload instead of dropping the edit silently.
 *
 * One entry for each project: tabs with different projects can close at the same moment.
 */
const STASH_PREFIX = 'nexmap.pendingDraft.';
/** Up to 0.7 there was a single entry. */
const OLD_STASH_KEY = 'nexmap.pendingDraft';

/** Write a draft synchronously. Returns false if it didn't reach real storage. */
export function stashDraftSync(draft: DraftRecord): boolean {
  let json: string;
  try {
    json = JSON.stringify(draft);
  } catch {
    return false;
  }
  return writePref(STASH_PREFIX + draft.projectId, json);
}

const stashKeys = () => prefKeys(OLD_STASH_KEY).filter((k) => k === OLD_STASH_KEY || k.startsWith(STASH_PREFIX));

function readStash(key: string): DraftRecord | null {
  const raw = readPref(key);
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as DraftRecord;
    return d &&
      typeof d.projectId === 'string' &&
      typeof d.updatedAt === 'string' &&
      d.doc &&
      typeof d.doc === 'object'
      ? d
      : null;
  } catch {
    return null;
  }
}

export function readStashedDrafts(): DraftRecord[] {
  return stashKeys().flatMap((k) => readStash(k) ?? []);
}

export function readStashedDraft(projectId: string): DraftRecord | null {
  return readStashedDrafts()
    .filter((d) => d.projectId === projectId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null;
}

export function clearStashedDraft(projectId: string): void {
  for (const k of stashKeys()) if (readStash(k)?.projectId === projectId) removePref(k);
}

/**
 * Fold what unloads left behind into IndexedDB, each where it is newer than the record there.
 * One that can't be written stays for a later launch: it is never the thing that's lost, and
 * readDrafts offers it meanwhile.
 */
export async function absorbStashedDrafts(): Promise<void> {
  for (const key of stashKeys()) {
    const raw = readPref(key);
    const stash = readStash(key);
    if (!stash) {
      removePref(key); // unreadable leftovers
      continue;
    }
    const result = await putDraftIfNewer(stash);
    // Another tab may have left a newer one under this key meanwhile.
    if (result.ok && readPref(key) === raw) removePref(key);
  }
}
