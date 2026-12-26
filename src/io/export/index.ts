/**
 * Export orchestrator: format → build-from-model → download. One entry point so
 * the dialog stays declarative and the build/download wiring lives in one place.
 */
import type { CanvasObject, Device, Link, NexMapDocument, Rack, Subnet, Vlan } from '@/model/types';
import { protectText, type Lock } from '@/persistence/vault';
import { buildDiagramSvg, withoutLayers, type DiagramRenderOptions } from './diagram';
import { loadSpriteData } from '@/canvas/sprites';
import { buildStandaloneHtml } from './html';
import { rasterize, downloadBlob, scaleWarning } from './raster';
import { buildPdf, pdfWarning, type PageSize, buildPagedPdf, drawingArea, viewBoxOf, MIN_LEGIBLE_PT, type PdfPage } from './pdf';
import { areasBy, drawnAt, planSheets, type PdfPages, type SplitBy } from './pdfPages';
import { isSplit, planHandoff, type HandoffPage } from './handoff';
import { exportInventoryCsv, exportLinksCsv, exportRulesCsv } from './csvExport';
import { buildRulesReport, hasDeclaredRules, type RulesReportInput } from './rulesReport';
import { buildPackageZip, packageSvg } from './zip';
import { buildNetworkDoc, networkDocToHtml, networkDocToMarkdown, type ValidationIssueLike } from './networkDoc';
import { localDate } from './diagram';
import type { Brand } from '@/model/logo';
import { pdfLogo } from './pdfLogo';

export { localDate, withoutLayers } from './diagram';

export type ExportFormat =
  | 'png'
  | 'jpg'
  | 'svg'
  | 'pdf'
  | 'html'
  | 'csv-inventory'
  | 'csv-links'
  | 'csv-rules'
  | 'doc-html'
  | 'doc-md'
  | 'zip';

/**
 * Whether a format honors the export scope. The ZIP package is always the whole
 * project (see zip.ts), and the rules report and the network documentation always
 * the whole design.
 */
export function formatHasScope(format: ExportFormat): boolean {
  return format !== 'zip' && format !== 'csv-rules' && format !== 'doc-html' && format !== 'doc-md';
}

export interface ExportScene {
  devices: Device[];
  links: Link[];
  objects: CanvasObject[];
  vlans: Vlan[];
  subnets: Subnet[];
  racks: Rack[];
  projectName: string;
  /** The whole document. The ZIP package is built from it alone, never from the scope above. */
  doc: NexMapDocument;
  /** The whole design + its declared rules, for the rules report (never scoped). */
  rules?: RulesReportInput;
  /**
   * Layers to leave out of the formats that cover the whole project (the ZIP
   * package and the documentation). Of the ZIP package, only the editable file stays complete. The other formats draw the
   * scope above, which is already without them.
   */
  hiddenLayers?: ReadonlySet<string>;
  /** The open project's password: its editable file inside a package keeps it. */
  lock?: Lock | null;
  /** Validation issues the app already computed, for the network documentation (else it computes them). */
  issues?: readonly ValidationIssueLike[];
}

export interface ExportOptions extends DiagramRenderOptions {
  format: ExportFormat;
  scale: number;
  quality: number; // jpg
  pageSize: PageSize;
  /** `best` turns the paper the way each drawing prints largest. */
  orientation: 'portrait' | 'landscape' | 'best';
  fileName: string;
  /** PDF only: how it is spread over pages. Default: one page. */
  pages?: PdfPages;
  /** Pages of a handoff to leave out, by key. Default: the whole diagram on one page. */
  skipPages?: ReadonlySet<string>;
  /** The project's logo and organisation, wherever the format has a place for them. Null = without. */
  brand?: Brand | null;
  /** Arrange a page of a handoff anew, on paper only, where its names would be too small. */
  arrange?: boolean;
}

/** The whole diagram on one page is offered beside the readable pages, not printed unless asked for. */
export const WHOLE_LEFT_OUT: ReadonlySet<string> = new Set(['whole']);

/** Whether a format has a place for the logo. Lists and Markdown have none for a picture. */
export function formatHasLogo(format: ExportFormat): boolean {
  return !format.startsWith('csv') && format !== 'doc-md';
}

/** The logo is in the drawing itself. Pages of a PDF and web pages have it in their head instead. */
export function logoInDrawing(opts: Pick<ExportOptions, 'format' | 'pages'>): boolean {
  if (opts.format === 'pdf') return !opts.pages || opts.pages === 'one';
  return opts.format === 'png' || opts.format === 'jpg' || opts.format === 'svg' || opts.format === 'zip';
}

function renderOptions(opts: ExportOptions): DiagramRenderOptions {
  return {
    // JPEG has no alpha, so it always gets paper.
    background: opts.format === 'jpg' ? (opts.background ?? '#ffffff') : opts.background,
    includeLabels: opts.includeLabels,
    projection: opts.projection,
    health: opts.health,
    modern: opts.modern,
    sprites: opts.sprites,
    colour: opts.colour,
    brand: logoInDrawing(opts) ? opts.brand : null,
  };
}

/**
 * The diagram a format renders. The Export dialog previews exactly this, and the
 * export writes exactly this, so the preview can't drift from the file.
 */
export function exportDiagramSvg(scene: ExportScene, opts: ExportOptions): string {
  return opts.format === 'zip'
    ? packageSvg({ doc: scene.doc, projectName: scene.projectName, hiddenLayers: scene.hiddenLayers }, renderOptions(opts))
    : buildDiagramSvg(scene, renderOptions(opts));
}

function safeName(name: string, ext: string): string {
  const base =
    name
      .trim()
      .replace(/[\\/:*?"<>|]+/g, '_')
      .slice(0, 80) || 'nexmap';
  return base.endsWith(`.${ext}`) ? base : `${base}.${ext}`;
}

/** Where a drawing prints larger: the way to turn the paper when nobody said. */
function wayFor(svg: string, opts: Pick<ExportOptions, 'orientation' | 'pageSize'>): 'portrait' | 'landscape' {
  if (opts.orientation !== 'best') return opts.orientation;
  const box = viewBoxOf(svg);
  const ratio = (orientation: 'portrait' | 'landscape') => {
    const room = drawingArea({ pageSize: opts.pageSize, orientation });
    return Math.min(room.w / box.w, room.h / box.h);
  };
  return ratio('portrait') > ratio('landscape') * 1.08 ? 'portrait' : 'landscape';
}

/** How the drawing is split: `areas` are the zones, or the sites where no zone is drawn. */
export function splitOf(scene: ExportScene, pages: PdfPages | undefined): SplitBy | null {
  if (pages === 'areas') return areasBy(scene, scene.doc, 'zones') ? 'zones' : areasBy(scene, scene.doc, 'site') ? 'site' : null;
  return pages && isSplit(pages) && areasBy(scene, scene.doc, pages) ? pages : null;
}

/** A page for each site, zone or view, with the overview before them; those left out are marked. */
export function handoffPlan(scene: ExportScene, opts: ExportOptions, by: SplitBy): HandoffPage[] {
  return planHandoff(scene, {
    by,
    pageSize: opts.pageSize,
    orientation: opts.orientation,
    arrange: opts.arrange ?? true,
    skip: opts.skipPages ?? WHOLE_LEFT_OUT,
    iso: opts.projection === 'iso',
    sprites: opts.projection === 'blueprint' ? undefined : opts.sprites,
    draw: (part) => exportDiagramSvg({ ...scene, ...part }, opts),
  });
}

/** The pages of a multi-page PDF, from the same builder as every other export. */
export function pdfPages(scene: ExportScene, opts: ExportOptions, whole = exportDiagramSvg(scene, opts)): PdfPage[] {
  const by = splitOf(scene, opts.pages);
  if (by) return handoffPlan(scene, opts, by).filter((p) => !p.skipped);
  const iso = opts.projection === 'iso';
  const { sheets, ratio } = planSheets(viewBoxOf(whole), drawingArea({ ...opts, orientation: wayFor(whole, opts) }), scene.devices.map((d) => drawnAt(d, iso)));
  if (sheets.length < 2) return [{ title: 'Diagram', svg: whole }];
  return [
    { title: 'Which sheet is where', svg: whole, sheets },
    ...sheets.map((s) => ({ title: `Sheet ${s.name}`, svg: whole, crop: s, ratio })),
  ];
}

export interface ExportOutcome {
  fileName: string;
  warning?: string;
}

/** The network documentation always covers `scene.doc`, never the export scope. */
export function sceneNetworkDoc(scene: ExportScene) {
  return buildNetworkDoc({ doc: scene.doc, hiddenLayers: scene.hiddenLayers, issues: scene.issues, rules: scene.rules, date: localDate() });
}

export async function runExport(
  scene: ExportScene,
  options: ExportOptions,
  /** After each page of a PDF; false stops the export (`ExportStopped`). */
  onPage?: (done: number, of: number) => boolean | void,
): Promise<ExportOutcome> {
  const { devices, links } = scene;
  let opts = options;

  if (opts.format === 'csv-inventory') {
    const csv = exportInventoryCsv(devices);
    const fn = safeName(opts.fileName || `${scene.projectName}-inventory`, 'csv');
    downloadBlob(new Blob([csv], { type: 'text/csv' }), fn);
    return { fileName: fn };
  }
  if (opts.format === 'csv-links') {
    const csv = exportLinksCsv(links, devices);
    const fn = safeName(opts.fileName || `${scene.projectName}-links`, 'csv');
    downloadBlob(new Blob([csv], { type: 'text/csv' }), fn);
    return { fileName: fn };
  }

  if (opts.format === 'csv-rules') {
    const csv = exportRulesCsv(
      scene.rules ?? { devices, links, subnets: scene.subnets, invariants: [], customRules: [] },
    );
    const fn = safeName(opts.fileName || `${scene.projectName}-rules`, 'csv');
    downloadBlob(new Blob([csv], { type: 'text/csv' }), fn);
    return { fileName: fn };
  }

  if (opts.format === 'doc-md') {
    const md = networkDocToMarkdown(sceneNetworkDoc(scene), opts.brand);
    const fn = safeName(opts.fileName || `${scene.projectName}-documentation`, 'md');
    downloadBlob(new Blob([md], { type: 'text/markdown;charset=utf-8' }), fn);
    return { fileName: fn };
  }
  // The renderers are pure, so the artwork is loaded up front. The package and the
  // documentation draw the whole design, not the scope.
  if (!opts.sprites && opts.projection !== 'blueprint') {
    const drawn = formatHasScope(opts.format) ? devices : scene.doc.devices;
    opts = { ...opts, sprites: await loadSpriteData(drawn, opts.projection === 'iso' ? 'iso' : 'hero') };
  }

  if (opts.format === 'doc-html') {
    // The same diagram the SVG export writes, for the whole design.
    const diagramSvg = exportDiagramSvg(
      withoutLayers({ ...scene, devices: scene.doc.devices, links: scene.doc.links, objects: scene.doc.objects }, scene.hiddenLayers),
      opts,
    );
    const html = networkDocToHtml(sceneNetworkDoc(scene), { diagramSvg, brand: opts.brand });
    const fn = safeName(opts.fileName || `${scene.projectName}-documentation`, 'html');
    downloadBlob(new Blob([html], { type: 'text/html' }), fn);
    return { fileName: fn };
  }

  if (opts.format === 'zip') {
    const { blob, warning } = await buildPackageZip(
      { doc: scene.doc, projectName: scene.projectName, hiddenLayers: scene.hiddenLayers },
      { scale: opts.scale, render: renderOptions(opts) },
      scene.lock ? await protectText(JSON.stringify(scene.doc, null, 2), scene.lock) : undefined,
    );
    const fn = safeName(opts.fileName || `${scene.projectName}-package`, 'zip');
    downloadBlob(blob, fn);
    return { fileName: fn, warning };
  }

  const svg = exportDiagramSvg(scene, opts);

  if (opts.format === 'svg') {
    const fn = safeName(opts.fileName || scene.projectName, 'svg');
    downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), fn);
    return { fileName: fn };
  }

  // The shareable formats carry the declared rules too (whole design, like the CSV).
  const rulesReport = hasDeclaredRules(scene.rules) ? buildRulesReport(scene.rules) : [];

  if (opts.format === 'html') {
    const html = buildStandaloneHtml(svg, {
      projectName: scene.projectName,
      deviceCount: devices.length,
      linkCount: links.length,
      rules: rulesReport,
      brand: opts.brand,
    });
    const fn = safeName(opts.fileName || scene.projectName, 'html');
    downloadBlob(new Blob([html], { type: 'text/html' }), fn);
    return { fileName: fn };
  }

  if (opts.format === 'pdf' && opts.pages && opts.pages !== 'one') {
    const pages = pdfPages(scene, opts, svg);
    if (pages.length === 0) throw new Error('every page is left out');
    const made = await buildPagedPdf(pages, { pageSize: opts.pageSize, orientation: wayFor(svg, opts), scale: opts.scale }, rulesReport, scene.projectName, localDate(), onPage, await pdfLogo(opts.brand));
    const fn = safeName(opts.fileName || scene.projectName, 'pdf');
    downloadBlob(made.blob, fn);
    return {
      fileName: fn,
      warning:
        made.smallest < MIN_LEGIBLE_PT
          ? `Made ${made.pages} pages. The names on the fullest one print at about ${Math.max(1, Math.round(made.smallest))} pt, too small to read: try larger paper, or pages for smaller places.`
          : undefined,
    };
  }

  if (opts.format === 'pdf') {
    const { blob, raster, fitRatio, capped } = await buildPdf(
      svg,
      { pageSize: opts.pageSize, orientation: wayFor(svg, opts), scale: opts.scale },
      rulesReport,
      scene.projectName,
    );
    const fn = safeName(opts.fileName || scene.projectName, 'pdf');
    downloadBlob(blob, fn);
    return {
      fileName: fn,
      warning: [scaleWarning(opts.scale, raster), pdfWarning({ fitRatio, capped })].filter(Boolean).join(' ') || undefined,
    };
  }

  // png / jpg
  const mime = opts.format === 'png' ? 'image/png' : 'image/jpeg';
  const result = await rasterize(svg, {
    scale: opts.scale,
    mimeType: mime,
    background: renderOptions(opts).background,
    quality: opts.quality,
  });
  const fn = safeName(opts.fileName || scene.projectName, opts.format);
  downloadBlob(result.blob, fn);
  return { fileName: fn, warning: scaleWarning(opts.scale, result) };
}
