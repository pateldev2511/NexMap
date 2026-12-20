import { useMemo, useRef, useState } from 'react';
import { useProjectStore } from '@/store/projectStore';
import { parseCsv } from '@/lib/csv';
import {
  autoMap,
  buildDevices,
  buildLinks,
  buildSubnets,
  buildVlans,
  detectCsvKind,
  DEVICE_FIELDS,
  LINK_FIELDS,
  type ImportKind,
} from '@/io/import/csvImport';
import {
  parseGraphml,
  parseDrawio,
  parseTopologyJson,
  parseNetboxJson,
  parseNmapXml,
  looksLikeNetbox,
  stripExternalSvgReferences,
  type ImportResult,
} from '@/io/import/graphImport';
import {
  detectShowOutput,
  looksLikeShowOutput,
  parseShowOutput,
  type ShowKind,
} from '@/io/import/showCommands';
import type { Subnet, Vlan } from '@/model/types';
import { NexIcon } from '@/ui/icons/NexIcon';
import { readFileAsDataUrl } from '@/io/readFileAsDataUrl';
import { useModalDialog } from './useModalDialog';
import styles from './ImportDialog.module.css';

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif']);
const MAX_IMPORT_BYTES = 20 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 32_000_000;
const MAX_IMAGE_EDGE = 10_000;
/** Plain-text extensions that may hold pasted-from-a-terminal command output. */
const SHOW_TEXT_EXTS = new Set(['txt', 'log', 'cfg']);
const SHOW_KIND_LABELS: Record<ShowKind, string> = {
  'cdp-detail': 'CDP neighbours (detail)',
  'cdp-brief': 'CDP neighbours',
  'lldp-detail': 'LLDP neighbours (detail)',
  'lldp-brief': 'LLDP neighbours',
  arp: 'ARP table',
};
const SHOW_NOT_RECOGNISED =
  'NexMap looked for CDP or LLDP neighbour output (show cdp neighbors, show lldp neighbors, with or without "detail") and ARP tables (show ip arp, arp -a) and found none. Nothing was imported.';
const SHOW_PASTE_TOO_BIG = `That is more than ${MAX_IMPORT_BYTES / 1024 / 1024} MB of text. Paste a smaller piece (one device at a time works well).`;

type Done = { count: number; warnings: string[]; skipped: number; noun: string };
type SemanticResult = {
  name: string;
  subnets: Subnet[];
  vlans: Vlan[];
  warnings: string[];
  skipped: number;
};
type MediaResult = {
  name: string;
  href: string;
  width: number;
  height: number;
  warnings: string[];
  error?: string;
};

function WarningLine({ text }: { text: string }) {
  return (
    <div className={styles.messageLine}>
      <NexIcon name="warning" />
      <span>{text}</span>
    </div>
  );
}

function svgSize(svg: string): { width: number; height: number } {
  const width = Number(/(?:^|[\s<])width=["']?(\d+(?:\.\d+)?)/i.exec(svg)?.[1]);
  const height = Number(/(?:^|[\s<])height=["']?(\d+(?:\.\d+)?)/i.exec(svg)?.[1]);
  if (Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0) {
    return { width, height };
  }
  const viewBox = /\bviewBox=["']?([\d.-]+)\s+([\d.-]+)\s+([\d.]+)\s+([\d.]+)/i.exec(svg);
  const vbWidth = Number(viewBox?.[3]);
  const vbHeight = Number(viewBox?.[4]);
  if (
    Number.isFinite(vbWidth) &&
    vbWidth > 0 &&
    Number.isFinite(vbHeight) &&
    vbHeight > 0
  ) {
    return { width: vbWidth, height: vbHeight };
  }
  return { width: 400, height: 300 };
}

/**
 * CSV import flow (spec Import): pick → parse → preview → map → validate → confirm.
 * Apply is one atomic, undoable transaction via store.importObjects (DA-T2), so a
 * bad import never half-corrupts the project and Undo reverts it in one step.
 */
export function ImportDialog({ onClose }: { onClose: () => void }) {
  const { titleId, dialogProps } = useModalDialog(onClose);
  const store = useProjectStore.getState;
  const [kind, setKind] = useState<ImportKind>('devices');
  const [text, setText] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [mapping, setMapping] = useState<Record<string, string | null>>({});
  const [done, setDone] = useState<Done | null>(null);
  // Parsed result for non-CSV formats (GraphML / draw.io / JSON).
  const [graphResult, setGraphResult] = useState<{
    name: string;
    result: ImportResult;
    /** True for pasted/loaded CLI output (shows the inferred-link and name notes). */
    show?: boolean;
  } | null>(null);
  const [semanticResult, setSemanticResult] = useState<SemanticResult | null>(null);
  const [mediaResult, setMediaResult] = useState<MediaResult | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const fields = kind === 'devices' ? DEVICE_FIELDS : LINK_FIELDS;
  const parsed = useMemo(() => (text ? parseCsv(text) : null), [text]);
  const pasteTooBig = pasteText.length > MAX_IMPORT_BYTES;
  const pasteKinds = useMemo(
    () => (pasteOpen && !pasteTooBig ? detectShowOutput(pasteText) : []),
    [pasteOpen, pasteTooBig, pasteText],
  );

  function previewPasted() {
    if (pasteTooBig || pasteKinds.length === 0) return;
    setDone(null);
    setFileName('Pasted command output');
    clearPending();
    setGraphResult({
      name: 'Pasted command output',
      result: parseShowOutput(pasteText, store().defaultLayerId()),
      show: true,
    });
  }

  function clearPending() {
    setText(null);
    setGraphResult(null);
    setSemanticResult(null);
    setMediaResult(null);
  }

  function emptyImport(name: string, warning: string) {
    clearPending();
    setGraphResult({
      name,
      result: { devices: [], links: [], warnings: [warning], skipped: 0 },
    });
  }

  function setMediaPreview(
    name: string,
    href: string,
    width: number,
    height: number,
    warnings: string[] = [],
  ) {
    const pixels = width * height;
    const error =
      pixels > MAX_IMAGE_PIXELS || width > MAX_IMAGE_EDGE || height > MAX_IMAGE_EDGE
        ? `Image is too large (${width}×${height}). Use ${MAX_IMAGE_EDGE}px or less per side and under ${MAX_IMAGE_PIXELS.toLocaleString()} pixels.`
        : undefined;
    setMediaResult({ name, href, width, height, warnings, error });
  }

  async function onFile(file: File) {
    setDone(null);
    setFileName(file.name);
    clearPending();
    const ext = file.name.toLowerCase().split('.').pop() ?? '';
    const layer = store().defaultLayerId();

    if (file.size === 0) {
      emptyImport(file.name, 'File is empty.');
      return;
    }
    if (file.size > MAX_IMPORT_BYTES) {
      emptyImport(
        file.name,
        `File is too large (${Math.round(file.size / 1024 / 1024)} MB). Import files must be 20 MB or smaller.`,
      );
      return;
    }

    // Raster image → background underlay (read dims from the loaded image).
    if (IMAGE_EXTS.has(ext)) {
      const dataUrl = await readFileAsDataUrl(file);
      const img = new Image();
      img.onload = () => {
        const w = img.naturalWidth || 400;
        const h = img.naturalHeight || 300;
        const warnings =
          w > 4000 || h > 4000
            ? ['Image will be capped to 4000px per side when added to the canvas.']
            : [];
        setMediaPreview(file.name, dataUrl, w, h, warnings);
      };
      img.onerror = () => emptyImport(file.name, 'Image could not be decoded.');
      img.src = dataUrl;
      return;
    }

    const raw = await file.text();

    // SVG → sanitized background underlay (DOMPurify lazy-loaded — only here).
    if (ext === 'svg') {
      const DOMPurify = (await import('dompurify')).default;
      const purified = DOMPurify.sanitize(raw, {
        USE_PROFILES: { svg: true, svgFilters: true },
      });
      const stripped = stripExternalSvgReferences(purified);
      const warnings =
        stripped.stripped > 0
          ? [`Removed ${stripped.stripped} external or unsafe SVG reference(s).`]
          : [];
      const size = svgSize(stripped.svg);
      setMediaPreview(
        file.name,
        'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(stripped.svg),
        size.width,
        size.height,
        warnings,
      );
      return;
    }

    // CLI output (show cdp/lldp neighbors, ARP tables). Only plain-text extensions are
    // claimed outright; other unknown extensions are tried here, but CSV never is.
    if (SHOW_TEXT_EXTS.has(ext)) {
      if (!looksLikeShowOutput(raw)) {
        emptyImport(file.name, SHOW_NOT_RECOGNISED);
        return;
      }
      setGraphResult({
        name: file.name,
        result: parseShowOutput(raw, layer),
        show: true,
      });
      return;
    }
    if (
      !['graphml', 'drawio', 'xml', 'json', 'csv', 'tsv'].includes(ext) &&
      looksLikeShowOutput(raw)
    ) {
      setGraphResult({
        name: file.name,
        result: parseShowOutput(raw, layer),
        show: true,
      });
      return;
    }

    if (ext === 'graphml') {
      setText(null);
      setGraphResult({ name: file.name, result: parseGraphml(raw, layer) });
      return;
    }
    if (ext === 'drawio' || ext === 'xml') {
      setText(null);
      // .xml may be Nmap (discovery) or draw.io (topology) — detect by content.
      const result = /<nmaprun/.test(raw)
        ? parseNmapXml(raw, layer)
        : parseDrawio(raw, layer);
      setGraphResult({ name: file.name, result });
      return;
    }
    if (ext === 'json') {
      setText(null);
      const result = looksLikeNetbox(raw)
        ? parseNetboxJson(raw, layer)
        : parseTopologyJson(raw, layer);
      setGraphResult({ name: file.name, result });
      return;
    }
    // CSV — detect sub-kind by headers.
    setGraphResult(null);
    const p = parseCsv(raw);
    const csvKind = detectCsvKind(p.headers);
    if (csvKind === 'subnets') {
      const built = buildSubnets(p.rows, p.headers);
      setSemanticResult({
        name: file.name,
        subnets: built.items,
        vlans: [],
        warnings: built.warnings,
        skipped: built.skipped,
      });
      return;
    }
    if (csvKind === 'vlans') {
      const built = buildVlans(p.rows, p.headers);
      setSemanticResult({
        name: file.name,
        subnets: [],
        vlans: built.items,
        warnings: built.warnings,
        skipped: built.skipped,
      });
      return;
    }
    const k: ImportKind = csvKind === 'links' ? 'links' : 'devices';
    setKind(k);
    setText(raw);
    setMapping(autoMap(p.headers, k === 'devices' ? DEVICE_FIELDS : LINK_FIELDS));
  }

  // Parsers report bad rows as warnings; anything that still throws is a file we
  // can't read. Reject it visibly instead of leaving a blank dialog — nothing has
  // touched the project yet, and "Choose another file" retries in place.
  async function pickFile(file: File) {
    try {
      await onFile(file);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      emptyImport(
        file.name,
        `Could not read this file (${reason}). Nothing was imported.`,
      );
    }
  }

  function reMap(k: ImportKind) {
    setKind(k);
    if (parsed)
      setMapping(autoMap(parsed.headers, k === 'devices' ? DEVICE_FIELDS : LINK_FIELDS));
  }

  // Live preview of what will be created with the current mapping.
  const result = useMemo(() => {
    if (!parsed) return null;
    return kind === 'devices'
      ? buildDevices(parsed.rows, mapping, store().defaultLayerId())
      : buildLinks(parsed.rows, mapping, store().devicesAll(), store().defaultLayerId());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parsed, mapping, kind]);

  function commitResult(r: ImportResult) {
    store().importObjects(r.devices, r.links);
    store().runValidation();
    setDone({
      count: r.devices.length + r.links.length,
      warnings: r.warnings,
      skipped: r.skipped,
      noun: 'object',
    });
    clearPending();
  }

  function commitSemantic(r: SemanticResult) {
    store().importSemantics(r.subnets, r.vlans);
    store().runValidation();
    setDone({
      count: r.subnets.length + r.vlans.length,
      warnings: r.warnings,
      skipped: r.skipped,
      noun: 'entry',
    });
    clearPending();
  }

  function commitMedia(r: MediaResult) {
    if (r.error) return;
    store().addImage(r.href, r.width, r.height);
    store().runValidation();
    setDone({ count: 1, warnings: r.warnings, skipped: 0, noun: 'underlay' });
    clearPending();
  }

  function commit() {
    if (graphResult) return commitResult(graphResult.result);
    if (semanticResult) return commitSemantic(semanticResult);
    if (mediaResult) return commitMedia(mediaResult);
    if (result) commitResult(result);
  }

  const existingNames = useMemo(() => {
    if (!graphResult?.show) return 0;
    const have = new Set(store().devicesAll().map((d) => d.name.trim().toLowerCase()));
    return graphResult.result.devices.filter((d) => have.has(d.name.trim().toLowerCase()))
      .length;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graphResult]);
  const inferredLinks = graphResult?.show
    ? graphResult.result.links.filter((l) => l.inferred).length
    : 0;

  const pending = !!(text || graphResult || semanticResult || mediaResult);
  const canCommit = graphResult
    ? graphResult.result.devices.length + graphResult.result.links.length > 0
    : semanticResult
      ? semanticResult.subnets.length + semanticResult.vlans.length > 0
      : mediaResult
        ? !mediaResult.error
        : !!result && result.devices.length + result.links.length > 0;

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.dialog} {...dialogProps} onClick={(e) => e.stopPropagation()}>
        <div className={styles.head}>
          <h2 id={titleId}>Import</h2>
          <button className={styles.close} onClick={onClose} aria-label="Close">
            <NexIcon name="close" />
          </button>
        </div>

        <div className={styles.body}>
          {!pending && !done && (
            <div className={styles.dropzone} onClick={() => inputRef.current?.click()}>
              Choose a file: CSV (devices/links/IP/VLANs), GraphML, draw.io XML, Nmap XML,
              topology/NetBox JSON, switch command output (.txt: CDP/LLDP neighbours, ARP
              tables), or an image/SVG background underlay.
              <br />
              CSV headers are auto-detected; SVG underlays are sanitized on import.
              <br />
              Tip: you can also paste CSV or an image straight onto the canvas (Ctrl/Cmd+V).
            </div>
          )}

          {!pending && !done && (
            <div className={styles.pasteSection}>
              <button
                type="button"
                className={styles.linkBtn}
                aria-expanded={pasteOpen}
                onClick={() => setPasteOpen((o) => !o)}
              >
                Paste command output
              </button>
              {pasteOpen && (
                <>
                  <label className={styles.pasteLabel} htmlFor="import-paste-text">
                    Command output from your switch or router
                  </label>
                  <textarea
                    id="import-paste-text"
                    className={styles.pasteArea}
                    value={pasteText}
                    spellCheck={false}
                    placeholder={
                      'core-sw1#show cdp neighbors detail\nDevice ID: dist-sw2\nInterface: GigabitEthernet1/0/1, Port ID (outgoing port): GigabitEthernet0/1'
                    }
                    onChange={(e) => setPasteText(e.target.value)}
                  />
                  <div className={styles.pasteStatus} role="status">
                    {pasteTooBig
                      ? SHOW_PASTE_TOO_BIG
                      : pasteKinds.length > 0
                        ? `Found: ${pasteKinds.map((k) => SHOW_KIND_LABELS[k]).join(', ')}`
                        : 'Nothing recognised yet — paste the output of show cdp neighbors detail, show lldp neighbors detail, or arp -a'}
                  </div>
                  <div className={styles.pasteActions}>
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.primary}`}
                      disabled={pasteTooBig || pasteKinds.length === 0}
                      onClick={previewPasted}
                    >
                      Preview
                    </button>
                  </div>
                  <details className={styles.pasteHelp}>
                    <summary>What can I paste?</summary>
                    <ul>
                      <li>Cisco IOS / IOS-XE / NX-OS: show cdp neighbors [detail], show lldp neighbors [detail], show ip arp</li>
                      <li>Arista and Juniper: show lldp neighbors [detail]</li>
                      <li>Linux: lldpctl, ip neigh, arp -a</li>
                      <li>Windows and macOS: arp -a</li>
                    </ul>
                    <p>
                      You can paste several commands, or several devices, at once. It is read
                      on this computer only and never uploaded.
                    </p>
                  </details>
                </>
              )}
            </div>
          )}

          {mediaResult && !done && (
            <>
              <div className={styles.summary}>
                <strong>{mediaResult.name}</strong> — will import a background underlay at{' '}
                <strong>
                  {mediaResult.width}×{mediaResult.height}
                </strong>
                .
              </div>
              <div className={styles.mediaPreview}>
                <img src={mediaResult.href} alt="Import preview" />
              </div>
              {mediaResult.error && (
                <div className={styles.error}>{mediaResult.error}</div>
              )}
              {mediaResult.warnings.length > 0 && (
                <div className={styles.warnings}>
                  {mediaResult.warnings.map((w, i) => (
                    <WarningLine key={i} text={w} />
                  ))}
                </div>
              )}
            </>
          )}

          {semanticResult && !done && (
            <>
              <div className={styles.summary}>
                <strong>{semanticResult.name}</strong> — will import{' '}
                <strong>{semanticResult.subnets.length}</strong> subnet(s) and{' '}
                <strong>{semanticResult.vlans.length}</strong> VLAN(s)
                {semanticResult.skipped > 0 && `, ${semanticResult.skipped} skipped`}.
              </div>
              <div className={styles.previewWrap}>
                <table className={styles.preview}>
                  <thead>
                    <tr>
                      <th>Kind</th>
                      <th>Value</th>
                      <th>Name</th>
                    </tr>
                  </thead>
                  <tbody>
                    {semanticResult.subnets.slice(0, 5).map((subnet) => (
                      <tr key={subnet.id}>
                        <td>Subnet</td>
                        <td>{subnet.cidr}</td>
                        <td>{subnet.name ?? ''}</td>
                      </tr>
                    ))}
                    {semanticResult.vlans.slice(0, 5).map((vlan) => (
                      <tr key={vlan.id}>
                        <td>VLAN</td>
                        <td>{vlan.vlanId}</td>
                        <td>{vlan.name}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {semanticResult.warnings.length > 0 && (
                <div className={styles.warnings}>
                  {semanticResult.warnings.slice(0, 30).map((w, i) => (
                    <WarningLine key={i} text={w} />
                  ))}
                </div>
              )}
            </>
          )}

          {graphResult && !done && (
            <>
              <div className={styles.summary}>
                <strong>{graphResult.name}</strong> — will import{' '}
                <strong>{graphResult.result.devices.length}</strong> devices and{' '}
                <strong>{graphResult.result.links.length}</strong> links
                {graphResult.result.skipped > 0 &&
                  `, ${graphResult.result.skipped} skipped`}
                .
              </div>
              {inferredLinks > 0 && (
                <div className={styles.summary}>
                  {inferredLinks} of the links {inferredLinks === 1 ? 'is' : 'are'} inferred
                  from ARP: they show which addresses were seen, not how they are cabled.
                </div>
              )}
              {existingNames > 0 && (
                <div className={styles.summary}>
                  <WarningLine
                    text={`${existingNames} of these names already exist in your design — they'll be added as separate devices.`}
                  />
                </div>
              )}
              {graphResult.result.warnings.length > 0 && (
                <div className={styles.warnings}>
                  {graphResult.result.warnings.slice(0, 30).map((w, i) => (
                    <WarningLine key={i} text={w} />
                  ))}
                </div>
              )}
            </>
          )}

          {text && !done && parsed && (
            <>
              <div className={styles.kindRow}>
                <span
                  style={{
                    alignSelf: 'center',
                    color: 'var(--chrome-fg-muted)',
                    fontSize: 12,
                  }}
                >
                  {fileName} — importing as:
                </span>
                <button
                  className={`${styles.kindBtn} ${kind === 'devices' ? styles.active : ''}`}
                  onClick={() => reMap('devices')}
                >
                  Devices
                </button>
                <button
                  className={`${styles.kindBtn} ${kind === 'links' ? styles.active : ''}`}
                  onClick={() => reMap('links')}
                >
                  Links
                </button>
              </div>

              <div className={styles.mapGrid}>
                {fields.map((f) => (
                  <FieldRow
                    key={f.key}
                    label={f.key}
                    headers={parsed.headers}
                    value={mapping[f.key] ?? ''}
                    onChange={(v) => setMapping((m) => ({ ...m, [f.key]: v || null }))}
                  />
                ))}
              </div>

              <div className={styles.previewWrap}>
                <table className={styles.preview}>
                  <thead>
                    <tr>
                      {parsed.headers.map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {parsed.rows.slice(0, 5).map((row, i) => (
                      <tr key={i}>
                        {parsed.headers.map((h) => (
                          <td key={h}>{row[h]}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {result && (
                <div className={styles.summary}>
                  Will import{' '}
                  <strong>{result.devices.length + result.links.length}</strong> {kind}
                  {result.skipped > 0 && ` · ${result.skipped} row(s) skipped`}
                  {parsed.rows.length > 5 && ` · ${parsed.rows.length} rows total`}
                </div>
              )}
              {result && result.warnings.length > 0 && (
                <div className={styles.warnings}>
                  {result.warnings.slice(0, 30).map((w, i) => (
                    <WarningLine key={i} text={w} />
                  ))}
                  {result.warnings.length > 30 && (
                    <div>…and {result.warnings.length - 30} more.</div>
                  )}
                </div>
              )}
            </>
          )}

          {done && (
            <div className={styles.summary}>
              <div className={styles.messageLine}>
                <NexIcon name="check" />
                <span>
                  Imported <strong>{done.count}</strong> {done.noun}
                  {done.count === 1 ? '' : 's'}
                  {done.skipped > 0 && `, skipped ${done.skipped} row(s)`}. Undo (Ctrl+Z)
                  reverts the whole import.
                </span>
              </div>
              {done.warnings.length > 0 && (
                <div className={styles.warnings} style={{ marginTop: 8 }}>
                  {done.warnings.slice(0, 30).map((w, i) => (
                    <WarningLine key={i} text={w} />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className={styles.foot}>
          <input
            ref={inputRef}
            type="file"
            accept=".csv,.graphml,.drawio,.xml,.json,.txt,.log,.cfg,.svg,.png,.jpg,.jpeg,.webp,.gif,text/csv,text/plain,application/xml,application/json,image/*"
            style={{ display: 'none' }}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file) await pickFile(file);
              e.target.value = '';
            }}
          />
          {done ? (
            <button className={`${styles.btn} ${styles.primary}`} onClick={onClose}>
              Done
            </button>
          ) : (
            <>
              {pending && (
                <button className={styles.btn} onClick={() => inputRef.current?.click()}>
                  Choose another file
                </button>
              )}
              <button className={styles.btn} onClick={onClose}>
                Cancel
              </button>
              <button
                className={`${styles.btn} ${styles.primary}`}
                disabled={!canCommit}
                onClick={commit}
              >
                Import
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function FieldRow({
  label,
  headers,
  value,
  onChange,
}: {
  label: string;
  headers: string[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <>
      <label>{label}</label>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">— not mapped —</option>
        {headers.map((h) => (
          <option key={h} value={h}>
            {h}
          </option>
        ))}
      </select>
    </>
  );
}
