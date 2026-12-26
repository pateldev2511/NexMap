/**
 * Version history: take, list, open, name and delete versions of a project. All of it
 * stays in this browser (see snapshotDb.ts); nothing goes in the .nexmap file.
 *
 * Nothing here throws. Taking a version is always a side job, so a failure is
 * returned, never raised into an edit or an autosave. Writes run one at a time.
 */
import { nanoid } from 'nanoid';
import { loadDocument, type LoadResult } from '@/model/migrate';
import type { NexMapDocument } from '@/model/types';
import { indexedDbBackend, type SnapshotBackend } from './snapshotDb';
import {
  LIMITS,
  MAX_NAMED,
  cleanName,
  isNamed,
  makeMeta,
  newestFirst,
  oldestHalf,
  picturesNamed,
  planPrune,
  setPicturesAside,
  type SnapshotMeta,
  type SnapshotReason,
} from './snapshotModel';

let backend: SnapshotBackend = indexedDbBackend;
/** Local data was cleared: this page is about to reload, so nothing may be written again. */
let closed = false;

export function setSnapshotBackendForTests(b: SnapshotBackend | null): void {
  backend = b ?? indexedDbBackend;
  closed = false;
}

const listeners = new Set<() => void>();
export function onSnapshotsChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
function changed(): void {
  for (const fn of [...listeners]) fn();
}

export type Outcome<T = undefined> = { ok: true; value: T } | { ok: false; message: string };

const UNAVAILABLE =
  "This browser isn't letting NexMap store versions. Save a .nexmap file to keep a copy.";
const FULL = 'There is no room left in this browser for another version. Delete some, or save a file.';

function failure(e: unknown): { ok: false; message: string } {
  const quota = (e as { name?: string } | null)?.name === 'QuotaExceededError';
  return { ok: false, message: quota ? FULL : UNAVAILABLE };
}

let chain: Promise<unknown> = Promise.resolve();
function serial<T>(job: () => Promise<Outcome<T>>): Promise<Outcome<T>> {
  const next = chain.then(async (): Promise<Outcome<T>> => {
    if (closed) return { ok: false, message: UNAVAILABLE };
    try {
      return await job();
    } catch (e) {
      return failure(e);
    }
  });
  chain = next;
  return next;
}

/** gzip off the main thread where the browser can; designs may embed large images. */
export async function compress(text: string): Promise<Uint8Array> {
  const raw = new TextEncoder().encode(text);
  if (typeof CompressionStream === 'function') {
    try {
      const gz = new CompressionStream('gzip');
      const writer = gz.writable.getWriter();
      const fed = writer.write(raw).then(() => writer.close());
      fed.catch(() => {}); // surfaces through the reader below
      const parts: Uint8Array[] = [];
      const reader = gz.readable.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
      }
      const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const p of parts) {
        out.set(p, at);
        at += p.length;
      }
      return out;
    } catch {
      /* fall through to the built-in compressor */
    }
  }
  const { gzipSync } = await import('fflate'); // on demand: not worth its weight at startup
  return gzipSync(raw, { mtime: 0 });
}

/**
 * Keep the given design as a version. The design is read before this returns, so the
 * caller may change it straight away. An unchanged design isn't stored twice: the
 * newest version is reused (and takes the name, if one was given and it had none).
 */
export function saveSnapshot(
  doc: NexMapDocument,
  opts: { reason: SnapshotReason; name?: string },
): Promise<Outcome<string>> {
  let text: string;
  const { doc: bare, pictures: aside } = setPicturesAside(doc);
  try {
    text = JSON.stringify(bare);
  } catch {
    return Promise.resolve({ ok: false, message: 'This design could not be stored.' });
  }
  const name = opts.name ? cleanName(opts.name) : '';
  return serial<string>(async () => {
    const bytes = await compress(text);
    let all = await backend.all();
    const mine = newestFirst(all.filter((m) => m.projectId === doc.project.id));
    const latest = mine[0];
    if (name && mine.filter(isNamed).length >= MAX_NAMED) {
      return {
        ok: false,
        message: `This project already has ${MAX_NAMED} named versions. Delete one to add another.`,
      };
    }
    // Always later than the version before it, even if the clock went back.
    const now = Math.max(Date.now(), latest ? Date.parse(latest.createdAt) + 1 : 0);
    const encoder = new TextEncoder();
    const pictures = new Map([...aside].map(([key, href]) => [key, encoder.encode(href)]));
    const meta = {
      ...makeMeta(doc, bytes, {
        id: nanoid(),
        reason: opts.reason,
        name,
        createdAt: new Date(now).toISOString(),
      }),
      ...(pictures.size > 0 ? { pictures: [...pictures].map(([key, p]) => ({ key, size: p.length })) } : {}),
    };
    if (latest && latest.hash === meta.hash && (!name || !latest.name)) {
      if (name) {
        await backend.patch(latest.id, (m) => ({ ...m, name, reason: 'named' }));
        changed();
      }
      return { ok: true, value: latest.id };
    }
    try {
      await backend.add(meta, bytes, planPrune([...all, meta], meta.projectId, now, LIMITS), pictures);
    } catch (e) {
      // Out of space: give up older automatic versions once, then try again.
      const spare = (e as { name?: string } | null)?.name === 'QuotaExceededError' ? oldestHalf(all) : [];
      if (spare.length === 0) throw e;
      await backend.remove(spare);
      all = all.filter((m) => !spare.includes(m.id));
      await backend.add(meta, bytes, planPrune([...all, meta], meta.projectId, now, LIMITS), pictures);
    }
    changed();
    return { ok: true, value: meta.id };
  });
}

/** A project's versions, newest first, and what all stored versions take up. */
export function listSnapshots(
  projectId: string,
): Promise<Outcome<{ versions: SnapshotMeta[]; bytes: number }>> {
  return serial(async () => {
    const all = await backend.all();
    const versions = newestFirst(all.filter((m) => m.projectId === projectId));
    return { ok: true, value: { versions, bytes: versions.reduce((n, m) => n + m.size, 0) } };
  });
}

/** Open a stored version through the same validation and migration as a file. */
export async function readSnapshot(id: string): Promise<LoadResult> {
  try {
    const bytes = await backend.bytes(id);
    if (!bytes) return { ok: false, reason: 'corrupt', message: 'This version is no longer stored.' };
    const { gunzipSync } = await import('fflate');
    let text = new TextDecoder().decode(gunzipSync(bytes));
    for (const key of picturesNamed(text)) {
      const picture = await backend.bytes(key);
      // One that is gone leaves its entry behind, which is then simply not shown.
      if (picture) text = text.split(`"${key}"`).join(JSON.stringify(new TextDecoder().decode(picture)));
    }
    return loadDocument(text);
  } catch {
    return { ok: false, reason: 'corrupt', message: 'This version could not be read.' };
  }
}

/** Name a version. An automatic one becomes a named one, so it's kept until deleted. */
export function renameSnapshot(id: string, raw: string): Promise<Outcome> {
  const name = cleanName(raw);
  return serial(async () => {
    if (name) await backend.patch(id, (m) => ({ ...m, name }));
    changed();
    return { ok: true, value: undefined };
  });
}

export function deleteSnapshot(id: string): Promise<Outcome> {
  return serial(async () => {
    await backend.remove([id]);
    changed();
    return { ok: true, value: undefined };
  });
}

/** Remember a computed "what changed" line. Quiet: the list already shows it. */
export function rememberChanges(id: string, changes: { since: string; text: string }): void {
  void serial(async () => {
    await backend.patch(id, (m) => ({ ...m, changes }));
    return { ok: true, value: undefined };
  });
}

/**
 * Autosave is out of space: give up the older half of the automatic versions.
 * Resolves how many went, so the caller knows whether trying again is worthwhile.
 */
export async function freeAutomaticSnapshots(): Promise<number> {
  const r = await serial(async () => {
    const ids = oldestHalf(await backend.all());
    if (ids.length > 0) {
      await backend.remove(ids);
      changed();
    }
    return { ok: true, value: ids.length };
  });
  return r.ok ? r.value : 0;
}

/** Settings → Clear all local data. The page reloads next. */
export async function clearSnapshots(): Promise<void> {
  await serial(async () => {
    closed = true;
    await backend.destroy();
    return { ok: true, value: undefined };
  });
}
