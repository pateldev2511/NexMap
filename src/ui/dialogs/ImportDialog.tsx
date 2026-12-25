import { emptyPicker } from '@/lib/emptyPicker';
import { lazy, Suspense, useMemo, useRef, useState } from 'react';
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
  unusedColumns,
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
import type { ShowKind } from '@/io/import/showCommands';
import type { FactKind } from '@/io/import/deviceFacts';
import {
  detectCommandOutput,
  readCommandOutput,
  type PastedOutput,
} from '@/io/import/mergePlan';
import type { VisioFile, VisioPlan } from '@/io/import/visioImport';
import { WarningLine } from './WarningLine';
import { MergeReview } from './MergeReview';
import { useMergeReview } from './useMergeReview';
import { DESKTOP_FILE_MESSAGE, isDesktopFileText } from '@/model/origin';
import type { Subnet, Vlan } from '@/model/types';
import { NexIcon } from '@/ui/icons/NexIcon';
import { readFileAsDataUrl } from '@/io/readFileAsDataUrl';
import { useModalDialog } from './useModalDialog';
import styles from './ImportDialog.module.css';

// The Visio reader and its review load only when someone picks a drawing.
const VisioReview = lazy(() => import('./VisioReview'));

const VISIO_EXTS = new Set(['vsdx', 'vsdm', 'vstx', 'vsd']);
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
const FACT_KIND_LABELS: Record<FactKind, string> = {
  status: 'interface status',
  vlans: 'VLANs',
  'ip-brief': 'interface addresses',
  mac: 'MAC address table',
  inventory: 'inventory',
  version: 'version',
  config: 'configuration',
};
function foundIn(text: string): string[] {
  const { show, facts } = detectCommandOutput(text);
  return [...show.map((k) => SHOW_KIND_LABELS[k]), ...facts.map((k) => FACT_KIND_LABELS[k])];
}
const SHOW_NOT_RECOGNISED =
  'NexMap looked for CDP or LLDP neighbours, ARP tables, interface status, VLANs, addresses, MAC tables, inventory and configuration, and found none. Nothing was imported.';
const SHOW_PASTE_TOO_BIG = `That is more than ${MAX_IMPORT_BYTES / 1024 / 1024} MB of text. Paste a smaller piece (one device at a time works well).`;

const PASTED_NAME = 'Pasted command output';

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
export function ImportDialog({
  onClose,
  initialText,
}: {
  onClose: () => void;
  /** Command output pasted on the canvas: opens straight on its review. */
  initialText?: string;
}) {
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
  } | null>(null);
  // Command output, reviewed as a merge with the open design.
  const [pasted, setPasted] = useState<{ name: string; data: PastedOutput } | null>(() =>
    initialText ? { name: PASTED_NAME, data: readCommandOutput(initialText, store().defaultLayerId()) } : null,
  );
  const [visio, setVisio] = useState<{ name: string; file: VisioFile } | null>(null);
  const [visioPlan, setVisioPlan] = useState<VisioPlan | null>(null);
  const [dragging, setDragging] = useState(false);
  const review = useMergeReview(pasted?.data ?? null);
  const [semanticResult, setSemanticResult] = useState<SemanticResult | null>(null);
  const [mediaResult, setMediaResult] = useState<MediaResult | null>(null);
  const [pasteOpen, setPasteOpen] = useState(!!initialText);
  const [pasteText, setPasteText] = useState(initialText ?? '');
  const inputRef = useRef<HTMLInputElement>(null);

  const fields = kind === 'devices' ? DEVICE_FIELDS : LINK_FIELDS;
  const parsed = useMemo(() => (text ? parseCsv(text) : null), [text]);
  const unused = useMemo(
    () => (parsed ? unusedColumns(parsed.headers, parsed.rows, mapping) : []),
    [parsed, mapping],
  );
  const pasteTooBig = pasteText.length > MAX_IMPORT_BYTES;
  const pasteKinds = useMemo(
    () => (pasteOpen && !pasteTooBig ? foundIn(pasteText) : []),
    [pasteOpen, pasteTooBig, pasteText],
  );

  function previewPasted() {
    if (pasteTooBig || pasteKinds.length === 0) return;
    setDone(null);
    setFileName(PASTED_NAME);
    clearPending();
    setPasted({ name: PASTED_NAME, data: readCommandOutput(pasteText, store().defaultLayerId()) });
  }

  function clearPending() {
    setText(null);
    setGraphResult(null);
    setSemanticResult(null);
    setMediaResult(null);
    setPasted(null);
    setVisio(null);
    setVisioPlan(null);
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

    if (VISIO_EXTS.has(ext)) {
      const { readVisio, VisioError } = await import('@/io/import/visioImport');
      try {
        setVisio({ name: file.name, file: readVisio(new Uint8Array(await file.arrayBuffer())) });
      } catch (err) {
        if (!(err instanceof VisioError)) throw err;
        emptyImport(file.name, `${err.message} Nothing was imported.`);
      }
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
    if (isDesktopFileText(raw)) {
      emptyImport(file.name, DESKTOP_FILE_MESSAGE);
      return;
    }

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

    // Command output. Only plain-text extensions are claimed outright; other unknown
    // extensions are tried here, but CSV never is.
    if (!['graphml', 'drawio', 'xml', 'json', 'csv', 'tsv'].includes(ext)) {
      if (foundIn(raw).length > 0) {
        setPasted({ name: file.name, data: readCommandOutput(raw, layer) });
        return;
      }
      if (SHOW_TEXT_EXTS.has(ext)) {
        emptyImport(file.name, SHOW_NOT_RECOGNISED);
        return;
      }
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
    const misfits = store().importObjects(r.devices, r.links);
    store().runValidation();
    setDone({
      count: r.devices.length + r.links.length,
      warnings: [...r.warnings, ...misfits],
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

  function commitMerge() {
    const edits = review.edits();
    const warnings = store().applyMerge(edits);
    store().revealObjects(edits.devices.map((d) => d.id));
    setDone({ count: review.picked.length, warnings, skipped: 0, noun: 'change' });
    clearPending();
  }

  function commitVisio(p: VisioPlan) {
    const warnings = store().applyMerge({
      label: 'Import Visio drawing',
      devices: p.devices,
      links: p.links,
      objects: p.objects,
      vlans: [],
      devicePatches: [],
      linkPatches: [],
      vlanPatches: [],
    });
    store().revealObjects([...p.devices, ...p.objects].map((o) => o.id));
    setDone({ count: p.devices.length + p.links.length + p.objects.length, warnings, skipped: 0, noun: 'object' });
    clearPending();
  }

  function commit() {
    if (visio) return visioPlan ? commitVisio(visioPlan) : undefined;
    if (pasted) return commitMerge();
    if (graphResult) return commitResult(graphResult.result);
    if (semanticResult) return commitSemantic(semanticResult);
    if (mediaResult) return commitMedia(mediaResult);
    if (result) commitResult(result);
  }

  const pending = !!(visio || pasted || text || graphResult || semanticResult || mediaResult);
  const canCommit = visio
    ? !!visioPlan && visioPlan.devices.length + visioPlan.objects.length > 0
    : pasted
    ? review.picked.length > 0
    : graphResult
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
            <button
              type="button"
              className={`${styles.dropzone} ${dragging ? styles.dropping : ''}`}
              onClick={() => inputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const file = e.dataTransfer.files[0];
                if (file) void pickFile(file);
              }}
            >
              <strong>Choose a file, or drop one here</strong>
              <span>Diagrams: Visio (.vsdx), draw.io, GraphML</span>
              <span>Lists: CSV of devices, links, subnets or VLANs, NetBox or topology JSON</span>
              <span>From your network: switch command output (.txt), Nmap XML</span>
              <span>Background: PNG, JPG or SVG</span>
            </button>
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
                      'core-sw1#show interfaces status\nPort      Name          Status     Vlan  Duplex  Speed Type\nGi1/0/1   Reception     connected  10    a-full  a-1000 10/100/1000BaseTX'
                    }
                    onChange={(e) => setPasteText(e.target.value)}
                  />
                  <div className={styles.pasteStatus} role="status">
                    {pasteTooBig
                      ? SHOW_PASTE_TOO_BIG
                      : pasteKinds.length > 0
                        ? `Found: ${pasteKinds.join(', ')}`
                        : 'Nothing recognised yet. Paste what a command such as show interfaces status or show cdp neighbors detail printed.'}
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
                      <li>
                        Neighbours and links: show cdp neighbors detail, show lldp neighbors detail
                      </li>
                      <li>
                        Ports: show interfaces status, show vlan brief, show ip interface brief,
                        show mac address-table
                      </li>
                      <li>Model and serial number: show inventory, show version</li>
                      <li>
                        Configuration: show running-config, or just the interface and vlan lines.
                        Passwords and other settings are ignored.
                      </li>
                      <li>Addresses seen: show ip arp, or arp -a, ip neigh and lldpctl on a computer</li>
                    </ul>
                    <p>
                      Works with Cisco IOS, IOS-XE and NX-OS, and Arista. Paste several commands or
                      devices at once, prompts included. It is read on this computer only and never
                      uploaded.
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

          {visio && !done && (
            <Suspense fallback={<div className={styles.summary}>Reading the drawing…</div>}>
              <VisioReview key={visio.name} name={visio.name} file={visio.file} onPlan={setVisioPlan} />
            </Suspense>
          )}

          {pasted && !done && (
            <MergeReview name={pasted.name} pasted={pasted.data} review={review} />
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

              {/* Above the fields, where it's seen without scrolling. */}
              {unused.length > 0 && (
                <div className={styles.summary}>Not imported (no matching field): {unused.join(', ')}</div>
              )}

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
                  Imported <strong>{done.count}</strong>{' '}
                  {done.count === 1 ? done.noun : done.noun === 'entry' ? 'entries' : `${done.noun}s`}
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
            accept=".vsdx,.vsdm,.vstx,.vsd,.csv,.graphml,.drawio,.xml,.json,.txt,.log,.cfg,.svg,.png,.jpg,.jpeg,.webp,.gif,text/csv,text/plain,application/xml,application/json,image/*"
            style={{ display: 'none' }}
            onClick={emptyPicker}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file) await pickFile(file);
            }}
          />
          {done ? (
            <button className={`${styles.btn} ${styles.primary}`} onClick={onClose}>
              Done
            </button>
          ) : (
            <>
              {pasted?.name === PASTED_NAME && (
                <button className={styles.btn} onClick={clearPending}>
                  Edit the text
                </button>
              )}
              {pending && pasted?.name !== PASTED_NAME && (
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
