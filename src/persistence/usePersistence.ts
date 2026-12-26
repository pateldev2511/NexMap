import { useCallback, useEffect, useRef, useState } from 'react';
import {
  onBeforeDocumentSwap,
  useProjectStore,
  type ProjectStore,
} from '@/store/projectStore';
import { loadDocument, loadRepairSummary, migrateDocument } from '@/model/migrate';
import { sameDocument } from '@/model/sameDocument';
import { SCHEMA_VERSION } from '@/model/schema';
import { prefsPersistent } from '@/lib/prefs';
import {
  canWriteBack,
  openWithPicker,
  saveDocument,
  type FsFileHandle,
  type OpenedFile,
} from './fsaccess';
import { keepStorageQuietly } from './keepStorage';
import { holdProject, projectsInUse, type ProjectHold } from './locks';
import { activeLock, askNewLock } from './passwordPrompt';
import type { Lock } from './vault';
import { freeAutomaticSnapshots } from './snapshots';
import {
  absorbStashedDrafts,
  deleteDraft,
  hasMeaningfulWork,
  isRecoverable,
  readDraft,
  readDrafts,
  makeDraft,
  putDraft,
  stashDraftSync,
  type DraftRecord,
} from './draft';

export type AutosaveStatus = 'idle' | 'saving' | 'saved' | 'error' | 'readonly';

/**
 * Asked before a different document replaces the open one. Resolves true to go
 * ahead (nothing unsaved, or the user saved / chose to discard), false to keep
 * the open project exactly as it is.
 */
export type ConfirmReplace = () => Promise<boolean>;

/** A file read and ready to open; `handle` only when it came from the native picker. */
export type PickedFile = Pick<OpenedFile, 'text'> & {
  handle: FsFileHandle | null;
  fileName: string | null;
  /** Set when the file had a password: it keeps it. */
  lock?: Lock;
};

/** An autosaved copy the user can go on with. */
export interface RecoverableDraft {
  draft: DraftRecord;
  /** Another tab is editing this project, so it can only be looked at here. */
  inUse: boolean;
}

export interface Persistence {
  status: AutosaveStatus;
  lastSavedAt: string | null;
  fileName: string | null;
  readOnly: boolean;
  error: string | null;
  /** Informational notice (e.g. an opened file was upgraded to a newer schema). */
  notice: string | null;
  dismissNotice(): void;
  /** Whether the look for autosaved work at launch has finished. */
  draftsRead: boolean;
  /** Autosaved work waiting for a decision, the newest first: one for each project. */
  recoverable: RecoverableDraft[];
  /** Look again: another tab may have saved, or been closed. Resolves with what there is. */
  refreshRecoverable(): Promise<RecoverableDraft[]>;
  /** Leave what is waiting where it is. It is offered again next time. */
  leaveRecoverable(): void;
  /** Save to this document's file (or pick one). Resolves whether the document is now saved. */
  save(): Promise<boolean>;
  saveAs(): Promise<boolean>;
  /** The open project's file has a password. */
  isProtected: boolean;
  /** Set (or, with null, remove) the password. Takes effect at the next save. */
  setLock(lock: Lock | null): void;
  /** Native picker. null when cancelled or failed (the error is surfaced). */
  pickFile(): Promise<PickedFile | null>;
  /**
   * Validate a file and, if it's sound and `confirm` agrees, make it the open
   * document. An invalid file is refused BEFORE anything is asked or replaced.
   */
  openFile(file: PickedFile, confirm?: ConfirmReplace): Promise<boolean>;
  /** openFile for text with no file handle (file-input fallback, first-run open). */
  openText(text: string, confirm?: ConfirmReplace, lock?: Lock): Promise<boolean>;
  /**
   * Whether opening this file would overwrite an autosaved copy from another session:
   * drafts are kept per project id, so another copy of the same project replaces it at
   * the next autosave. If so, that copy is now waiting in `recoverable`. False when the
   * file holds exactly what the draft does.
   */
  replacesDraft(file: PickedFile): Promise<boolean>;
  /** Go on with an autosaved copy. It becomes the open project. */
  recover(projectId: string): Promise<boolean>;
  /** Delete an autosaved copy for good. */
  discardDraft(projectId: string): Promise<void>;
  /** Forget the edit still waiting in the autosave debounce (the user chose Discard). */
  dropPendingAutosave(): void;
}

const AUTOSAVE_DEBOUNCE_MS = 800;

/** The resting status once nothing is pending. */
function settled(lastSavedAt: string | null): AutosaveStatus {
  return lastSavedAt ? 'saved' : 'idle';
}

function fmtTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** The slice of store state the saved document is built from. */
type DocumentState = Pick<ProjectStore, 'rev' | 'invariantsEnabled' | 'customRules' | 'rulesEnforced'>;

/**
 * Whether a store update changed what gets saved. The diagram bumps `rev`; the
 * declared rules (schema v6/v7) live beside the model and change without a rev
 * bump, so they're compared by reference too — otherwise declaring a rule wasn't
 * autosaved until the next diagram edit.
 */
export function documentChanged(s: DocumentState, prev: DocumentState): boolean {
  return (
    s.rev !== prev.rev ||
    s.invariantsEnabled !== prev.invariantsEnabled ||
    s.customRules !== prev.customRules ||
    s.rulesEnforced !== prev.rulesEnforced
  );
}

/** The file a document is bound to. Bound to ONE identity: New/Open/template drop it. */
interface FileBinding {
  identity: number;
  handle: FsFileHandle | null;
  fileName: string;
}

const STORAGE_BLOCKED =
  "This browser is blocking site storage, so settings won't be remembered and " +
  'autosave may be off. Save a .nexmap file to keep your work.';

/**
 * Orchestrates all persistence (eng review M4): debounced IndexedDB autosave gated
 * on holding the open project's lock, crash recovery on launch, and `.nexmap` save/open
 * with the FS Access write-back path plus download fallback.
 *
 * Tabs: this tab holds the lock of the project it has open (see locks.ts), from before the
 * project appears until its last write has landed. Another tab with the same project is
 * view-only; tabs with other projects are not affected. Nothing is written to a project's
 * draft without its lock.
 *
 * Document lifecycle (#17, #18, #19, #53): the store's `docIdentity` names the
 * open document and `docRevision` its exact state. The file binding belongs to
 * one identity, so a different document can never write into the previous one's
 * file; a save marks clean only the identity + revision it serialized; a pending
 * autosave is flushed before the document is swapped and on page hide, with a
 * synchronous localStorage stash for the unload case IndexedDB can't guarantee.
 */
export function usePersistence(): Persistence {
  const store = useProjectStore.getState;
  const readOnly = useProjectStore((s) => s.readOnly);
  const [status, setStatus] = useState<AutosaveStatus>('idle');
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [recoverable, setRecoverable] = useState<RecoverableDraft[]>([]);
  const [draftsRead, setDraftsRead] = useState(false);

  /** Inform the user when an opened file was upgraded to a newer schema (forward-only). */
  function noticeIfMigrated(migratedFrom: number | undefined) {
    if (migratedFrom == null) return;
    const upgraded =
      `Upgraded this file from schema v${migratedFrom} to v${SCHEMA_VERSION}. ` +
        `Older NexMap builds won't open it once you save — keep a copy of the original if you need it.`;
    // Losing work matters more than a format note: never replace the storage warning.
    setNotice(prefsPersistent() ? upgraded : `${STORAGE_BLOCKED} ${upgraded}`);
  }

  /**
   * Tell the user what a load had to repair (a removed outside image, a limited
   * rack height…). Without this the repair is silent and the next autosave makes
   * it permanent. `join` keeps the notice the same load just raised (upgraded, took over).
   */
  function noticeRepairs(
    result: { warnings?: string[]; repairs?: number },
    verb: string,
    join: boolean,
  ) {
    const summary = loadRepairSummary(result, verb);
    if (summary) setNotice((prev) => (join && prev ? `${summary} ${prev}` : summary));
  }

  const fileRef = useRef<FileBinding | null>(null);
  /**
   * The open document's password, bound to one identity like its file. 'ask': it had one, but
   * came back from an unprotected draft, so it must be chosen again before anything is saved.
   */
  const lockRef = useRef<{ identity: number; lock: Lock | 'ask' } | null>(null);
  const [isProtected, setIsProtected] = useState(false);
  const bindLock = useCallback(
    (lock: Lock | 'ask' | null) => {
      lockRef.current = lock ? { identity: store().docIdentity, lock } : null;
      activeLock.current = lock;
      setIsProtected(!!lock);
    },
    [store],
  );
  const boundLock = useCallback(
    () => (lockRef.current?.identity === store().docIdentity ? lockRef.current.lock : null),
    [store],
  );
  const genRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The file that holds, or held, the open document: from opening it, or from saving it. */
  const inFileRef = useRef<{ identity: number; name: string } | null>(null);
  /** The document identity whose edit is waiting in the debounce, if any. */
  const pendingRef = useRef<{ identity: number } | null>(null);
  /** For each project, the newest draft whose IndexedDB write isn't confirmed (in flight or failed). */
  const unconfirmedRef = useRef(new Map<string, DraftRecord>());
  /** Writes under way for each project: its lock is only let go once they have landed. */
  const writingRef = useRef(new Map<string, Promise<unknown>>());
  /** The open project and this tab's claim to it. */
  const holdRef = useRef<{ projectId: string; hold: ProjectHold } | null>(null);
  /** A claim made for the project that is about to be loaded. */
  const nextHoldRef = useRef<{ projectId: string; hold: ProjectHold } | null>(null);
  /** Projects that were open in this tab: their draft is this session's own, not a find. */
  const seenRef = useRef(new Set<string>());
  const lastSavedRef = useRef<string | null>(null);
  /**
   * The saved state this tab's document was taken from — the draft's updatedAt
   * when recovered, else when it was loaded. On takeover (#24) a newer draft of
   * the same project means the other tab kept working.
   */
  const baselineRef = useRef<string>(new Date().toISOString());
  /** A document change arrived while read-only (it couldn't be autosaved). */
  const skippedRef = useRef(false);
  const saveChainRef = useRef<Promise<unknown>>(Promise.resolve());

  /** Write a draft to IndexedDB, tracking it as unconfirmed until it lands. */
  const writeDraft = useCallback((draft: DraftRecord): Promise<void> => {
    const id = draft.projectId;
    const unconfirmed = unconfirmedRef.current;
    const hold = holdRef.current?.projectId === id ? holdRef.current.hold : null;
    const isOpen = () => holdRef.current?.projectId === id;
    unconfirmed.set(id, draft);
    const run = async () => {
      // Right after a new project starts its lock may still be on the way.
      if (hold && !hold.held && !(await hold.first)) return;
      let result = await putDraft(draft);
      // Full: autosave matters more than version history, so make room and try once more
      // (unless a newer draft is already on its way).
      if (!result.ok && result.reason === 'quota') {
        const freed = await freeAutomaticSnapshots();
        if (freed > 0 && unconfirmed.get(id) === draft) result = await putDraft(draft);
      }
      if (result.ok && unconfirmed.get(id) === draft) unconfirmed.delete(id);
      if (!isOpen()) {
        // The project was replaced meanwhile, so nothing will write this one again.
        if (!result.ok && unconfirmed.get(id) === draft) {
          if (stashDraftSync(draft)) unconfirmed.delete(id);
          else setError(`The last changes to “${draft.name}” could not be autosaved. ${result.message}`);
        }
        return;
      }
      if (pendingRef.current) return; // a newer edit is queued — still "Saving…"
      if (result.ok) {
        lastSavedRef.current = draft.updatedAt;
        setLastSavedAt(draft.updatedAt);
        if (hasMeaningfulWork(draft.doc)) keepStorageQuietly();
        setStatus(store().readOnly ? 'readonly' : 'saved');
        setError(null);
      } else {
        setStatus('error');
        setError(result.message);
      }
    };
    const before = writingRef.current.get(id);
    const done = (before ? before.then(run) : run()).catch(() => undefined);
    writingRef.current.set(id, done);
    void done.then(() => {
      if (writingRef.current.get(id) === done) writingRef.current.delete(id);
    });
    return done;
  }, [store]);

  /**
   * Serialize the pending edit NOW (synchronously — the caller may be about to
   * swap the document or unload) and start its write.
   */
  const flushPending = useCallback(() => {
    const pending = pendingRef.current;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    if (!pending || store().docIdentity !== pending.identity) {
      pendingRef.current = null;
      return;
    }
    genRef.current += 1;
    const inFile = !store().dirty && inFileRef.current?.identity === pending.identity ? inFileRef.current.name : undefined;
    const draft = makeDraft(store().getDocument(), genRef.current, new Date().toISOString(), !!boundLock(), inFile);
    void writeDraft(draft);
    // Last: a page that is closing can be stopped anywhere above, and then tries again.
    pendingRef.current = null;
  }, [boundLock, store, writeDraft]);

  const schedule = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    pendingRef.current = { identity: store().docIdentity };
    setStatus('saving');
    timerRef.current = setTimeout(flushPending, AUTOSAVE_DEBOUNCE_MS);
  }, [flushPending, store]);

  const dropPendingAutosave = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    pendingRef.current = null;
    setStatus(store().readOnly ? 'readonly' : settled(lastSavedRef.current));
  }, [store]);

  /** Bind the just-loaded document to its file (or to none). */
  const bindFile = useCallback(
    (handle: FsFileHandle | null, name: string | null) => {
      if (name) {
        fileRef.current = { identity: store().docIdentity, handle, fileName: name };
        setFileName(name);
      } else {
        fileRef.current = null;
        setFileName(null);
      }
    },
    [store],
  );

  /** Stop autosaving: this tab doesn't have the project. */
  const goReadOnly = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    pendingRef.current = null;
    store().setReadOnly(true);
    setStatus('readonly');
  }, [store]);

  /**
   * Takeover (#24): the tab that had this project let it go, so this one may edit it. It
   * stays view-only until it has the other tab's latest autosave, so nothing older can be
   * edited, let alone written over it.
   */
  const takeOver = useCallback(async (hold: ProjectHold) => {
    const projectId = holdRef.current!.projectId;
    const identity = store().docIdentity;
    const read = await readDraft(projectId);
    if (holdRef.current?.hold !== hold || !hold.held || store().docIdentity !== identity) return; // moved on
    const latest = read.ok ? read.value : null;
    const newer = latest && latest.updatedAt > baselineRef.current ? latest : null;
    const result = newer && migrateDocument(newer.doc);
    if (!read.ok || (result && !result.ok)) {
      setNotice(
        'The other tab is closed, but its latest autosave could not be read. This tab stays view-only so that nothing is overwritten. Reload the page to try again.',
      );
      return;
    }
    if (newer && result?.ok) {
      const binding = fileRef.current;
      const lock = boundLock() ?? (newer.protected ? 'ask' : null);
      store().loadDoc(result.doc);
      bindLock(lock);
      baselineRef.current = newer.updatedAt;
      if (binding?.identity === identity) bindFile(binding.handle, binding.fileName);
      setNotice('You can edit in this tab now. It has the latest autosave from the other tab.');
      noticeRepairs(result, 'Loaded', true);
    }
    seenRef.current.add(projectId);
    store().setReadOnly(false);
    setStatus(settled(lastSavedRef.current));
    // A change that slipped in while it was view-only.
    if (skippedRef.current && !newer) schedule();
    skippedRef.current = false;
    // noticeRepairs only calls a state setter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bindFile, bindLock, boundLock, schedule, store]);
  const takeOverRef = useRef(takeOver);
  takeOverRef.current = takeOver;

  /** Claim a project: the claim this tab has already, or a new one. */
  const claim = useCallback((projectId: string): ProjectHold => {
    if (holdRef.current?.projectId === projectId) return holdRef.current.hold;
    const hold: ProjectHold = holdProject(projectId, () => {
      if (holdRef.current?.hold === hold) void takeOverRef.current(hold);
    });
    return hold;
  }, []);

  /** Let go of a claim that isn't the open project's. */
  const dropClaim = useCallback((hold: ProjectHold) => {
    if (holdRef.current?.hold !== hold) void hold.release();
  }, []);

  /** This project is now the open one: keep its claim, and let the last one go once it is written. */
  const adopt = useCallback((projectId: string) => {
    const last = holdRef.current;
    const ready = nextHoldRef.current?.projectId === projectId ? nextHoldRef.current.hold : null;
    nextHoldRef.current = null;
    if (!ready || ready.held) seenRef.current.add(projectId);
    if (last?.projectId === projectId) {
      if (ready && ready !== last.hold) void ready.release();
      return;
    }
    const hold = ready ?? claim(projectId);
    holdRef.current = { projectId, hold };
    if (last) {
      const written = writingRef.current.get(last.projectId) ?? Promise.resolve();
      void written.then(() => last.hold.release());
    }
    if (ready) return; // whoever claimed it has set the mode
    // A project made just now has an id nobody else can have, so it can be edited at once.
    if (store().readOnly) store().setReadOnly(false);
    void hold.first.then((held) => {
      if (!held && holdRef.current?.hold === hold) goReadOnly();
    });
  }, [claim, goReadOnly, store]);

  // The project that is open when the app starts, and letting go when it is closed.
  useEffect(() => {
    adopt(store().getDocument().project.id);
    return () => {
      void holdRef.current?.hold.release();
      holdRef.current = null;
    };
  }, [adopt, store]);

  const refreshRecoverable = useCallback(async (): Promise<RecoverableDraft[]> => {
    const [read, inUse] = await Promise.all([readDrafts(), projectsInUse()]);
    if (!read.ok) {
      setNotice(
        "Couldn't read autosaved drafts in this browser — if you had unsaved work, reload to try again.",
      );
      return [];
    }
    const open = holdRef.current?.projectId;
    const found = read.value
      .filter((d) => d.projectId !== open)
      .map((draft) => ({ draft, inUse: inUse.has(draft.projectId) }));
    setRecoverable(found);
    return found;
  }, []);

  // Look for autosaved work once, at launch (after folding in what unloads left behind).
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await absorbStashedDrafts();
      if (cancelled) return;
      await refreshRecoverable();
      if (!cancelled) setDraftsRead(true);
    })();
    if (!prefsPersistent()) setNotice(STORAGE_BLOCKED);
    return () => {
      cancelled = true;
    };
  }, [refreshRecoverable]);

  // While some of it is waiting, another tab may save, close or discard it.
  const waiting = recoverable.length > 0;
  useEffect(() => {
    if (!waiting) return;
    const look = () => {
      if (document.visibilityState === 'visible') void refreshRecoverable();
    };
    window.addEventListener('focus', look);
    document.addEventListener('visibilitychange', look);
    return () => {
      window.removeEventListener('focus', look);
      document.removeEventListener('visibilitychange', look);
    };
  }, [waiting, refreshRecoverable]);

  // Debounced autosave on any document change, gated on the writer role.
  useEffect(() => {
    const unsub = useProjectStore.subscribe((s, prev) => {
      // A sample is never kept, and what is open behind it is not touched meanwhile.
      if (s.sample || prev.sample) return;
      const swapped = s.docIdentity !== prev.docIdentity;
      if (swapped) {
        // A different document: its file binding (if any) is set by whoever loaded
        // it, right after loadDoc — never inherited from the previous document.
        if (fileRef.current && fileRef.current.identity !== s.docIdentity) {
          fileRef.current = null;
          setFileName(null);
        }
        if (lockRef.current && lockRef.current.identity !== s.docIdentity) {
          lockRef.current = null;
          activeLock.current = null;
          setIsProtected(false);
        }
        baselineRef.current = new Date().toISOString();
        adopt(store().getDocument().project.id);
      }
      if (!documentChanged(s, prev)) return;
      if (store().readOnly) {
        if (!swapped) skippedRef.current = true;
        return;
      }
      schedule();
    });
    // The outgoing document's pending edit is serialized before the swap.
    const unswap = onBeforeDocumentSwap(flushPending);
    return () => {
      unsub();
      unswap();
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [adopt, flushPending, schedule, store]);

  // Page lifecycle (#53): flush a pending edit when the page is hidden or unloads.
  useEffect(() => {
    /** Put aside every edit not yet confirmed in IndexedDB. False if one couldn't be. */
    const stashUnconfirmed = (): boolean => {
      if (pendingRef.current) flushPending();
      return [...unconfirmedRef.current.values()].map((d) => stashDraftSync(d)).every(Boolean);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushPending();
    };
    /**
     * Firefox stops whatever script is running at the moment it leaves a page, so this can be
     * cut off anywhere. It does that once: the same again, as a second listener, does the rest.
     */
    let stashed = false;
    const onPageHide = () => {
      if (stashed) return;
      stashUnconfirmed();
      stashed = true;
    };
    const onPageHideAgain = () => onPageHide();
    // The page can come back from the browser's back-forward cache, and be left again.
    const onPageShow = () => void (stashed = false);
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      // The IndexedDB write may not finish before teardown; the sync stash is the
      // safety net. If even that fails, ask before leaving instead of losing it.
      if (!stashUnconfirmed()) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pagehide', onPageHideAgain);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pagehide', onPageHideAgain);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [flushPending]);

  const writeFile = useCallback(
    (forcePicker: boolean): Promise<boolean> => {
      const run = async (): Promise<boolean> => {
        // Capture exactly what this save writes: which document, at which revision.
        const s = store();
        if (s.sample) {
          s.setFlash('This is a sample to try things on, so it is not saved. Your own work is as you left it.');
          return false;
        }
        const identity = s.docIdentity;
        const revision = s.docRevision;
        const doc = s.getDocument();
        const bound = fileRef.current?.identity === identity ? fileRef.current : null;
        const handle = !forcePicker && canWriteBack && bound?.handle ? bound.handle : null;
        try {
          let lock = boundLock();
          if (lock === 'ask') {
            // Never quietly write the plain project where a protected one belongs.
            lock = await askNewLock('This project had a password, which the recovered copy doesn\u2019t. Choose one before saving.');
            if (!lock) return false;
            if (store().docIdentity === identity) bindLock(lock);
          }
          const result = await saveDocument(doc, handle, undefined, lock);
          if (store().docIdentity !== identity) {
            // The project changed while the picker or write was pending: the file
            // holds the project that was open when Save began. Don't bind it to,
            // or mark clean, the one open now.
            setNotice(`Saved “${doc.project.name}” to ${result.fileName}.`);
            return false;
          }
          fileRef.current = { identity, handle: result.handle, fileName: result.fileName };
          setFileName(result.fileName);
          setError(null);
          // Edits made while the write was pending keep the document dirty.
          inFileRef.current = { identity, name: result.fileName };
          const saved = store().markSaved({ identity, revision });
          if (saved && !store().readOnly) {
            // So that the autosave says a file holds it too.
            pendingRef.current = { identity };
            flushPending();
          }
          return saved;
        } catch (e) {
          // User cancelling the picker throws AbortError — not an error to surface.
          if ((e as DOMException)?.name !== 'AbortError') {
            setError((e as Error).message ?? 'Save failed.');
          }
          return false;
        }
      };
      // Saves run one at a time, in order, so an older write can't land last.
      const next = saveChainRef.current.then(run, run);
      saveChainRef.current = next.catch(() => undefined);
      return next;
    },
    [bindLock, boundLock, flushPending, store],
  );

  const save = useCallback(() => writeFile(false), [writeFile]);
  const saveAs = useCallback(() => writeFile(true), [writeFile]);

  const pickFile = useCallback(async (): Promise<PickedFile | null> => {
    try {
      return await openWithPicker();
    } catch (e) {
      if ((e as DOMException)?.name !== 'AbortError') {
        setError((e as Error).message ?? 'Open failed.');
      }
      return null;
    }
  }, []);

  const openFile = useCallback(
    async (file: PickedFile, confirm?: ConfirmReplace): Promise<boolean> => {
      // Validate first: a bad file is refused without asking or touching anything.
      const result = loadDocument(file.text);
      if (!result.ok) {
        // Not a fault, just the wrong app: a notice to dismiss, not a lasting error.
        if (result.reason === 'desktop') store().setFlash(result.message);
        else setError(result.message);
        return false;
      }
      const projectId = result.doc.project.id;
      const hold = claim(projectId);
      const held = hold.held || (await hold.first);
      if (confirm && !(await confirm())) {
        dropClaim(hold);
        return false;
      }
      const wasReadOnly = store().readOnly;
      try {
        nextHoldRef.current = { projectId, hold };
        // Before it is loaded, so that a project of another tab is never editable here.
        store().setReadOnly(!held);
        store().loadDoc(result.doc);
        setStatus((now) => (store().readOnly ? 'readonly' : now === 'readonly' ? 'idle' : now));
      } catch {
        // loadDoc changes nothing when it throws: the open project keeps its file.
        nextHoldRef.current = null;
        store().setReadOnly(wasReadOnly);
        dropClaim(hold);
        setError('This file is damaged and could not be opened.');
        return false;
      }
      bindFile(file.handle, file.handle ? file.fileName : null);
      bindLock(file.lock ?? null);
      inFileRef.current = { identity: store().docIdentity, name: file.fileName ?? 'a file' };
      if (!held) {
        // The other tab's autosave is newer work than any file, however old it is.
        baselineRef.current = '';
        if (hold.held) void takeOverRef.current(hold); // let go of while the file was opening
      }
      setRecoverable([]);
      setError(null);
      noticeIfMigrated(result.migratedFrom);
      noticeRepairs(result, 'Opened', result.migratedFrom != null);
      return true;
    },
    // noticeIfMigrated only calls a state setter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bindFile, bindLock, claim, dropClaim, store],
  );

  const openText = useCallback(
    (text: string, confirm?: ConfirmReplace, lock?: Lock) =>
      openFile({ text, handle: null, fileName: null, lock }, confirm),
    [openFile],
  );

  const replacesDraft = useCallback(
    async (file: PickedFile): Promise<boolean> => {
      const opening = loadDocument(file.text);
      if (!opening.ok) return false;
      const projectId = opening.doc.project.id;
      if (seenRef.current.has(projectId)) return false;
      const read = await readDraft(projectId);
      if (!read.ok || !isRecoverable(read.value)) return false;
      // Another tab's live work: the file opens view-only here, which overwrites nothing.
      if ((await projectsInUse()).has(projectId)) return false;
      const found = migrateDocument(read.value.doc);
      if (!found.ok || sameDocument(found.doc, opening.doc)) return false;
      setRecoverable([{ draft: read.value, inUse: false }]);
      return true;
    },
    [],
  );

  const leaveRecoverable = useCallback(() => setRecoverable([]), []);

  const recoveringRef = useRef(false);
  const recoverOne = useCallback(async (projectId: string): Promise<boolean> => {
    const hold = claim(projectId);
    const held = hold.held || (await hold.first);
    // Read it again now that it is ours: the tab that had it may have gone on working.
    const read = await readDraft(projectId);
    const draft = read.ok ? read.value : (recoverable.find((r) => r.draft.projectId === projectId)?.draft ?? null);
    const fail = () => {
      dropClaim(hold);
      return false;
    };
    if (!draft) {
      setNotice('That copy is no longer here. It was discarded in another tab.');
      await refreshRecoverable();
      return fail();
    }
    // Drafts can predate the current schema too: migrate + validate like a file.
    const result = migrateDocument(draft.doc);
    if (!result.ok) {
      if (result.reason === 'desktop') store().setFlash(result.message);
      else setError(`This draft can't be recovered — ${result.message}`);
      return fail();
    }
    const wasReadOnly = store().readOnly;
    try {
      nextHoldRef.current = { projectId, hold };
      store().setReadOnly(!held);
      store().loadDoc(result.doc);
    } catch {
      nextHoldRef.current = null;
      store().setReadOnly(wasReadOnly);
      setError('This draft is damaged and could not be recovered.');
      return fail();
    }
    // No file holds this work yet. A view-only tab has nothing of its own to save.
    if (!store().readOnly) store().markUnsaved();
    else setStatus('readonly');
    bindLock(draft.protected ? 'ask' : null);
    baselineRef.current = draft.updatedAt;
    if (!held && hold.held) void takeOverRef.current(hold); // let go of while we read it
    setRecoverable([]);
    noticeRepairs(result, 'Recovered', false);
    return true;
    // noticeRepairs only calls a state setter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bindLock, claim, dropClaim, recoverable, refreshRecoverable, store]);

  /** A second click while the first is under way must not compete with it for the project. */
  const recover = useCallback(async (projectId: string): Promise<boolean> => {
    if (recoveringRef.current) return false;
    recoveringRef.current = true;
    try {
      return await recoverOne(projectId);
    } finally {
      recoveringRef.current = false;
    }
  }, [recoverOne]);

  const discardDraft = useCallback(async (projectId: string) => {
    // A draft belongs to the tab that's writing it; no other tab can delete it.
    const hold = claim(projectId);
    if (!hold.held && !(await hold.first)) {
      setNotice('This project is open in another tab. Close it there to discard this copy.');
      setRecoverable((all) => all.map((r) => (r.draft.projectId === projectId ? { ...r, inUse: true } : r)));
    } else if (await deleteDraft(projectId)) {
      setRecoverable((all) => all.filter((r) => r.draft.projectId !== projectId));
    } else {
      setNotice("The browser didn't delete this copy. Reload the page and try again.");
    }
    dropClaim(hold);
  }, [claim, dropClaim]);

  const setLock = useCallback(
    (lock: Lock | null) => {
      bindLock(lock);
      // The file on disk still is as it was: changing the password is a change to save.
      store().markUnsaved();
    },
    [bindLock, store],
  );

  return {
    isProtected,
    setLock,
    status: readOnly ? 'readonly' : status,
    lastSavedAt: lastSavedAt ? fmtTime(lastSavedAt) : null,
    fileName,
    readOnly,
    error,
    notice,
    dismissNotice: () => setNotice(null),
    draftsRead,
    recoverable,
    refreshRecoverable,
    leaveRecoverable,
    save,
    saveAs,
    pickFile,
    openFile,
    openText,
    replacesDraft,
    recover,
    discardDraft,
    dropPendingAutosave,
  };
}
