import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useProjectStore, type Projection } from '@/store/projectStore';
import {
  WHOLE_LEFT_OUT,
  exportDiagramSvg,
  formatHasLogo,
  formatHasScope,
  logoInDrawing,
  handoffPlan,
  runExport,
  withoutLayers,
  sceneNetworkDoc,
  type ExportFormat,
  type ExportOptions,
  type ExportScene,
} from '@/io/export';
import { ExportStopped, MIN_LEGIBLE_PT, drawingArea, viewBoxOf, type PageSize } from '@/io/export/pdf';
import { drawnAt, planSheets, type PdfPages, type SplitBy } from '@/io/export/pdfPages';
import { readable, waysToSplit } from '@/io/export/handoff';
import { RasterSizeError } from '@/io/export/raster';
import { documentRules } from '@/io/export/rulesReport';
import { networkDocToMarkdown, type DocSection } from '@/io/export/networkDoc';
import { loadSpriteData, type SpriteData } from '@/canvas/sprites';
import { currentColourView, useColourStore } from '@/canvas/colour/colourStore';
import { COLOUR_BY, type ColourBy } from '@/model/colourBy';
import { lockForCopy } from '@/persistence/passwordPrompt';
import { keys } from '@/lib/platform';
import { isParked } from '@/model/parked';
import { belongs } from '@/model/topologyRole';
import { NexIcon } from '@/ui/icons/NexIcon';
import { LogoSwitch } from '@/ui/logo/LogoSwitch';
import { useLogoSwitch } from '@/ui/logo/useBrand';
import { HandoffPages } from './HandoffPages';
import { useModalDialog } from './useModalDialog';
import styles from './ImportDialog.module.css';

/**
 * Export dialog (Phase 3 upgrade): live preview, crop-to-selection, custom
 * filename, DPI/scale slider, transparent checkerboard preview, and a ZIP package.
 * The preview is the very SVG the chosen format writes (exportDiagramSvg), and the
 * ZIP package is always the whole project, so Scope isn't offered for it.
 */
const FORMATS: { key: ExportFormat; label: string }[] = [
  { key: 'png', label: 'PNG' },
  { key: 'jpg', label: 'JPG' },
  { key: 'svg', label: 'SVG' },
  { key: 'html', label: 'HTML (viewer)' },
  { key: 'doc-html', label: 'Documentation (HTML)' },
  { key: 'doc-md', label: 'Documentation (Markdown)' },
  { key: 'pdf', label: 'PDF' },
  { key: 'zip', label: 'ZIP package' },
  { key: 'csv-inventory', label: 'CSV · Inventory' },
  { key: 'csv-links', label: 'CSV · Links' },
  { key: 'csv-rules', label: 'CSV · Rules' },
];

/** Render-irrelevant defaults for the preview's options (see previewInput). */
type Orientation = ExportOptions['orientation'];

const PREVIEW_BASE = {
  scale: 2,
  quality: 0.92,
  pageSize: 'a4',
  orientation: 'landscape',
  fileName: '',
} as const;

/** Rows a section (and its subsections) lists, for the documentation outline. */
function sectionRows(s: DocSection): number {
  return (s.table?.rows.length ?? 0) + (s.subsections ?? []).reduce((n, c) => n + sectionRows(c), 0);
}

const MD_PREVIEW_LINES = 120;
const NO_WAYS: ReturnType<typeof waysToSplit> = [];
/** Zones were the first parts a PDF could be split by, and keep the name they had. */
const pagesFor = (by: SplitBy): PdfPages => (by === 'zones' ? 'areas' : by);

type Scope = 'all' | 'selection';
type ExportMessage = { tone: 'success' | 'warning' | 'error'; text: string };

export function ExportDialog({ onClose }: { onClose: () => void }) {
  const store = useProjectStore.getState;
  const projectName = useProjectStore((s) => s.projectName);
  const selection = useProjectStore((s) => s.selection);
  const rev = useProjectStore((s) => s.rev); // refresh preview on model change
  const { titleId, dialogProps } = useModalDialog(onClose);
  const [format, setFormat] = useState<ExportFormat>('png');
  const [scope, setScope] = useState<Scope>('all');
  const [withHidden, setWithHidden] = useState(false);
  const [withRackOnly, setWithRackOnly] = useState(true);
  const [scale, setScale] = useState(2);
  const [transparent, setTransparent] = useState(true);
  const [bgColor, setBgColor] = useState('#ffffff');
  const [includeLabels, setIncludeLabels] = useState(true);
  const [modern, setModern] = useState(false);
  const [projection, setProjection] = useState<Projection>(() => store().projection);
  const blueprint = projection === 'blueprint';
  const [highlightHealth, setHighlightHealth] = useState(() => store().showHealth);
  // Starts on what the canvas shows.
  const [colourBy, setColourBy] = useState<ColourBy | null>(() => useColourStore.getState().by);
  const colour = useMemo(() => {
    void rev;
    return colourBy && currentColourView(colourBy);
  }, [colourBy, rev]);
  const [quality, setQuality] = useState(0.92);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<ExportMessage | null>(null);

  const isRaster =
    format === 'png' || format === 'jpg' || format === 'pdf' || format === 'zip';
  const isImage = format === 'png' || format === 'jpg' || format === 'svg';
  const supportsTransparent = format === 'png' || format === 'svg';
  const isCsv = format.startsWith('csv');
  const isDoc = format === 'doc-html' || format === 'doc-md';
  // doc-md has no diagram; doc-html embeds one, so it keeps the render options.
  const hasDiagramOptions = !isCsv && format !== 'doc-md';
  const declaredRules = useProjectStore((s) => s.invariantsEnabled.size + s.customRules.length);
  // Whose network it is belongs to its names: without them, the logo goes too.
  const logo = useLogoSwitch();
  const nameless = hasDiagramOptions && !isDoc && format !== 'zip' && !includeLabels;
  const brand = logo.on && !nameless ? logo.brand : null;
  const hasScope = formatHasScope(format);
  const effectiveScope: Scope = hasScope ? scope : 'all';

  // What the canvas hides: the layers that are off now, by hand or by the view in use.
  const hidden = useMemo(() => {
    void rev;
    const st = store();
    const layers = new Set(st.layersAll().filter((l) => !st.isLayerVisible(l.id)).map((l) => l.id));
    const all = { devices: st.devicesAll(), links: st.linksAll(), objects: st.objectsAll().filter((o) => o.kind !== 'text' || !o.rackScope) };
    const shown = withoutLayers(all, layers);
    return {
      layers,
      count:
        all.devices.length - shown.devices.length + (all.links.length - shown.links.length) + (all.objects.length - shown.objects.length),
    };
  }, [rev, store]);
  const leaveOut = withHidden ? undefined : hidden.layers;
  const leftOut = `${hidden.count} item${hidden.count === 1 ? '' : 's'} on hidden layers`;
  const without = !withHidden && hidden.count > 0 && effectiveScope === 'all' && format !== 'csv-rules';

  // Gear drawn on the diagram that belongs only in a rack. Hiding it on the canvas changes
  // nothing here: an export has it until somebody says otherwise.
  const rackOnly = useMemo(() => {
    void rev;
    return new Set(store().devicesAll().filter((d) => !isParked(d) && belongs(d) === 'rack').map((d) => d.id));
  }, [rev, store]);
  const hasRackOnly = rackOnly.size > 0 && hasScope && !isCsv && effectiveScope === 'all';
  const noRackOnly = hasRackOnly && !withRackOnly;

  // Scope the scene to the selection if requested (and the format honors a scope).
  const scene = useMemo((): ExportScene => {
    void rev;
    const allD = store().devicesAll();
    const allL = store().linksAll();
    const allO = store().objectsAll();
    const doc = store().getDocument();
    const whole = {
      vlans: doc.vlans,
      subnets: doc.subnets,
      racks: doc.racks,
      projectName,
      doc,
      // Rules describe the whole design, so they're never cut to the export scope.
      // What is on hidden layers counts in them and isn't named.
      rules: documentRules(doc, leaveOut),
      hiddenLayers: leaveOut,
    };
    if (effectiveScope === 'all') {
      const all = withoutLayers({ devices: allD, links: allL, objects: allO, ...whole }, leaveOut);
      if (!noRackOnly) return all;
      return {
        ...all,
        devices: all.devices.filter((d) => !rackOnly.has(d.id)),
        links: all.links.filter((l) => !rackOnly.has(l.sourceId) && !rackOnly.has(l.targetId)),
      };
    }
    const sel = new Set(selection);
    const selectedLinks = allL.filter((l) => sel.has(l.id));
    const endpointIds = new Set<string>();
    for (const link of selectedLinks) {
      endpointIds.add(link.sourceId);
      endpointIds.add(link.targetId);
    }
    const devices = allD.filter((d) => sel.has(d.id) || endpointIds.has(d.id));
    const objects = allO.filter((o) => sel.has(o.id));
    const devSet = new Set(devices.map((d) => d.id));
    const links = allL.filter(
      (l) =>
        sel.has(l.id) ||
        (devSet.has(l.sourceId) &&
          devSet.has(l.targetId) &&
          sel.has(l.sourceId) &&
          sel.has(l.targetId)),
    );
    return { devices, links, objects, ...whole };
  }, [effectiveScope, selection, store, rev, projectName, leaveOut, noRackOnly, rackOnly]);

  // Artwork loads off the render path; until then the preview shows lettered tiles.
  const [sprites, setSprites] = useState<SpriteData>();
  useEffect(() => {
    if (blueprint) return;
    let live = true;
    const drawn = format === 'zip' ? scene.doc.devices : scene.devices;
    loadSpriteData(drawn, projection === 'iso' ? 'iso' : 'hero')
      .then((s) => live && setSprites(s))
      .catch(() => undefined); // the export itself reports a failure
    return () => {
      live = false;
    };
  }, [scene, format, projection, blueprint]);

  // How a PDF would come out, to suggest pages that can be read and say what each choice gives.
  const [pageSize, setPageSize] = useState<PageSize>(() => (/^en-(US|CA)$/i.test(navigator.language) ? 'letter' : 'a4'));
  const [orientation, setOrientation] = useState<Orientation>('best');
  const [pages, setPages] = useState<PdfPages | null>(null);
  const [skipPages, setSkipPages] = useState<ReadonlySet<string>>(WHOLE_LEFT_OUT);
  const [arrange, setArrange] = useState(true);
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null);
  const stopped = useRef(false);
  const layout = useMemo(() => {
    const none = { namePt: Infinity, sheets: 1, ways: NO_WAYS, suggest: 'one' as PdfPages };
    if (format !== 'pdf' || scene.devices.length === 0) return none;
    const whole = viewBoxOf(exportDiagramSvg(scene, { ...PREVIEW_BASE, format, background: '#ffffff', includeLabels, projection, modern, colour }));
    const rooms = (orientation === 'best' ? (['landscape', 'portrait'] as const) : [orientation]).map((o) => drawingArea({ pageSize, orientation: o }));
    const large = (r: { w: number; h: number }) => 11 * Math.min(r.w / whole.w, r.h / whole.h);
    const room = rooms.reduce((a, b) => (large(b) > large(a) * 1.08 ? b : a));
    const ways = waysToSplit(scene);
    const { sheets } = planSheets(whole, room, scene.devices.map((d) => drawnAt(d, projection === 'iso')));
    const namePt = large(room);
    const suggest: PdfPages = namePt >= MIN_LEGIBLE_PT ? 'one' : ways[0] ? pagesFor(ways[0].by) : 'sheets';
    return { namePt, sheets: sheets.length, ways, suggest };
  }, [format, scene, includeLabels, projection, modern, colour, pageSize, orientation]);
  const possible = (p: PdfPages) => p === 'one' || (p === 'sheets' ? layout.sheets > 1 : layout.ways.some((w) => pagesFor(w.by) === p));
  const pagesNow = pages && possible(pages) ? pages : layout.suggest;

  // One option set for the preview AND the export, so the file is what you saw.
  const health = useProjectStore((s) => s.health);
  const opts = useMemo(
    (): ExportOptions => ({
      format,
      scale,
      background: supportsTransparent && transparent ? null : bgColor,
      includeLabels,
      quality,
      pageSize,
      orientation,
      pages: pagesNow,
      skipPages,
      arrange,
      fileName,
      projection,
      health: highlightHealth ? health : null,
      modern,
      colour,
      brand,
    }),
    [format, scale, supportsTransparent, transparent, bgColor, includeLabels, quality, pageSize, orientation, pagesNow, skipPages, arrange, fileName, projection, highlightHealth, health, modern, colour, brand],
  );
  // Every page of a handoff, as it will print: the window shows them, and says which can't be read.
  const by = format === 'pdf' ? (layout.ways.find((w) => pagesFor(w.by) === pagesNow)?.by ?? null) : null;
  const issues = useProjectStore((s) => s.issues);
  const planOpts = useMemo(
    (): ExportOptions => ({
      ...PREVIEW_BASE, format: 'pdf', background: '#ffffff', includeLabels, projection, health: highlightHealth ? health : null, modern, colour, sprites,
      pageSize, orientation, arrange,
    }),
    [includeLabels, projection, highlightHealth, health, modern, colour, sprites, pageSize, orientation, arrange],
  );
  const planInput = useDeferredValue(useMemo(() => ({ scene: { ...scene, issues }, opts: planOpts, by }), [scene, issues, planOpts, by]));
  const planned = useMemo(() => (planInput.by && planInput.scene.devices.length > 0 ? handoffPlan(planInput.scene, planInput.opts, planInput.by) : null), [planInput]);
  // Ticks answer at once: leaving a page out draws nothing again.
  const plan = useMemo(() => planned && planned.map((p) => ({ ...p, skipped: skipPages.has(p.key) })), [planned, skipPages]);
  const showPlan = by !== null && plan !== null && plan.length > 0;
  const told = showPlan ? readable(plan, { pageSize, arrange }) : null;
  const noPages = showPlan && plan.every((p) => p.skipped);
  // The preview only depends on what changes the SVG: the scope and these render
  // fields. Scale, quality, filename and page settings never do, so they are kept
  // out of the memo's inputs (by primitive fields) and cost no re-serialisation.
  const isZip = format === 'zip';
  const previewBackground = supportsTransparent && transparent ? null : bgColor;
  const previewHealth = highlightHealth ? health : null;
  const inDrawing = logoInDrawing({ format, pages: pagesNow });
  const previewInput = useMemo(
    () => ({
      scene,
      opts: {
        ...PREVIEW_BASE,
        format: isZip ? ('zip' as const) : ('png' as const),
        background: previewBackground,
        includeLabels,
        projection,
        health: previewHealth,
        modern,
        colour,
        sprites,
        brand: inDrawing ? brand : null,
      } satisfies ExportOptions,
    }),
    [scene, isZip, previewBackground, includeLabels, projection, previewHealth, modern, colour, sprites, inDrawing, brand],
  );
  // The as-built document, rebuilt only when the design or project name changes (the
  // scene's identity), never for the filename or other option edits.
  const networkDoc = useMemo(() => (isDoc ? sceneNetworkDoc(scene) : null), [isDoc, scene]);
  const mdPreview = useMemo(
    () =>
      format === 'doc-md' && networkDoc
        ? networkDocToMarkdown(networkDoc).split('\n').slice(0, MD_PREVIEW_LINES).join('\n')
        : '',
    [format, networkDoc],
  );
  const deferredInput = useDeferredValue(previewInput);
  const previewStale = deferredInput !== previewInput;
  const previewUrl = useMemo(
    () =>
      isDoc || by
        ? ''
        : 'data:image/svg+xml;charset=utf-8,' +
          encodeURIComponent(exportDiagramSvg(deferredInput.scene, deferredInput.opts)),
    [deferredInput, isDoc, by],
  );

  async function doExport() {
    const kept = format === 'zip' ? await lockForCopy() : { lock: null };
    if (!kept) return;
    setBusy(true);
    setMsg(null);
    try {
      stopped.current = false;
      const outcome = await runExport({ ...scene, issues, lock: kept.lock }, opts, (done, of) => {
        setProgress({ done, of });
        return !stopped.current;
      });
      setMsg(
        outcome.warning
          ? { tone: 'warning', text: outcome.warning }
          : { tone: 'success', text: `Exported ${outcome.fileName}${without ? `. Left out ${leftOut}` : ''}` },
      );
    } catch (e) {
      if (e instanceof ExportStopped) {
        setMsg({ tone: 'warning', text: 'Stopped. No file was made.' });
        return;
      }
      const reason = (e as Error).message.replace(/[.\s]+$/, '');
      const remedy =
        e instanceof RasterSizeError ? ' Export SVG instead: it is vector and has no size limit.' : '';
      setMsg({ tone: 'error', text: `Export failed: ${reason}.${remedy}` });
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  const counts = {
    devices: isCsv || format === 'zip' ? scene.devices.length : scene.devices.filter((d) => !isParked(d)).length,
    links: scene.links.length,
    objects: scene.objects.length,
  };
  const count = counts.devices + counts.links + counts.objects;
  const empty = count === 0 && !isCsv && !isDoc;
  const countSummary = `${counts.devices} device${counts.devices === 1 ? '' : 's'}, ${counts.links} link${
    counts.links === 1 ? '' : 's'
  }, ${counts.objects} object${counts.objects === 1 ? '' : 's'}`;
  const rulesNote =
    declaredRules === 0 ? '' : ` + ${declaredRules} declared rule${declaredRules === 1 ? '' : 's'}, checked on the whole design`;

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.dialog} {...dialogProps} onClick={(e) => e.stopPropagation()}>
        <div className={styles.head}>
          <h2 id={titleId}>Export</h2>
          <button className={styles.close} onClick={onClose} aria-label="Close">
            <NexIcon name="close" />
          </button>
        </div>
        <div className={styles.body}>
          <div className={styles.kindRow} style={{ flexWrap: 'wrap' }}>
            {FORMATS.map((f) => (
              <button
                key={f.key}
                className={`${styles.kindBtn} ${format === f.key ? styles.active : ''}`}
                onClick={() => setFormat(f.key)}
              >
                {f.label}
              </button>
            ))}
          </div>

          {isDoc && networkDoc && (
            <div
              aria-label="Documentation preview"
              style={{
                marginBottom: 12,
                borderRadius: 8,
                border: '1px solid var(--chrome-border)',
                maxHeight: 220,
                overflow: 'auto',
                padding: 10,
                fontSize: 12,
              }}
            >
              {format === 'doc-md' ? (
                <pre style={{ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 11 }}>{mdPreview}</pre>
              ) : (
                <ol style={{ margin: 0, paddingLeft: 20 }}>
                  {networkDoc.sections.map((sec) => {
                    const rows = sectionRows(sec);
                    return (
                      <li key={sec.id}>
                        {sec.title}
                        {rows > 0 && (
                          <span style={{ color: 'var(--chrome-fg-muted)' }}>
                            {` · ${rows} row${rows === 1 ? '' : 's'}`}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          )}

          {showPlan && !empty && (
            <HandoffPages
              pages={plan}
              pageSize={pageSize}
              onSkip={(key, out) =>
                setSkipPages((s) => {
                  const next = new Set(s);
                  if (out) next.add(key);
                  else next.delete(key);
                  return next;
                })
              }
            />
          )}

          {!isCsv && !isDoc && !(showPlan && !empty) && (
            <div
              style={{
                marginBottom: 12,
                borderRadius: 8,
                overflow: 'hidden',
                border: '1px solid var(--chrome-border)',
                background:
                  supportsTransparent && transparent
                    ? 'repeating-conic-gradient(#0000000d 0% 25%, transparent 0% 50%) 50% / 16px 16px'
                    : bgColor,
                display: 'grid',
                position: 'relative',
                placeItems: 'center',
                minHeight: 160,
                maxHeight: 220,
              }}
            >
              {empty ? (
                <span style={{ color: 'var(--chrome-fg-muted)', fontSize: 12 }}>
                  Nothing to preview{' '}
                  {effectiveScope === 'selection' ? '(no selection)' : '(empty canvas)'}
                </span>
              ) : (
                <>
                  <span
                    aria-live="polite"
                    style={{
                      position: 'absolute',
                      margin: 6,
                      fontSize: 11,
                      color: 'var(--chrome-fg-muted)',
                      alignSelf: 'start',
                      justifySelf: 'end',
                    }}
                  >
                    {previewStale ? 'Updating preview…' : ''}
                  </span>
                <img
                  src={previewUrl}
                  alt="Export preview"
                  style={{ maxWidth: '100%', maxHeight: 218, objectFit: 'contain', opacity: previewStale ? 0.6 : 1 }}
                />
                </>
              )}
            </div>
          )}

          <div className={styles.mapGrid}>
            {/* Rules describe the whole design, and a package is the whole project,
                so neither has a scope. */}
            {hasScope && (
              <>
                <label htmlFor="export-scope">Scope</label>
                <select id="export-scope" value={scope} onChange={(e) => setScope(e.target.value as Scope)}>
                  <option value="all">Entire diagram</option>
                  <option value="selection">Selection only ({selection.size})</option>
                </select>
              </>
            )}

            {hidden.count > 0 && effectiveScope === 'all' && (
              <>
                <label>Hidden layers</label>
                <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                  <input type="checkbox" checked={withHidden} onChange={(e) => setWithHidden(e.target.checked)} />
                  Include what is on them ({hidden.count} item{hidden.count === 1 ? '' : 's'})
                </label>
              </>
            )}

            {hasRackOnly && (
              <>
                <label>Rack-only gear</label>
                <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                  <input type="checkbox" checked={withRackOnly} onChange={(e) => setWithRackOnly(e.target.checked)} />
                  Include what is only in the rack ({rackOnly.size} on the diagram)
                </label>
              </>
            )}

            {isRaster && !(format === 'pdf' && pagesNow !== 'one') && (
              <>
                <label>Scale / DPI</label>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input
                    type="range"
                    min={0.5}
                    max={4}
                    step={0.5}
                    value={scale}
                    onChange={(e) => setScale(Number(e.target.value))}
                    style={{ flex: 1 }}
                  />
                  <span style={{ fontVariantNumeric: 'tabular-nums', fontSize: 12 }}>
                    {scale}×
                  </span>
                </div>
              </>
            )}
            {isImage && (
              <>
                <label>Background</label>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  {/* A blueprint is pale ink on its own paper — never transparent. */}
                  {blueprint && <span>Blueprint paper</span>}
                  {!blueprint && supportsTransparent && (
                    <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                      <input
                        type="checkbox"
                        checked={transparent}
                        onChange={(e) => setTransparent(e.target.checked)}
                      />
                      Transparent
                    </label>
                  )}
                  {!blueprint && (!supportsTransparent || !transparent) && (
                    <input
                      type="color"
                      value={bgColor}
                      onChange={(e) => setBgColor(e.target.value)}
                    />
                  )}
                </div>
              </>
            )}
            {format === 'jpg' && (
              <>
                <label>Quality</label>
                <input
                  type="range"
                  min={0.5}
                  max={1}
                  step={0.01}
                  value={quality}
                  onChange={(e) => setQuality(Number(e.target.value))}
                />
              </>
            )}
            {hasDiagramOptions && (
              <>
                <label>Labels</label>
                <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                  <input
                    type="checkbox"
                    checked={includeLabels}
                    onChange={(e) => setIncludeLabels(e.target.checked)}
                  />
                  Include device names
                </label>
                <label htmlFor="export-projection">Projection</label>
                <select
                  id="export-projection"
                  value={projection}
                  onChange={(e) => setProjection(e.target.value as Projection)}
                >
                  <option value="flat">Flat (2D)</option>
                  <option value="iso">Isometric</option>
                  <option value="blueprint">Blueprint sheet (title block, on blue paper)</option>
                </select>
                <label htmlFor="export-colour">Color by</label>
                <select
                  id="export-colour"
                  value={colourBy ?? ''}
                  onChange={(e) => setColourBy((e.target.value || null) as ColourBy | null)}
                >
                  <option value="">Off</option>
                  {COLOUR_BY.map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.label} (with legend)
                    </option>
                  ))}
                </select>
                <label>Style</label>
                <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                  <input
                    type="checkbox"
                    checked={modern && !blueprint}
                    disabled={blueprint}
                    onChange={(e) => setModern(e.target.checked)}
                  />
                  Modern (cards, shadows, dot grid)
                </label>
              </>
            )}
            {hasDiagramOptions && (
              <>
                {/* The grid is label | control pairs: this row needs its label cell. */}
                <label>Risks</label>
                <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                  <input
                    type="checkbox"
                    checked={highlightHealth}
                    onChange={(e) => setHighlightHealth(e.target.checked)}
                  />
                  Highlight risks (SPOF / conflicts)
                </label>
              </>
            )}
            {format === 'pdf' && (
              <>
                <label htmlFor="export-pages">Pages</label>
                <select id="export-pages" value={pagesNow} onChange={(e) => setPages(e.target.value as PdfPages)}>
                  <option value="one">
                    Everything on one page{layout.namePt < MIN_LEGIBLE_PT ? ` (names print at ${Math.max(1, Math.round(layout.namePt))} pt)` : ''}
                  </option>
                  {layout.sheets > 1 && <option value="sheets">Readable size, over {layout.sheets} sheets and an index</option>}
                  {layout.ways.map((w) => (
                    <option key={w.by} value={pagesFor(w.by)}>
                      A page for each {w.label}: {w.areas.length} and an overview
                    </option>
                  ))}
                </select>
                <label htmlFor="export-paper">Paper</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <select id="export-paper" value={pageSize} onChange={(e) => setPageSize(e.target.value as PageSize)}>
                    <option value="a4">A4</option>
                    <option value="letter">Letter</option>
                    <option value="a3">A3</option>
                  </select>
                  <select aria-label="Orientation" value={orientation} onChange={(e) => setOrientation(e.target.value as Orientation)}>
                    <option value="best">Turned to fit</option>
                    <option value="landscape">Landscape</option>
                    <option value="portrait">Portrait</option>
                  </select>
                </div>
              </>
            )}
            {by && (
              <>
                <label>Small text</label>
                <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                  <input type="checkbox" checked={arrange} onChange={(e) => setArrange(e.target.checked)} />
                  Arrange a page anew where its text would be too small. Only on paper
                </label>
              </>
            )}
            {logo.brand && (formatHasLogo(format) || logo.brand.organisation) && !isCsv && (
              <>
                <label>Logo</label>
                <LogoSwitch
                  {...logo}
                  brand={logo.brand}
                  leftOut={nameless ? 'Left out, because the names are.' : null}
                  where={
                    format === 'doc-md' ? 'Text only: the organisation’s name goes in.' : inDrawing ? (blueprint ? 'In the title block.' : 'Above the drawing.') : format === 'pdf' ? 'At the top of every page.' : 'At the top of the page.'
                  }
                />
              </>
            )}
            <label htmlFor="export-filename">Filename</label>
            <input
              id="export-filename"
              value={fileName}
              placeholder={`${projectName} (auto)`}
              onChange={(e) => setFileName(e.target.value)}
            />
          </div>

          <div className={styles.summary}>
            {isDoc && networkDoc
              ? `${networkDoc.sections.length} sections · ${scene.devices.length} device${
                  scene.devices.length === 1 ? '' : 's'
                } · whole design${format === 'doc-html' ? ' · diagram embedded, opens offline' : ''}`
              : format === 'csv-rules'
              ? declaredRules === 0
                ? `No rules declared yet — declare some in the Rules tab (or type one in ${keys('⌘K')}).`
                : `Exports ${declaredRules} declared rule${declaredRules === 1 ? '' : 's'} with status and, for each broken one, every offender and why — checked against the whole design.`
              : isCsv
              ? `Exports the ${format === 'csv-inventory' ? 'device inventory' : 'link list'} as CSV.`
              : format === 'zip'
                ? `Packages the whole project${scope === 'selection' ? ', not just the selection' : ''}: .nexmap + PNG + SVG + PDF + CSVs + validation report (${countSummary}${rulesNote}).`
                : format === 'html'
                  ? `A single self-contained .html file with a pan/zoom viewer — opens in any browser, 100% local, no NexMap needed (${countSummary}${rulesNote}).`
                  : `Exports ${scope === 'selection' ? 'the selection' : 'the whole diagram'} (${countSummary}${format === 'pdf' ? rulesNote : ''}).`}
            {hidden.count > 0 && effectiveScope === 'all' && (
              <div>
                {withHidden
                  ? 'Hidden layers are included.'
                  : format === 'csv-rules'
                    ? 'What is on hidden layers is judged too, and not named.'
                    : `Leaves out ${leftOut}${isDoc ? ' and says so in the document' : ''}.${
                        format === 'zip' ? ' Only project.nexmap, to open in NexMap, keeps everything.' : ''
                      }`}
              </div>
            )}
          </div>
          {told?.advice && (
            <div className={styles.summary} role="status" style={{ color: 'var(--sev-warn)' }}>
              <div className={styles.messageLine}>
                <NexIcon name="warning" />
                <span>{told.advice}</span>
              </div>
            </div>
          )}
          {format === 'pdf' && pagesNow === 'one' && layout.namePt < MIN_LEGIBLE_PT && (
            <div className={styles.summary} role="status" style={{ color: 'var(--sev-warn)' }}>
              <div className={styles.messageLine}>
                <NexIcon name="warning" />
                <span>
                  On one page the names print at about {Math.max(1, Math.round(layout.namePt))} pt, too small to read. Choose more <b>Pages</b>, or larger paper.
                </span>
              </div>
            </div>
          )}
          {msg && (
            <div
              className={styles.summary}
              style={{
                color:
                  msg.tone === 'success'
                    ? 'var(--sev-info)'
                    : msg.tone === 'warning'
                      ? 'var(--sev-warn)'
                      : 'var(--sev-error)',
              }}
            >
              <div className={styles.messageLine}>
                <NexIcon name={msg.tone === 'success' ? 'check' : 'warning'} />
                <span>{msg.text}</span>
              </div>
            </div>
          )}
        </div>
        <div className={styles.foot}>
          {progress && progress.of > 1 && (
            <button className={styles.btn} onClick={() => (stopped.current = true)}>
              Stop
            </button>
          )}
          <button className={styles.btn} onClick={onClose}>
            Close
          </button>
          <button
            className={`${styles.btn} ${styles.primary}`}
            onClick={doExport}
            disabled={busy || (empty && !isCsv) || noPages}
          >
            {progress ? `Page ${progress.done} of ${progress.of}…` : busy ? 'Exporting…' : 'Export'}
          </button>
        </div>
      </div>
    </div>
  );
}
