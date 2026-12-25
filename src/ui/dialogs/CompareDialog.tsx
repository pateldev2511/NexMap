import { emptyPicker } from '@/lib/emptyPicker';
import { useMemo, useRef, useState, type DragEvent } from 'react';
import { useProjectStore } from '@/store/projectStore';
import { loadDocument } from '@/model/migrate';
import {
  diffDocuments,
  diffToCsv,
  diffToMarkdown,
  type DiffEntry,
  type DiffKind,
} from '@/model/designDiff';
import type { NexMapDocument } from '@/model/types';
import { unlock } from '@/persistence/passwordPrompt';
import { downloadBlob } from '@/io/export/raster';
import { LinkedText } from '@/ui/LinkedText';
import { NexIcon } from '@/ui/icons/NexIcon';
import { useModalDialog } from './useModalDialog';
import styles from './CompareDialog.module.css';

/** Same ceiling the Import dialog applies to any file read into memory. */
const MAX_COMPARE_BYTES = 20 * 1024 * 1024;
const PAGE = 300;

const KIND_ORDER: readonly DiffKind[] = [
  'device',
  'link',
  'subnet',
  'vlan',
  'place',
  'rack',
  'cable',
  'note',
  'rule',
];
const KIND_LABEL: Record<DiffKind, string> = {
  device: 'Devices',
  link: 'Links',
  subnet: 'Subnets',
  vlan: 'VLANs',
  place: 'Rooms and places',
  rack: 'Racks',
  cable: 'Rack cables',
  note: 'Notes',
  rule: 'Rules',
};
const CHANGE_LABEL = { added: 'Added', removed: 'Removed', changed: 'Changed' } as const;
const CHANGE_MARK = { added: '+', removed: '−', changed: '~' } as const;

interface Other {
  doc: NexMapDocument;
  fileName: string;
  projectName: string;
}

function readText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.onabort = () => reject(new Error('read cancelled'));
    reader.readAsText(file);
  });
}

function safeName(s: string): string {
  const n = [...s]
    .filter((c) => c.charCodeAt(0) >= 32 && !'\\/:*?"<>|'.includes(c))
    .join('')
    .trim();
  return n || 'design';
}

/**
 * "Compare with another version": pick an older save or a colleague's copy and see what
 * differs from the design open now. Read-only — the other file is parsed in memory by
 * loadDocument (the same validator that opens files) and never touches the open design.
 */
export function CompareDialog({
  onClose,
  version,
  onJump,
}: {
  onClose: () => void;
  /** Compare with this stored version instead of asking for a file. */
  version?: { doc: NexMapDocument; label: string };
  /** After jumping to a change on the canvas (default: onClose). */
  onJump?: () => void;
}) {
  const { titleId, dialogProps } = useModalDialog(onClose);
  const rev = useProjectStore((s) => s.rev);
  const projectName = useProjectStore((s) => s.projectName);
  const inputRef = useRef<HTMLInputElement>(null);
  const [other, setOther] = useState<Other | null>(() =>
    version
      ? { doc: version.doc, fileName: version.label, projectName: version.doc.project.name }
      : null,
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [kind, setKind] = useState<DiffKind | 'all'>('all');
  const [q, setQ] = useState('');
  const [shown, setShown] = useState<Partial<Record<DiffKind, number>>>({});

  const diff = useMemo(() => {
    void rev;
    return other ? diffDocuments(other.doc, useProjectStore.getState().getDocument()) : null;
  }, [other, rev]);

  const currentName = projectName || 'Untitled';

  async function pick(file: File) {
    setError(null);
    setBusy(true);
    try {
      if (file.size === 0) throw new Error('empty');
      if (file.size > MAX_COMPARE_BYTES) {
        setError(
          `“${file.name}” is too large to compare (${Math.round(file.size / 1024 / 1024)} MB). Files must be 20 MB or smaller.`,
        );
        return;
      }
      const text = await readText(file);
      let opened;
      try {
        opened = await unlock(text, file.name);
      } catch (e) {
        setError((e as Error).message); // already in words for the user
        return;
      }
      if (!opened) return;
      const result = loadDocument(opened.text);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setKind('all');
      setQ('');
      setShown({});
      setOther({ doc: result.doc, fileName: file.name, projectName: result.doc.project.name });
    } catch (err) {
      const empty = err instanceof Error && err.message === 'empty';
      setError(
        empty
          ? `“${file.name}” is empty, so there is nothing to compare.`
          : `Could not read “${file.name}”. Nothing was compared — try another file.`,
      );
    } finally {
      setBusy(false);
    }
  }

  function chooseAnother() {
    setOther(null);
    setError(null);
    inputRef.current?.click();
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    if (version) return;
    const f = e.dataTransfer.files[0];
    if (f) void pick(f);
  }

  function jump(entry: DiffEntry) {
    const st = useProjectStore.getState();
    st.select(entry.objectIds);
    const first = entry.objectIds[0];
    if (first) st.focusObject(first);
    (onJump ?? onClose)();
  }

  const names = other ? { before: other.fileName, after: currentName } : null;
  const base = safeName(currentName);
  function saveMarkdown() {
    if (!diff || !names) return;
    downloadBlob(
      new Blob([diffToMarkdown(diff, names)], { type: 'text/markdown' }),
      `${base}-changes.md`,
    );
  }
  function saveCsv() {
    if (!diff) return;
    downloadBlob(new Blob([diffToCsv(diff)], { type: 'text/csv' }), `${base}-changes.csv`);
  }

  const kindCounts = useMemo(() => {
    const m = new Map<DiffKind, number>();
    for (const e of diff?.entries ?? []) m.set(e.kind, (m.get(e.kind) ?? 0) + 1);
    return m;
  }, [diff]);

  const visible = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (diff?.entries ?? []).filter((e) => {
      if (kind !== 'all' && e.kind !== kind) return false;
      if (!term) return true;
      return (
        e.name.toLowerCase().includes(term) ||
        e.fields.some((f) =>
          `${f.label} ${f.before} ${f.after}`.toLowerCase().includes(term),
        )
      );
    });
  }, [diff, kind, q]);

  const groups = KIND_ORDER.map((k) => ({
    kind: k,
    rows: visible.filter((e) => e.kind === k),
  })).filter((g) => g.rows.length > 0);

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div
        className={styles.dialog}
        {...dialogProps}
        onClick={(e) => e.stopPropagation()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <div className={styles.head}>
          <h2 id={titleId}>Compare with another version</h2>
          <button className={styles.close} onClick={onClose} aria-label="Close">
            <NexIcon name="close" />
          </button>
        </div>

        <div className={styles.body}>
          <p className={styles.helper}>
            {version
              ? 'Read-only: nothing in the open design changes.'
              : 'Read-only: nothing in the open design changes, nothing is uploaded, and the other file is only read on this computer.'}
          </p>
          <input
            ref={inputRef}
            type="file"
            accept=".nexmap,.json,application/json"
            className={styles.hidden}
            aria-label="Choose a .nexmap file to compare"
            onClick={emptyPicker}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void pick(f);
            }}
          />

          {error && (
            <div className={styles.error} role="alert">
              <NexIcon name="warning" />
              <span><LinkedText text={error} /></span>
            </div>
          )}

          {!other && (
            <div className={`${styles.dropzone} ${dragging ? styles.drag : ''}`}>
              <p>
                Drop an older save or a colleague’s copy here, or choose a file (.nexmap or
                .json).
              </p>
              <button
                type="button"
                className={`${styles.btn} ${styles.primary}`}
                onClick={() => inputRef.current?.click()}
                disabled={busy}
              >
                {busy ? 'Reading…' : error ? 'Choose another file' : 'Choose a file'}
              </button>
            </div>
          )}

          {other && diff && (
            <>
              <div className={styles.summary} aria-live="polite">
                {diff.summary}
              </div>
              <p className={styles.comparing}>
                Comparing <strong>{other.fileName}</strong> (before) →{' '}
                <strong>{currentName}</strong> (now)
              </p>

              {diff.identical ? (
                <div className={styles.calm}>
                  <NexIcon name="check" />
                  <span>No differences — the two designs match.</span>
                </div>
              ) : (
                <>
                  <div className={styles.chips} role="group" aria-label="Filter by kind">
                    <button
                      type="button"
                      className={`${styles.chip} ${kind === 'all' ? styles.on : ''}`}
                      aria-pressed={kind === 'all'}
                      onClick={() => setKind('all')}
                    >
                      All {diff.entries.length}
                    </button>
                    {KIND_ORDER.filter((k) => kindCounts.has(k)).map((k) => (
                      <button
                        key={k}
                        type="button"
                        className={`${styles.chip} ${kind === k ? styles.on : ''}`}
                        aria-pressed={kind === k}
                        onClick={() => setKind(k)}
                      >
                        {KIND_LABEL[k]} {kindCounts.get(k)}
                      </button>
                    ))}
                  </div>
                  <input
                    className={styles.search}
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="Filter by name or field…"
                    aria-label="Filter changes"
                  />

                  {groups.length === 0 && (
                    <p className={styles.muted}>No changes match your filter.</p>
                  )}
                  {groups.map((g) => {
                    const limit = shown[g.kind] ?? PAGE;
                    const rows = g.rows.slice(0, limit);
                    return (
                      <section key={g.kind} className={styles.group}>
                        <h3>
                          {KIND_LABEL[g.kind]} <span className={styles.count}>{g.rows.length}</span>
                        </h3>
                        <ul className={styles.list}>
                          {rows.map((e, i) => (
                            <li key={`${e.kind}:${e.id}:${i}`}>
                              <Row entry={e} onJump={jump} />
                            </li>
                          ))}
                        </ul>
                        {g.rows.length > limit && (
                          <button
                            type="button"
                            className={styles.btn}
                            onClick={() =>
                              setShown((s) => ({ ...s, [g.kind]: limit + PAGE }))
                            }
                          >
                            Show {Math.min(PAGE, g.rows.length - limit)} more
                          </button>
                        )}
                      </section>
                    );
                  })}
                </>
              )}
              {diff.moved > 0 && (
                <p className={styles.muted}>
                  {diff.moved} device{diff.moved === 1 ? '' : 's'} only moved on the canvas — not
                  listed.
                </p>
              )}
            </>
          )}
        </div>

        <div className={styles.foot}>
          {other && diff && (
            <>
              <button type="button" className={styles.btn} onClick={saveMarkdown}>
                Save change log (Markdown)
              </button>
              <button type="button" className={styles.btn} onClick={saveCsv}>
                Save as CSV
              </button>
              {!version && (
                <button type="button" className={styles.btn} onClick={chooseAnother}>
                  Choose another file
                </button>
              )}
            </>
          )}
          <button type="button" className={styles.btn} onClick={onClose}>
            {version ? 'Back to history' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
}

function Row({ entry, onJump }: { entry: DiffEntry; onJump: (e: DiffEntry) => void }) {
  const inner = (
    <>
      <span className={`${styles.badge} ${styles[entry.change]}`}>
        <span aria-hidden="true">{CHANGE_MARK[entry.change]}</span> {CHANGE_LABEL[entry.change]}
      </span>
      <span className={styles.name}>{entry.name || '(unnamed)'}</span>
      {entry.change === 'removed' && <span className={styles.hint}>not in this design</span>}
      {entry.fields.length > 0 && (
        <ul className={styles.fields}>
          {entry.fields.map((f) => (
            <li key={f.field}>
              <span className={styles.flabel}>{f.label}:</span>{' '}
              <del className={styles.before}>{f.before === '' ? '(none)' : f.before}</del>
              {' → '}
              <strong className={styles.after}>{f.after === '' ? '(none)' : f.after}</strong>
            </li>
          ))}
        </ul>
      )}
    </>
  );
  return entry.objectIds.length > 0 ? (
    <button type="button" className={`${styles.row} ${styles.rowBtn}`} onClick={() => onJump(entry)}>
      {inner}
    </button>
  ) : (
    <div className={styles.row}>{inner}</div>
  );
}
