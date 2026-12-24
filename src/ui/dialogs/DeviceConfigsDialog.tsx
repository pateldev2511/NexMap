import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useProjectStore } from '@/store/projectStore';
import { defaultDeviceName } from '@/model/schema';
import { downloadBlob } from '@/io/export/raster';
import {
  buildConfigContext,
  buildDeviceConfig,
  CONFIG_SYNTAXES,
  configFileName,
  defaultSyntax,
  isConfigurable,
  syntaxInfo,
  type ConfigSource,
  type ConfigSyntax,
  type ConfigTodo,
} from '@/io/deviceConfig';
import { highlightLine } from '@/io/deviceConfig/highlight';
import { safeFileStem } from '@/io/deviceConfig/sanitize';
import { buildConfigsZip, zippableDevices } from '@/io/deviceConfig/zip';
import { NexIcon } from '@/ui/icons/NexIcon';
import { announce } from '@/ui/announce';
import { useModalDialog } from './useModalDialog';
import styles from './DeviceConfigsDialog.module.css';

/** Rows drawn at once; a design can hold thousands of devices. */
const PAGE = 200;
/** Lines coloured in the preview. Copy and Download always have them all. */
const MAX_LINES = 3000;

const NONE: ReadonlyMap<string, ConfigSyntax> = new Map();

/** Starter configurations for the design's switches, routers and servers. Edits nothing. */
export function DeviceConfigsDialog({ deviceId, onClose }: { deviceId?: string; onClose: () => void }) {
  const rev = useProjectStore((s) => s.docRevision);
  const projectName = useProjectStore((s) => s.projectName);
  const { titleId, dialogProps } = useModalDialog(onClose);
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const previewRef = useRef<HTMLPreElement>(null);

  const src = useMemo<ConfigSource>(() => {
    void rev;
    const st = useProjectStore.getState();
    return {
      projectName,
      devices: st.devicesAll(),
      links: st.linksAll(),
      vlans: st.vlansAll(),
      subnets: st.subnetsAll(),
      rackCables: st.rackCablesAll(),
    };
  }, [rev, projectName]);
  const ctx = useMemo(() => buildConfigContext(src), [src]);
  const rows = useMemo(
    () =>
      src.devices
        .filter(isConfigurable)
        .map((device) => ({
          device,
          name: device.name || defaultDeviceName(device.type),
          type: defaultDeviceName(device.type),
          choice: defaultSyntax(device),
        }))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
    [src],
  );

  const [picked, setPicked] = useState(NONE);
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [activeId, setActiveId] = useState<string | undefined>(() => {
    const selection = useProjectStore.getState().selection;
    const known = (id: string | undefined) => !!id && rows.some((r) => r.device.id === id);
    return known(deviceId) ? deviceId : ([...selection].find(known) ?? rows[0]?.device.id);
  });

  const visible = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return rows;
    return rows.filter((r) =>
      [r.name, r.type, r.device.vendor, r.device.model, r.device.role, r.device.managementIp].some(
        (v) => typeof v === 'string' && v.toLowerCase().includes(term),
      ),
    );
  }, [rows, q]);

  const active = rows.find((r) => r.device.id === activeId) ?? rows[0];
  const activeAt = visible.findIndex((r) => r === active);
  const shown = visible.slice(0, Math.max(limit, activeAt + 1));
  const pick = active && picked.get(active.device.id);
  const config = useMemo(() => (active ? buildDeviceConfig(ctx, active.device, pick) : null), [ctx, active, pick]);
  const zipCount = useMemo(() => zippableDevices(src.devices, picked).length, [src, picked]);
  const skipped = rows.length - zipCount;

  // A new device or syntax starts at the top.
  useEffect(() => {
    previewRef.current?.scrollTo?.({ top: 0, left: 0 });
  }, [active, pick]);
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [activeId, activeAt]);

  function moveBy(e: React.KeyboardEvent) {
    const to =
      e.key === 'ArrowDown' ? activeAt + 1
      : e.key === 'ArrowUp' ? Math.max(0, activeAt - 1)
      : e.currentTarget === listRef.current && e.key === 'Home' ? 0
      : e.currentTarget === listRef.current && e.key === 'End' ? visible.length - 1
      : null;
    if (to === null) return;
    e.preventDefault();
    const row = visible[Math.min(to, visible.length - 1)];
    if (row) setActiveId(row.device.id);
  }

  const [copied, setCopied] = useState<'yes' | 'manual' | null>(null);
  useEffect(() => setCopied(null), [config]);
  useEffect(() => {
    if (copied !== 'yes') return;
    const t = setTimeout(() => setCopied(null), 1800);
    return () => clearTimeout(t);
  }, [copied]);
  async function copy() {
    if (!config) return;
    try {
      await navigator.clipboard.writeText(config.text);
      setCopied('yes');
      announce('Config copied');
    } catch {
      // No clipboard access: select the text so the keyboard can finish the job.
      if (previewRef.current) {
        window.getSelection()?.selectAllChildren(previewRef.current);
        previewRef.current.focus();
      }
      setCopied('manual');
    }
  }

  function download() {
    if (!config || !active) return;
    downloadBlob(new Blob([config.text], { type: 'text/plain' }), configFileName(active.device, config.syntax));
  }

  const [zipping, setZipping] = useState<{ done: number; total: number } | null>(null);
  const [zipFailed, setZipFailed] = useState(false);
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);
  async function downloadAll() {
    setZipFailed(false);
    setZipping({ done: 0, total: zipCount });
    try {
      const bytes = await buildConfigsZip(src, picked, {
        onProgress: (done, total) => setZipping({ done, total }),
        cancelled: () => closed.current,
      });
      if (bytes) downloadBlob(new Blob([bytes], { type: 'application/zip' }), `${safeFileStem(projectName)}-configs.zip`);
    } catch {
      if (!closed.current) setZipFailed(true);
    } finally {
      if (!closed.current) setZipping(null);
    }
  }

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.dialog} {...dialogProps} onClick={(e) => e.stopPropagation()}>
        <div className={styles.head}>
          <h2 id={titleId}>Device configs</h2>
          <button className={styles.close} onClick={onClose} aria-label="Close">
            <NexIcon name="close" />
          </button>
        </div>

        {!active || !config ? (
          <div className={styles.empty}>
            <strong>Nothing to configure yet</strong>
            <span>Add a switch, router, firewall or server to the design and its starter config appears here.</span>
          </div>
        ) : (
          <div className={styles.body}>
            <div className={styles.side}>
              <input
                className={styles.search}
                type="search"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setLimit(PAGE);
                }}
                onKeyDown={moveBy}
                placeholder="Find a device…"
                aria-label="Find a device"
                aria-controls={listId}
              />
              <ul
                id={listId}
                ref={listRef}
                className={styles.list}
                role="listbox"
                aria-label="Devices"
                tabIndex={0}
                aria-activedescendant={activeAt >= 0 ? `${listId}-${activeAt}` : undefined}
                onKeyDown={moveBy}
              >
                {shown.map((r, i) => (
                  <li
                    key={r.device.id}
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={r === active}
                    className={styles.row}
                    onClick={() => setActiveId(r.device.id)}
                  >
                    <span className={styles.rowName}>{r.name}</span>
                    <span className={styles.rowMeta}>
                      {r.type} ·{' '}
                      {picked.has(r.device.id) || r.choice.fit !== 'unsupported'
                        ? syntaxInfo(picked.get(r.device.id) ?? r.choice.syntax).label
                        : 'No matching syntax'}
                    </span>
                  </li>
                ))}
              </ul>
              {visible.length === 0 && <p className={styles.none}>No device matches.</p>}
              {visible.length > shown.length && (
                <button type="button" className={styles.more} onClick={() => setLimit((n) => n + PAGE)}>
                  Show more ({visible.length - shown.length} left)
                </button>
              )}
            </div>

            <div className={styles.main}>
              <div className={styles.bar}>
                <div className={styles.which}>
                  <strong>{active.name}</strong>
                  <span>{[active.device.vendor, active.device.model].filter(Boolean).join(' ') || 'No vendor or model set'}</span>
                </div>
                <label className={styles.syntax}>
                  <span>Syntax</span>
                  <select
                    value={config.syntax}
                    onChange={(e) => setPicked(new Map(picked).set(active.device.id, e.target.value as ConfigSyntax))}
                  >
                    {CONFIG_SYNTAXES.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <Missing key={active.device.id} todos={config.todos} />
              <Preview text={config.text} innerRef={previewRef} />
            </div>
          </div>
        )}

        <div className={styles.foot}>
          <span className={styles.footNote} role="status">
            {zipFailed
              ? 'The ZIP could not be made. Try again, or download devices one at a time.'
              : copied === 'manual'
                ? 'The browser blocked copying. The text is selected: press Ctrl+C or ⌘C.'
                : zipping
                  ? `Building ${zipping.done} of ${zipping.total}…`
                  : skipped > 0 && zipCount > 0
                    ? `The ZIP skips ${skipped} device${skipped === 1 ? '' : 's'} with no matching syntax. Pick one to include it.`
                    : 'A starting point from the diagram. Review it before use.'}
          </span>
          <button type="button" className={styles.btn} onClick={() => void downloadAll()} disabled={zipCount === 0 || !!zipping}>
            Download all ({zipCount})
          </button>
          <button type="button" className={styles.btn} onClick={download} disabled={!config}>
            Download
          </button>
          <button type="button" className={`${styles.btn} ${styles.primary}`} onClick={() => void copy()} disabled={!config}>
            {copied === 'yes' ? 'Copied' : 'Copy'}
          </button>
        </div>
      </div>
    </div>
  );
}

const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function Missing({ todos }: { todos: readonly ConfigTodo[] }) {
  const [open, setOpen] = useState(true);
  const bodyId = useId();
  if (todos.length === 0) return null;
  return (
    <div className={styles.missing}>
      <button type="button" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen((o) => !o)}>
        <NexIcon name="warning" />
        <span>
          {todos.length} thing{todos.length === 1 ? '' : 's'} to check or fill in
        </span>
        <NexIcon name={open ? 'chevron-up' : 'chevron-down'} />
      </button>
      {open && (
        <ul id={bodyId}>
          {todos.map((t) => (
            <li key={t.text}>
              {sentence(t.text)}
              {t.where.length > 0 && (
                <span className={styles.where}>
                  {t.where.slice(0, 4).join(', ')}
                  {t.where.length > 4 && ` and ${t.where.length - 4} more`}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Preview({ text, innerRef }: { text: string; innerRef: React.RefObject<HTMLPreElement> }) {
  const body = useMemo(() => {
    const lines = text.split('\n');
    const cut = lines.length > MAX_LINES;
    return (
      <>
        {lines.slice(0, MAX_LINES).map((line, i) => (
          <span key={i} className={styles.line}>
            {highlightLine(line).map((t, k) =>
              t.kind === 'plain' ? t.text : <span key={k} className={styles[t.kind]}>{t.text}</span>,
            )}
            {'\n'}
          </span>
        ))}
        {cut && <span className={styles.comment}>{`… ${lines.length - MAX_LINES} more lines. Copy and Download have them all.`}</span>}
      </>
    );
  }, [text]);
  return (
    <pre ref={innerRef} className={styles.preview} tabIndex={0} aria-label="Config preview">
      {body}
    </pre>
  );
}
