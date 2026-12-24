import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useProjectStore } from '@/store/projectStore';
import { diffDocuments, type DesignDiff } from '@/model/designDiff';
import { loadRepairSummary } from '@/model/migrate';
import type { NexMapDocument } from '@/model/types';
import { buildDiagramSvg } from '@/io/export/diagram';
import { buildRackRowSvg } from '@/rack/buildRackSvg';
import { loadSpriteData } from '@/canvas/sprites';
import { saveDocument } from '@/persistence/fsaccess';
import { hasMeaningfulWork } from '@/persistence/draft';
import {
  deleteSnapshot,
  listSnapshots,
  onSnapshotsChanged,
  readSnapshot,
  rememberChanges,
  renameSnapshot,
  saveSnapshot,
} from '@/persistence/snapshots';
import {
  MAX_NAME,
  formatBytes,
  groupByDay,
  isNamed,
  versionTitle,
  type Miniature,
  type SnapshotMeta,
} from '@/persistence/snapshotModel';
import { lockForCopy } from '@/persistence/passwordPrompt';
import { NexIcon } from '@/ui/icons/NexIcon';
import { CompareDialog } from './CompareDialog';
import { useModalDialog } from './useModalDialog';
import styles from './HistoryDialog.module.css';

/** Above this many devices the preview is the plain miniature: a full drawing would stall. */
const FULL_PREVIEW_DEVICES = 800;
const SHOWN_CHANGES = 8;
const MARK = { added: '+', removed: '−', changed: '~' } as const;

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const dateTime = (iso: string) =>
  new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

const describeDiff = (d: DesignDiff) =>
  d.identical && d.moved === 0 ? 'Only looks or layout changed' : d.summary;

/** What the selected version turned out to hold. */
type Opened =
  | { id: string; ok: true; doc: NexMapDocument; repairs: string | null }
  | { id: string; ok: false; message: string };

/**
 * Version history: every version of the open project kept in this browser. Restoring
 * is an edit (one undo step) and keeps a copy of the current design first, so it can
 * always be taken back; the project's file changes only when the user saves.
 */
export function HistoryDialog({
  designer,
  fileName,
  onClose,
}: {
  designer: 'network' | 'rack' | null;
  fileName: string | null;
  onClose: () => void;
}) {
  const { titleId, dialogProps } = useModalDialog(onClose);
  const store = useProjectStore.getState;
  const readOnly = useProjectStore((s) => s.readOnly);
  const projectId = useMemo(() => store().getDocument().project.id, [store]);

  const [list, setList] = useState<SnapshotMeta[] | null>(null);
  const [bytes, setBytes] = useState(0);
  const [listError, setListError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** Narrow windows show the list or the chosen version, not both. */
  const [showDetail, setShowDetail] = useState(false);
  const [namedOnly, setNamedOnly] = useState(false);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [comparing, setComparing] = useState<{ doc: NexMapDocument; label: string } | null>(null);
  /** Set when the current design couldn't be kept, so Restore asks first. */
  const [unsafeRestore, setUnsafeRestore] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [changes, setChanges] = useState<Record<string, string>>({});
  const listRef = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    const r = await listSnapshots(projectId);
    if (!r.ok) {
      setListError(r.message);
      setList([]);
      return;
    }
    setListError(null);
    setList(r.value.versions);
    setBytes(r.value.bytes);
  }, [projectId]);
  useEffect(() => {
    void refresh();
    return onSnapshotsChanged(() => void refresh());
  }, [refresh]);

  const shown = useMemo(
    () => (list ?? []).filter((m) => !namedOnly || isNamed(m)),
    [list, namedOnly],
  );
  const groups = useMemo(() => groupByDay(shown), [shown]);
  const selected = shown.find((m) => m.id === selectedId) ?? shown[0] ?? null;
  const previous = useMemo(() => {
    const i = list && selected ? list.findIndex((m) => m.id === selected.id) : -1;
    return i >= 0 ? (list![i + 1] ?? null) : null;
  }, [list, selected]);

  // A different version: forget half-made choices about the last one.
  const currentId = selected?.id ?? null;
  useEffect(() => {
    setConfirmDelete(false);
    setRenaming(null);
    setUnsafeRestore(null);
  }, [currentId]);

  // Read the selected version (through the same checks as opening a file).
  useEffect(() => {
    if (!currentId) return;
    let stale = false;
    void readSnapshot(currentId).then((r) => {
      if (stale) return;
      setOpened(
        r.ok
          ? { id: currentId, ok: true, doc: r.doc, repairs: loadRepairSummary(r, 'Opened') }
          : { id: currentId, ok: false, message: r.message },
      );
    });
    return () => {
      stale = true;
    };
  }, [currentId]);
  const open = opened && opened.id === currentId ? opened : null;

  // "What changed since the version before", newest first, one at a time in between
  // frames. Kept with the version, so it's worked out once.
  useEffect(() => {
    if (!list || list.length < 2) return;
    let stop = false;
    void (async () => {
      let carried: { id: string; doc: NexMapDocument } | null = null;
      const docOf = async (id: string) => {
        if (carried?.id === id) return carried.doc;
        const r = await readSnapshot(id);
        return r.ok ? r.doc : null;
      };
      for (let i = 0; i + 1 < list.length && !stop; i++) {
        const m = list[i]!;
        const before = list[i + 1]!;
        if (m.changes?.since === before.id) continue;
        const [a, b] = [await docOf(before.id), await docOf(m.id)];
        carried = a ? { id: before.id, doc: a } : null;
        if (stop) return;
        if (a && b) {
          const text = describeDiff(diffDocuments(a, b));
          setChanges((c) => ({ ...c, [`${before.id}>${m.id}`]: text }));
          if (!store().readOnly) rememberChanges(m.id, { since: before.id, text });
        }
        await new Promise((r) => setTimeout(r, 0));
      }
    })();
    return () => {
      stop = true;
    };
  }, [list, store]);

  const changeText = (m: SnapshotMeta): string | null => {
    const before = list?.[list.findIndex((x) => x.id === m.id) + 1];
    if (!before) return null;
    return m.changes?.since === before.id ? m.changes.text : (changes[`${before.id}>${m.id}`] ?? null);
  };

  async function saveNow(e: FormEvent) {
    e.preventDefault();
    const doc = store().getDocument();
    if (!hasMeaningfulWork(doc)) {
      setMessage('There is nothing in this design to save yet.');
      return;
    }
    setBusy(true);
    const name = newName.trim() || `Version of ${dateTime(new Date().toISOString())}`;
    const r = await saveSnapshot(doc, { reason: 'named', name });
    setBusy(false);
    setMessage(r.ok ? null : r.message);
    if (r.ok) {
      setNewName('');
      setSelectedId(r.value);
    }
  }

  async function restore(force = false) {
    if (!selected || !open?.ok || readOnly || busy) return;
    if (!force) {
      setBusy(true);
      const current = store().getDocument();
      const kept = hasMeaningfulWork(current)
        ? await saveSnapshot(current, { reason: 'before-restore' })
        : ({ ok: true } as const);
      setBusy(false);
      if (!kept.ok) {
        setUnsafeRestore(kept.message);
        return;
      }
    }
    if (store().readOnly) return; // another tab took over meanwhile
    store().restoreVersion(open.doc);
    store().setFlash(
      `Restored “${versionTitle(selected)}”. Undo takes it back.` +
        (fileName ? ` ${fileName} stays as it was until you save.` : ''),
    );
    onClose();
  }

  async function saveCopy() {
    if (!selected || !open?.ok) return;
    const at = new Date(selected.createdAt);
    const p = (n: number) => String(n).padStart(2, '0');
    const stamp = `${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())} ${p(at.getHours())}.${p(at.getMinutes())}`;
    const base = `${open.doc.project.name.slice(0, 40)} - ${(selected.name ?? '').slice(0, 20)} ${stamp}`;
    const kept = await lockForCopy();
    if (!kept) return;
    try {
      const saved = await saveDocument(open.doc, null, base.replace(/\s+/g, ' '), kept.lock);
      setMessage(`Saved a copy as ${saved.fileName}. This project still saves to its own file.`);
    } catch (err) {
      if ((err as DOMException)?.name !== 'AbortError') setMessage('The copy could not be saved.');
    }
  }

  async function remove() {
    if (!selected) return;
    const i = shown.findIndex((m) => m.id === selected.id);
    const next = shown[i + 1] ?? shown[i - 1] ?? null;
    const r = await deleteSnapshot(selected.id);
    if (!r.ok) return setMessage(r.message);
    setSelectedId(next?.id ?? null);
    setShowDetail(false);
    setConfirmDelete(false);
    refocus();
  }

  /** The control in use is about to go: keep the keyboard inside the dialog. */
  function refocus() {
    dialogProps.ref.current?.focus();
  }

  async function rename(e: FormEvent) {
    e.preventDefault();
    if (selected && renaming?.trim()) {
      const r = await renameSnapshot(selected.id, renaming);
      if (!r.ok) setMessage(r.message);
    }
    refocus();
    setRenaming(null);
  }

  function onListKey(e: KeyboardEvent) {
    const i = shown.findIndex((m) => m.id === currentId);
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: shown.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const m = shown[to];
    if (!m) return;
    setSelectedId(m.id);
    listRef.current?.querySelector<HTMLElement>(`[data-version="${m.id}"]`)?.focus();
  }

  const lockedTip = readOnly ? 'This project is open in another tab, so this tab is view-only.' : undefined;

  return (
    <>
      <div className={styles.overlay} onClick={onClose}>
        <div
          className={`${styles.dialog} ${showDetail ? styles.detailOpen : ''}`}
          {...dialogProps}
          onClick={(e) => e.stopPropagation()}
        >
          <div className={styles.head}>
            <h2 id={titleId}>Version history</h2>
            <button className={styles.close} onClick={onClose} aria-label="Close">
              <NexIcon name="close" />
            </button>
          </div>

          {(message || listError) && (
            <div className={styles.message} role="status">
              <span>{message ?? listError}</span>
              {message && (
                <button className={styles.link} onClick={() => setMessage(null)}>
                  Dismiss
                </button>
              )}
            </div>
          )}

          <div className={styles.body}>
            <div className={styles.side}>
              <form className={styles.saveRow} onSubmit={(e) => void saveNow(e)}>
                <input
                  value={newName}
                  maxLength={MAX_NAME}
                  disabled={readOnly}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Name this version"
                  aria-label="Name for a new version"
                />
                <button
                  type="submit"
                  className={`${styles.btn} ${styles.primary}`}
                  disabled={readOnly || busy}
                  title={lockedTip ?? 'Keep the design as it is now'}
                >
                  Save version
                </button>
              </form>

              {list && list.length > 0 && (
                <div className={styles.filter} role="group" aria-label="Show">
                  {[false, true].map((named) => (
                    <button
                      key={String(named)}
                      type="button"
                      aria-pressed={namedOnly === named}
                      className={namedOnly === named ? styles.on : ''}
                      onClick={() => setNamedOnly(named)}
                    >
                      {named ? 'Named' : 'All'}
                    </button>
                  ))}
                </div>
              )}

              <div className={styles.list} ref={listRef} onKeyDown={onListKey}>
                {!list && <p className={styles.muted}>Loading…</p>}
                {list?.length === 0 && !listError && (
                  <p className={styles.muted}>
                    No versions yet. NexMap keeps one now and then while you work, and before big
                    changes such as an import. Save one yourself at any time.
                  </p>
                )}
                {list && list.length > 0 && shown.length === 0 && (
                  <p className={styles.muted}>No named versions yet.</p>
                )}
                {groups.map((g) => (
                  <section key={g.label} aria-label={g.label}>
                    <h3>{g.label}</h3>
                    {g.items.map((m) => {
                      const text = changeText(m);
                      const on = m.id === currentId;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          data-version={m.id}
                          className={`${styles.item} ${on ? styles.itemOn : ''}`}
                          aria-current={on || undefined}
                          tabIndex={on ? 0 : -1}
                          onClick={() => {
                            setSelectedId(m.id);
                            setShowDetail(true);
                          }}
                        >
                          <Mini mini={m.mini} className={styles.thumb} />
                          <span className={styles.itemText}>
                            <span className={styles.itemTop}>
                              <span className={isNamed(m) ? styles.named : styles.title}>
                                {versionTitle(m)}
                              </span>
                              <span className={styles.time}>{time(m.createdAt)}</span>
                            </span>
                            <span className={styles.sub}>{m.holds}</span>
                            {text && <span className={styles.sub}>{text}</span>}
                          </span>
                        </button>
                      );
                    })}
                  </section>
                ))}
              </div>
            </div>

            <div className={styles.detail}>
              {selected ? (
                <>
                  <button
                    type="button"
                    className={`${styles.link} ${styles.back}`}
                    onClick={() => setShowDetail(false)}
                  >
                    ← All versions
                  </button>
                  <div className={styles.titleRow}>
                    {renaming === null ? (
                      <>
                        <div className={styles.titleText}>
                          <h3>{versionTitle(selected)}</h3>
                          <p className={styles.muted}>
                            {dateTime(selected.createdAt)} · {selected.holds}
                          </p>
                        </div>
                        <button
                          type="button"
                          className={styles.btn}
                          disabled={readOnly}
                          title={lockedTip ?? 'Named versions are kept until you delete them'}
                          onClick={() => setRenaming(selected.name ?? '')}
                        >
                          {isNamed(selected) ? 'Rename' : 'Name it'}
                        </button>
                      </>
                    ) : (
                      <form className={styles.saveRow} onSubmit={(e) => void rename(e)}>
                        <input
                          autoFocus
                          value={renaming}
                          maxLength={MAX_NAME}
                          aria-label="Version name"
                          onChange={(e) => setRenaming(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key !== 'Escape') return;
                            e.stopPropagation(); // leaves the field, not the dialog
                            refocus();
                            setRenaming(null);
                          }}
                        />
                        <button type="submit" className={styles.btn} disabled={!renaming.trim()}>
                          Save name
                        </button>
                      </form>
                    )}
                  </div>

                  <Preview meta={selected} doc={open?.ok ? open.doc : null} rack={designer === 'rack'} />

                  {open && !open.ok && (
                    <p className={styles.error} role="alert">
                      {open.message}
                    </p>
                  )}
                  {open?.ok && open.repairs && <p className={styles.muted}>{open.repairs}</p>}
                  {open?.ok && <Changes doc={open.doc} previous={previous} />}
                </>
              ) : (
                <div className={styles.empty}>
                  <NexIcon name="history" size={28} />
                  <p>Pick a version to see it, compare it or bring it back.</p>
                </div>
              )}
            </div>
          </div>

          {selected && (
            <div className={styles.actions}>
              {unsafeRestore ? (
                <>
                  <p>
                    The current design couldn’t be kept first. {unsafeRestore} You can still undo the
                    restore while this tab stays open.
                  </p>
                  <button type="button" className={styles.btn} onClick={() => setUnsafeRestore(null)}>
                    Cancel
                  </button>
                  <button type="button" className={styles.btn} onClick={() => void restore(true)}>
                    Restore anyway
                  </button>
                </>
              ) : confirmDelete ? (
                <>
                  <p>Delete “{versionTitle(selected)}”? This can’t be undone.</p>
                  <button
                    type="button"
                    autoFocus
                    className={styles.btn}
                    onClick={() => {
                      refocus();
                      setConfirmDelete(false);
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.danger}`}
                    onClick={() => void remove()}
                  >
                    Delete version
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.deleteBtn}`}
                    disabled={readOnly}
                    title={lockedTip}
                    onClick={() => setConfirmDelete(true)}
                  >
                    Delete
                  </button>
                  <button type="button" className={styles.btn} disabled={!open?.ok} onClick={() => void saveCopy()}>
                    Save a copy as file
                  </button>
                  <button
                    type="button"
                    className={styles.btn}
                    disabled={!open?.ok}
                    onClick={() =>
                      open?.ok &&
                      setComparing({
                        doc: open.doc,
                        label: `${versionTitle(selected)}, ${dateTime(selected.createdAt)}`,
                      })
                    }
                  >
                    Compare with current
                  </button>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.primary}`}
                    disabled={!open?.ok || readOnly || busy}
                    title={lockedTip ?? 'The current design is kept in the history first'}
                    onClick={() => void restore()}
                  >
                    Restore
                  </button>
                </>
              )}
            </div>
          )}
          <p className={styles.privacy}>
            <NexIcon name="lock" size={13} />
            <span>
              Kept only in this browser on this device, not in your .nexmap file. Older automatic
              versions are cleared over time; named ones stay until you delete them or clear browser
              data.
              {list && list.length > 0 && ` Using ${formatBytes(bytes)}.`}
            </span>
          </p>
        </div>
      </div>
      {comparing && (
        <CompareDialog version={comparing} onClose={() => setComparing(null)} onJump={onClose} />
      )}
    </>
  );
}

/** The version's drawing: the real export render, or the miniature while it loads. */
function Preview({ meta, doc, rack }: { meta: SnapshotMeta; doc: NexMapDocument | null; rack: boolean }) {
  const [image, setImage] = useState<{ id: string; url: string } | null>(null);
  useEffect(() => {
    if (!doc || doc.devices.length > FULL_PREVIEW_DEVICES) return;
    let stale = false;
    void (async () => {
      try {
        const asRack = doc.racks.length > 0 && rack;
        const svg = asRack
          ? buildRackRowSvg(doc.racks, doc.devices, doc.rackCables, {
              background: '#ffffff',
              ghostOpposite: true,
              hideCableLabels: true,
            })
          : buildDiagramSvg(
              { devices: doc.devices, links: doc.links, objects: doc.objects, projectName: doc.project.name },
              {
                background: '#ffffff',
                includeLabels: true,
                sprites: await loadSpriteData(doc.devices, 'hero').catch(() => undefined),
              },
            );
        // As an image, so nothing in a stored drawing can run or load anything.
        if (!stale)
          setImage({ id: meta.id, url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` });
      } catch {
        /* the miniature stays */
      }
    })();
    return () => {
      stale = true;
    };
  }, [doc, meta.id, rack]);
  return (
    <div className={styles.preview}>
      {image?.id === meta.id ? (
        <img src={image.url} alt={`Preview of ${versionTitle(meta)}`} />
      ) : (
        <Mini mini={meta.mini} />
      )}
    </div>
  );
}

function Mini({ mini, className }: { mini: Miniature; className?: string }) {
  const [, , w, h] = mini.view;
  // Marks never shrink below what's visible at thumbnail size, or grow into one blob.
  const least = Math.max(w, h * 1.5) / Math.max(26, Math.sqrt(mini.nodes.length) * 5);
  return (
    <svg
      className={`${styles.mini} ${className ?? ''}`}
      viewBox={mini.view.join(' ')}
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
    >
      {mini.frames.map(([x, y, fw, fh], i) => (
        <rect key={`f${i}`} className={styles.frame} x={x} y={y} width={fw} height={fh} rx={least / 3} />
      ))}
      {mini.lines.map(([x1, y1, x2, y2], i) => (
        <line key={`l${i}`} x1={x1} y1={y1} x2={x2} y2={y2} />
      ))}
      {mini.nodes.map(([x, y, nw, nh], i) => {
        // Rack gear is flat and wide: leave its shape alone.
        const [mw, mh] = nw > nh * 4 ? [nw, nh] : [Math.max(nw, least), Math.max(nh, least)];
        return (
          <rect
            key={`n${i}`}
            className={styles.node}
            x={x + (nw - mw) / 2}
            y={y + (nh - mh) / 2}
            width={mw}
            height={mh}
            rx={Math.min(mw, mh) / 4}
          />
        );
      })}
    </svg>
  );
}

function Changes({ doc, previous }: { doc: NexMapDocument; previous: SnapshotMeta | null }) {
  const [diff, setDiff] = useState<{ since: string; doc: NexMapDocument; diff: DesignDiff } | null>(null);
  const since = previous?.id;
  useEffect(() => {
    if (!since) return;
    let stale = false;
    void readSnapshot(since).then((r) => {
      if (!stale && r.ok) setDiff({ since, doc, diff: diffDocuments(r.doc, doc) });
    });
    return () => {
      stale = true;
    };
  }, [doc, since]);

  if (!previous) return <p className={styles.muted}>This is the oldest version kept.</p>;
  if (diff?.since !== since || diff?.doc !== doc) return null;
  const { entries } = diff.diff;
  return (
    <section className={styles.changes} aria-label="Changes since the version before">
      <h4>Since the version before</h4>
      <p>{describeDiff(diff.diff)}</p>
      {entries.length > 0 && (
        <ul>
          {entries.slice(0, SHOWN_CHANGES).map((e, i) => (
            <li key={`${e.kind}:${e.id}:${i}`}>
              <span className={styles[e.change]} aria-label={e.change}>
                {MARK[e.change]}
              </span>
              <span className={styles.changeName}>{e.name || '(unnamed)'}</span>
              {e.fields.length > 0 && (
                <span className={styles.muted}>{e.fields.map((f) => f.label).join(', ')}</span>
              )}
            </li>
          ))}
          {entries.length > SHOWN_CHANGES && (
            <li className={styles.muted}>and {entries.length - SHOWN_CHANGES} more</li>
          )}
        </ul>
      )}
    </section>
  );
}
