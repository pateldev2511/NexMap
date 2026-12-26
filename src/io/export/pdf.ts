/**
 * Single-page PDF export (docs/archive/2026-05-mvp-plan.md DA-ENG-H1: MVP = single page; multi-page tiling
 * + inventory/IP/validation appendices are Post-MVP). The one appendix it has: the
 * declared rules, when there are any.
 *
 * MVP embeds a high-DPI raster of the model-built SVG, fitted to the chosen page.
 * Crisp vector PDF (drawing primitives directly) is a tracked Post-MVP refinement;
 * raster keeps fonts/strokes faithful and avoids the svg2pdf fidelity pitfalls the
 * review flagged, which is the right tradeoff for a quick "export a PDF" MVP.
 */
import type { Box, Crossing, Sheet } from './pdfPages';
import { rasterize, svgDimensions, type RasterResult } from './raster';
import { pdfSafe, rulesReportLines, rulesVerdict, type RuleReportEntry } from './rulesReport';

export type PageSize = 'a4' | 'letter' | 'a3';

export interface PdfOptions {
  pageSize: PageSize;
  orientation: 'portrait' | 'landscape';
  scale: number; // raster DPI multiplier
}

/** The slice of jsPDF the rules appendix draws with (so it's testable on a real doc). */
interface PdfDoc {
  addPage(): unknown;
  setFontSize(size: number): unknown;
  setFont(name: string, style: string): unknown;
  text(text: string, x: number, y: number): unknown;
  splitTextToSize(text: string, maxWidth: number): string[];
  internal: { pageSize: { getWidth(): number; getHeight(): number } };
}

/**
 * Append the declared rules after the diagram: the verdict, then each rule with
 * its status and every offender with its reason, flowing onto more pages as needed.
 */
export function appendRulesPages(doc: PdfDoc, rules: readonly RuleReportEntry[], projectName: string): void {
  if (rules.length === 0) return;
  const margin = 40;
  const lineH = 14;
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  doc.addPage();
  let y = margin + 6;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(pdfSafe(`${projectName || 'NexMap diagram'} - declared rules`), margin, y);
  y += lineH * 1.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`${rulesVerdict(rules)}, checked against the whole design when exported.`, margin, y);
  y += lineH * 1.5;
  for (const line of rulesReportLines(rules)) {
    const offender = line.startsWith('    ');
    doc.setFont('helvetica', offender ? 'normal' : 'bold');
    for (const part of doc.splitTextToSize(line.trimStart(), pageW - margin * 2 - (offender ? 16 : 0))) {
      if (y > pageH - margin) {
        doc.addPage();
        y = margin + 6;
      }
      doc.text(part, margin + (offender ? 16 : 0), y);
      y += lineH;
    }
  }
}

/** Print resolution the embedded raster is budgeted for. */
export const PDF_TARGET_DPI = 300;
/** Hard budget on the embedded raster, in pixels (16 megapixels). */
export const PDF_MAX_PIXELS = 16e6;
/** Page margin around the fitted diagram, in pt. */
const PAGE_MARGIN = 24;
/** Device label size in buildSvg, in scene px (1 scene px = 1 pt before fitting). */
export const LABEL_PX = 11;
/** Text this large is easy to read on paper. */
const GOOD_PT = 7.5;
/** Below this many printed points a label is hard to read. */
export const MIN_LEGIBLE_PT = 6;

export interface PdfRasterPlan {
  /** Raster scale to request (never above what was asked). */
  scale: number;
  /** Printed points per scene px: how much the page shrinks the diagram. */
  fitRatio: number;
  /** True when the pixel budget pushed the scale below 1x. */
  capped: boolean;
}

/**
 * The raster scale a PDF page actually needs: enough for 300 dpi at the size the
 * diagram prints, never more than asked, never more than the pixel budget, and
 * never below 1x because of the dpi rule alone (small scenes stay as they were).
 */
export function planPdfRaster(p: {
  sceneW: number;
  sceneH: number;
  availWpt: number;
  availHpt: number;
  requestedScale: number;
}): PdfRasterPlan {
  const sceneW = Math.max(1, p.sceneW);
  const sceneH = Math.max(1, p.sceneH);
  const fitRatio = Math.min(p.availWpt / sceneW, p.availHpt / sceneH);
  const dpiScale = (fitRatio * PDF_TARGET_DPI) / 72;
  const pixelCap = Math.sqrt(PDF_MAX_PIXELS / (sceneW * sceneH));
  const scale = Math.min(p.requestedScale, Math.max(dpiScale, 1), pixelCap);
  return { scale, fitRatio, capped: pixelCap < 1 && scale < 1 };
}

/** Legibility and budget warnings for a planned PDF; undefined when there is nothing to say. */
export function pdfWarning(plan: Pick<PdfRasterPlan, 'fitRatio' | 'capped'>): string | undefined {
  const parts: string[] = [];
  const labelPt = LABEL_PX * plan.fitRatio;
  if (labelPt < MIN_LEGIBLE_PT) {
    parts.push(
      `Labels will print at about ${labelPt < 1 ? labelPt.toFixed(1) : Math.round(labelPt)} pt on this page \u2014 export a single view, or pick a larger page.`,
    );
  }
  if (plan.capped) {
    parts.push('Diagram is very large \u2014 the PDF image was reduced to stay within 16 megapixels.');
  }
  return parts.length ? parts.join(' ') : undefined;
}

/** Constructor options for the PDF: compress streams (the image is the bulk of the file). */
export function pdfDocOptions(opts: PdfOptions) {
  return { orientation: opts.orientation, unit: 'pt' as const, format: opts.pageSize, compress: true };
}

/** The slice of jsPDF that embeds the diagram image. */
interface ImageDoc {
  addImage(
    data: Uint8Array,
    format: string,
    x: number,
    y: number,
    w: number,
    h: number,
    alias?: string,
    compression?: 'NONE' | 'FAST' | 'MEDIUM' | 'SLOW',
  ): unknown;
}

/** Centre `png` (PNG bytes) on the page at drawW x drawH pt, Flate-compressed. */
export function addDiagramImage(
  doc: ImageDoc,
  png: Uint8Array,
  pageW: number,
  pageH: number,
  drawW: number,
  drawH: number,
): void {
  doc.addImage(png, 'PNG', (pageW - drawW) / 2, (pageH - drawH) / 2, drawW, drawH, 'nexmap-diagram', 'FAST');
}

export interface PdfResult {
  blob: Blob;
  raster: RasterResult;
  /** Printed points per scene px (see planPdfRaster). */
  fitRatio: number;
  /** The scale the raster was planned at (what the PDF embeds, before any canvas clamp). */
  effectiveScale: number;
  /** The pixel budget reduced the image below 1x. */
  capped: boolean;
}

/** The PDF plus the raster it embeds, so a caller can warn when that came out smaller than asked. */
export async function buildPdf(
  svg: string,
  opts: PdfOptions,
  rules: readonly RuleReportEntry[] = [],
  projectName = '',
): Promise<PdfResult> {
  // Lazy-load jsPDF so non-PDF users don't pay for it (it pulls in html2canvas).
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF(pdfDocOptions(opts));
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();

  // Page geometry first, so the raster is sized for what will actually print.
  const { w: sceneW, h: sceneH } = svgDimensions(svg);
  const plan = planPdfRaster({
    sceneW,
    sceneH,
    availWpt: pageW - PAGE_MARGIN * 2,
    availHpt: pageH - PAGE_MARGIN * 2,
    requestedScale: opts.scale,
  });
  const raster = await rasterize(svg, { scale: plan.scale, mimeType: 'image/png', background: '#ffffff' });

  const png = await blobBytes(raster.blob);
  addDiagramImage(doc, png, pageW, pageH, sceneW * plan.fitRatio, sceneH * plan.fitRatio);
  appendRulesPages(doc, rules, projectName);
  return {
    blob: doc.output('blob'),
    raster,
    fitRatio: plan.fitRatio,
    effectiveScale: plan.scale,
    capped: plan.capped,
  };
}

/** Space for the title above and the page number below each drawing. */
const HEAD = 26;
const FOOT = 18;
const ROW = 12;

/** Room for the drawing on a page of a multi-page PDF, in points. */
export function drawingArea(opts: Pick<PdfOptions, 'pageSize' | 'orientation'>): { w: number; h: number } {
  const [short, long] = { a4: [595.28, 841.89], letter: [612, 792], a3: [841.89, 1190.55] }[opts.pageSize] as [number, number];
  const [w, h] = opts.orientation === 'landscape' ? [long, short] : [short, long];
  return { w: w - PAGE_MARGIN * 2, h: h - PAGE_MARGIN * 2 - HEAD - FOOT };
}

/** Where a page's drawing goes on: a small sign beside something in it (scene px). */
export interface PageTag {
  x: number;
  y: number;
  /** Titles of the pages it goes on on. */
  pages: readonly string[];
}

/** Room for the logo in the head of a page, in points. */
export const LOGO_ROOM = { w: 96, h: 20 } as const;

/** Whose document it is, in the head of every page. */
export interface PageLogo {
  organisation: string;
  /** PNG, on white. */
  picture: { data: Uint8Array; w: number; h: number } | null;
}

export interface PdfPage {
  title: string;
  svg: string;
  /** Draw this part of the SVG only, at exactly this many points per pixel. */
  crop?: Box;
  ratio?: number;
  /** Outlined and named on top: where each sheet is. */
  sheets?: readonly Sheet[];
  /** Turned the other way than the rest of the document (a wide table). */
  orientation?: PdfOptions['orientation'];
  /** Listed under the drawing. */
  crossings?: readonly Crossing[];
  /** What the signs and colours on this page mean: an SVG in points, as wide as the drawing area. */
  legend?: string;
  tags?: readonly PageTag[];
  /** Printed for the whole picture, not to be read: small text on it is no news. */
  picture?: boolean;
}

export const viewBoxOf = (svg: string): Box => {
  const v = /viewBox="([-\d.e]+) ([-\d.e]+) ([-\d.e]+) ([-\d.e]+)"/.exec(svg)?.slice(1).map(Number) ?? [0, 0, 800, 600];
  return { x: v[0]!, y: v[1]!, w: v[2]!, h: v[3]! };
};

/** The same drawing seen through another window. */
export function cropSvg(svg: string, box: Box): string {
  return svg.replace(/^<svg([^>]*)>/, (_, attrs: string) =>
    `<svg${attrs.replace(/ width="[^"]*"/, '').replace(/ height="[^"]*"/, '').replace(/ viewBox="[^"]*"/, '')} width="${box.w}" height="${box.h}" viewBox="${box.x} ${box.y} ${box.w} ${box.h}">`,
  );
}

type PagedOptions = Pick<PdfOptions, 'pageSize' | 'orientation'>;

export interface PageFit {
  orientation: PdfOptions['orientation'];
  /** Printed points per scene px. */
  ratio: number;
  /** How large the names print (points). */
  pt: number;
  /** Rows of the list of links under the drawing; the rest goes on pages after it. */
  rows: number;
  perPage: number;
  /** Pages it takes, its list included. */
  pages: number;
  listH: number;
  legendH: number;
  area: { w: number; h: number };
}

/** How a page comes out on paper: the preview says it, and `buildPagedPdf` does it. */
export function pageFit(page: PdfPage, opts: PagedOptions): PageFit {
  const orientation = page.orientation ?? opts.orientation;
  const area = drawingArea({ ...opts, orientation });
  // The list under a drawing may take a third of the page; the rest goes on pages after it.
  const under = Math.floor((area.h / 3 - ROW * 1.5) / ROW);
  const perPage = Math.floor((area.h + HEAD + FOOT - ROW * 4) / ROW);
  const all = page.crossings?.length ?? 0;
  const legendH = page.legend ? Math.min(area.h / 5, viewBoxOf(page.legend).h) + 6 : 0;
  const box = page.crop ?? viewBoxOf(page.svg);
  const heightOf = (n: number) => (n > 0 ? ROW * 1.5 + n * ROW : 0);
  // A handful of devices shouldn't be blown up to fill the sheet.
  const ratioWith = (n: number) => Math.min(area.w / box.w, (area.h - heightOf(n) - legendH) / box.h, page.ratio ?? 1.1);
  // Where the list would make the names too small, it gets a page of its own.
  const crowded = all > 6 && LABEL_PX * ratioWith(Math.min(all, under)) < GOOD_PT && ratioWith(0) > ratioWith(Math.min(all, under)) * 1.06;
  const rows = crowded ? 0 : Math.min(all, under);
  const listH = heightOf(rows);
  const ratio = ratioWith(rows);
  return { orientation, ratio, pt: LABEL_PX * ratio, rows, perPage, pages: 1 + Math.ceil((all - rows) / perPage), listH, legendH, area };
}

/** The number printed on each page, by its title, and how many there are. */
export function pageNumbers(pages: readonly PdfPage[], opts: PagedOptions): { numberOf: Map<string, number>; total: number } {
  const numberOf = new Map<string, number>();
  let total = 0;
  for (const p of pages) {
    numberOf.set(p.title, total + 1);
    total += pageFit(p, opts).pages;
  }
  return { numberOf, total };
}

/** The page's drawing with its signs on it: "p. 4" where a link goes on on page 4. */
export function signedSvg(page: PdfPage, numberOf: ReadonlyMap<string, number>): string {
  if (!page.tags?.length) return page.svg;
  const box = page.crop ?? viewBoxOf(page.svg);
  const signs = page.tags.flatMap(({ x: at, y, pages }) => {
    const n = [...new Set(pages.flatMap((p) => numberOf.get(p) ?? []))].sort((a, b) => a - b);
    if (n.length === 0) return [];
    const label = `p. ${n.length > 4 ? `${n.slice(0, 3).join(', ')} +${n.length - 3}` : n.join(', ')}`;
    const w = label.length * 5.6 + 10;
    const x = Math.min(at, box.x + box.w - w - 2);
    return [
      `<g data-goes-on=""><rect x="${x.toFixed(1)}" y="${(y - 8).toFixed(1)}" width="${w.toFixed(1)}" height="16" rx="8" fill="#1d4ed8" stroke="#ffffff" stroke-width="1.5"/>` +
        `<text x="${(x + w / 2).toFixed(1)}" y="${(y + 3.8).toFixed(1)}" fill="#ffffff" font-size="10.5" font-weight="700" text-anchor="middle">${label}</text></g>`,
    ];
  });
  return page.svg.replace(/<\/svg>\s*$/, `${signs.join('')}</svg>`);
}

/** Thrown when somebody stops an export; nothing was written. */
export class ExportStopped extends Error {
  override name = 'ExportStopped';
}

/**
 * A PDF of several drawings: a title and page number on each, and where connections go on.
 * Pages are drawn one after another, so a large design needs no more memory than a small one.
 */
export async function buildPagedPdf(
  pages: readonly PdfPage[],
  opts: PdfOptions,
  rules: readonly RuleReportEntry[] = [],
  projectName = '',
  date = '',
  /** Called after each page; false stops. */
  onPage?: (done: number, of: number) => boolean | void,
  logo: PageLogo | null = null,
): Promise<{ blob: Blob; pages: number; smallest: number }> {
  const { jsPDF } = await import('jspdf');
  const way = (p?: PdfPage) => p?.orientation ?? opts.orientation;
  const doc = new jsPDF(pdfDocOptions({ ...opts, orientation: way(pages[0]) }));
  let pageW = doc.internal.pageSize.getWidth();
  let pageH = doc.internal.pageSize.getHeight();
  // Counted first, so a reference to a page is the number printed on it.
  const { numberOf, total } = pageNumbers(pages, opts);
  let current = 0;
  const footer = () => {
    current++;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor('#64748b');
    doc.text(`Page ${current} of ${total}`, pageW - PAGE_MARGIN, pageH - PAGE_MARGIN + 6, { align: 'right' });
    doc.text(pdfSafe(date), PAGE_MARGIN, pageH - PAGE_MARGIN + 6);
  };
  let smallest = Infinity;

  for (const [i, page] of pages.entries()) {
    if (i > 0) doc.addPage(opts.pageSize, way(page));
    const { area, ratio, rows: fits, perPage, listH, legendH, pt } = pageFit(page, opts);
    pageW = doc.internal.pageSize.getWidth();
    pageH = doc.internal.pageSize.getHeight();
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor('#1c2733');
    const title = pdfSafe(page.title).slice(0, 90);
    const titleW = doc.getTextWidth(title);
    doc.text(title, PAGE_MARGIN, PAGE_MARGIN + 11);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor('#64748b');
    const picture = logo?.picture;
    if (picture) doc.addImage(picture.data, 'PNG', pageW - PAGE_MARGIN - picture.w, PAGE_MARGIN - 4 + (LOGO_ROOM.h - picture.h) / 2, picture.w, picture.h, 'nexmap-logo', 'FAST');
    const right = pageW - PAGE_MARGIN - (picture ? picture.w + 10 : 0);
    let whose = pdfSafe([logo?.organisation, projectName].filter(Boolean).join(' - ')).slice(0, 120);
    // Beside a logo there is less room: the end of the line gives way, never the title.
    if (logo) while (whose.length > 3 && doc.getTextWidth(whose) > right - PAGE_MARGIN - titleW - 16) whose = `${whose.slice(0, -4)}...`;
    else whose = whose.slice(0, 80);
    if (!logo || whose.length > 3) doc.text(whose, right, PAGE_MARGIN + 11, { align: 'right' });
    footer();

    const all = page.crossings ?? [];
    const box = page.crop ?? viewBoxOf(page.svg);
    const room = { w: area.w, h: area.h - listH - legendH };
    smallest = Math.min(smallest, page.sheets || page.picture ? Infinity : pt);
    const scale = Math.min(Math.max((ratio * 200) / 72, 1), Math.sqrt(PDF_MAX_PIXELS / Math.max(1, box.w * box.h)), 4);
    // JPEG: a dozen pages of PNG artwork made files of 40 MB, too big to email.
    const svg = signedSvg(page, numberOf);
    const raster = await rasterize(page.crop ? cropSvg(svg, page.crop) : svg, { scale, mimeType: 'image/jpeg', quality: 0.92, background: '#ffffff' });
    const [w, h] = [box.w * ratio, box.h * ratio];
    const x = PAGE_MARGIN + (room.w - w) / 2;
    const y = PAGE_MARGIN + HEAD + (page.crop ? 0 : (room.h - h) / 2);
    doc.addImage(await blobBytes(raster.blob), 'JPEG', x, y, w, h, `page-${i}`);
    if (page.legend) {
      const l = viewBoxOf(page.legend);
      const k = Math.min(1, (legendH - 6) / l.h);
      const key = await rasterize(page.legend, { scale: 200 / 72, mimeType: 'image/jpeg', quality: 0.92, background: '#ffffff' });
      doc.addImage(await blobBytes(key.blob), 'JPEG', PAGE_MARGIN, PAGE_MARGIN + HEAD + room.h + 6, l.w * k, l.h * k, `key-${i}`);
    }
    // On screen a sign leads to its page.
    for (const t of page.tags ?? []) {
      const to = numberOf.get(t.pages[0] ?? '');
      if (to && t.pages.length === 1) doc.link(x + (t.x - box.x) * ratio, y + (t.y - 8 - box.y) * ratio, 40 * ratio, 16 * ratio, { pageNumber: to });
    }

    for (const s of page.sheets ?? []) {
      const at = { x: x + (s.x - box.x) * ratio, y: y + (s.y - box.y) * ratio };
      doc.setDrawColor('#2563eb');
      doc.setLineWidth(0.6);
      doc.rect(at.x, at.y, s.w * ratio, s.h * ratio);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor('#2563eb');
      const label = `${s.name}  p. ${numberOf.get(`Sheet ${s.name}`) ?? ''}`;
      doc.setFillColor('#ffffff');
      doc.rect(at.x + 1, at.y + 1, doc.getTextWidth(label) + 6, 13, 'F');
      doc.text(label, at.x + 4, at.y + 11);
    }

    const list = (rows: readonly Crossing[], top: number) => {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor('#1c2733');
      doc.text('Links to other pages', PAGE_MARGIN, top);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      rows.forEach((c, k) => {
        const rowY = top + ROW * (k + 1);
        const cut = (s: string, width: number) => {
          let t = pdfSafe(s);
          while (t.length > 1 && doc.getTextWidth(t) > width) t = t.slice(0, -1);
          return t.length < pdfSafe(s).length ? `${t.slice(0, -1)}...` : t;
        };
        const to = c.page && numberOf.get(c.page);
        const where = !c.page ? '' : to ? `${c.page}, page ${to}` : `${c.page}, not in this file`;
        doc.text(cut(c.from, area.w * 0.26), PAGE_MARGIN, rowY);
        doc.text(cut(`to ${c.to}`, area.w * 0.26), PAGE_MARGIN + area.w * 0.28, rowY);
        doc.text(cut(c.about, area.w * 0.22), PAGE_MARGIN + area.w * 0.56, rowY);
        doc.text(cut(where, area.w * 0.2), PAGE_MARGIN + area.w * 0.8, rowY);
        if (to) doc.link(PAGE_MARGIN + area.w * 0.8, rowY - ROW + 3, area.w * 0.2, ROW, { pageNumber: to });
      });
    };
    if (fits > 0) list(all.slice(0, fits), PAGE_MARGIN + HEAD + room.h + legendH + ROW);
    for (let from = Math.max(0, fits); from < all.length; from += perPage) {
      doc.addPage(opts.pageSize, way(page));
      footer();
      doc.text(pdfSafe(`${page.title}, continued from page ${numberOf.get(page.title)}`), PAGE_MARGIN, PAGE_MARGIN + 6);
      list(all.slice(from, from + perPage), PAGE_MARGIN + ROW * 2.5);
    }
    if (onPage?.(i + 1, pages.length) === false) throw new ExportStopped('The export was stopped');
  }
  doc.setTextColor('#000000');
  appendRulesPages(doc, rules, projectName);
  for (const p of pages) doc.outline.add(null, pdfSafe(p.title), { pageNumber: numberOf.get(p.title)! });
  return { blob: doc.output('blob'), pages: doc.getNumberOfPages(), smallest };
}

/** Blob bytes; FileReader fallback for environments (jsdom) whose Blob lacks arrayBuffer(). */
export async function blobBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') return new Uint8Array(await blob.arrayBuffer());
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}
