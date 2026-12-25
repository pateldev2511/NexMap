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
import { drawnAt, planAreas, planSheets, type PdfPages } from './pdfPages';
import { exportInventoryCsv, exportLinksCsv, exportRulesCsv } from './csvExport';
import { buildRulesReport, hasDeclaredRules, type RulesReportInput } from './rulesReport';
import { buildPackageZip, packageSvg } from './zip';
import { buildNetworkDoc, networkDocToHtml, networkDocToMarkdown, type ValidationIssueLike } from './networkDoc';
import { localDate } from './diagram';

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
  orientation: 'portrait' | 'landscape';
  fileName: string;
  /** PDF only: how it is spread over pages. Default: one page. */
  pages?: PdfPages;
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

/** The pages of a multi-page PDF, from the same builder as every other export. */
export function pdfPages(scene: ExportScene, opts: ExportOptions, whole = exportDiagramSvg(scene, opts)): PdfPage[] {
  if (opts.pages === 'areas') {
    const areas = planAreas(scene, scene.doc);
    if (areas)
      return [
        { title: 'Overview', svg: whole },
        ...areas.map((a) => ({
          title: a.name,
          svg: exportDiagramSvg({ ...scene, devices: a.devices, links: a.links, objects: a.objects }, opts),
          crossings: a.crossings,
        })),
      ];
  }
  const iso = opts.projection === 'iso';
  const { sheets, ratio } = planSheets(viewBoxOf(whole), drawingArea(opts), scene.devices.map((d) => drawnAt(d, iso)));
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
    const md = networkDocToMarkdown(sceneNetworkDoc(scene));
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
    const html = networkDocToHtml(sceneNetworkDoc(scene), { diagramSvg });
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
    });
    const fn = safeName(opts.fileName || scene.projectName, 'html');
    downloadBlob(new Blob([html], { type: 'text/html' }), fn);
    return { fileName: fn };
  }

  if (opts.format === 'pdf' && opts.pages && opts.pages !== 'one') {
    const pages = pdfPages(scene, opts, svg);
    const made = await buildPagedPdf(pages, { pageSize: opts.pageSize, orientation: opts.orientation, scale: opts.scale }, rulesReport, scene.projectName, localDate());
    const fn = safeName(opts.fileName || scene.projectName, 'pdf');
    downloadBlob(made.blob, fn);
    return {
      fileName: fn,
      warning:
        made.smallest < MIN_LEGIBLE_PT
          ? `Made ${made.pages} pages. The names on the fullest one print at about ${Math.max(1, Math.round(made.smallest))} pt: try larger paper, or sheets.`
          : undefined,
    };
  }

  if (opts.format === 'pdf') {
    const { blob, raster, fitRatio, capped } = await buildPdf(
      svg,
      { pageSize: opts.pageSize, orientation: opts.orientation, scale: opts.scale },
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
