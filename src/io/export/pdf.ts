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
  onPage?: (done: number, of: number) => void,
): Promise<{ blob: Blob; pages: number; smallest: number }> {
  const { jsPDF } = await import('jspdf');
  const way = (p?: PdfPage) => p?.orientation ?? opts.orientation;
  const doc = new jsPDF(pdfDocOptions({ ...opts, orientation: way(pages[0]) }));
  let area = drawingArea({ ...opts, orientation: way(pages[0]) });
  let pageW = doc.internal.pageSize.getWidth();
  let pageH = doc.internal.pageSize.getHeight();
  // The list under a drawing may take a third of the page; the rest goes on pages after it.
  const under = Math.floor((area.h / 3 - ROW * 1.5) / ROW);
  const perPage = Math.floor((pageH - PAGE_MARGIN * 2 - ROW * 4) / ROW);
  // Counted first, so a reference to a page is the number printed on it.
  const numberOf = new Map<string, number>();
  let total = 0;
  for (const p of pages) {
    numberOf.set(p.title, total + 1);
    total += 1 + Math.ceil(Math.max(0, (p.crossings?.length ?? 0) - under) / perPage);
  }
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
    area = drawingArea({ ...opts, orientation: way(page) });
    pageW = doc.internal.pageSize.getWidth();
    pageH = doc.internal.pageSize.getHeight();
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor('#1c2733');
    doc.text(pdfSafe(page.title).slice(0, 90), PAGE_MARGIN, PAGE_MARGIN + 11);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor('#64748b');
    doc.text(pdfSafe(projectName).slice(0, 80), pageW - PAGE_MARGIN, PAGE_MARGIN + 11, { align: 'right' });
    footer();

    const all = page.crossings ?? [];
    const fits = Math.min(all.length, under);
    const listH = fits > 0 ? ROW * 1.5 + fits * ROW : 0;
    const box = page.crop ?? viewBoxOf(page.svg);
    const room = { w: area.w, h: area.h - listH };
    // A handful of devices shouldn't be blown up to fill the sheet.
    const ratio = Math.min(room.w / box.w, room.h / box.h, page.ratio ?? 1.1);
    smallest = Math.min(smallest, page.sheets ? Infinity : LABEL_PX * ratio);
    const scale = Math.min(Math.max((ratio * 200) / 72, 1), Math.sqrt(PDF_MAX_PIXELS / Math.max(1, box.w * box.h)), 4);
    // JPEG: a dozen pages of PNG artwork made files of 40 MB, too big to email.
    const raster = await rasterize(page.crop ? cropSvg(page.svg, page.crop) : page.svg, { scale, mimeType: 'image/jpeg', quality: 0.92, background: '#ffffff' });
    const [w, h] = [box.w * ratio, box.h * ratio];
    const x = PAGE_MARGIN + (room.w - w) / 2;
    const y = PAGE_MARGIN + HEAD + (page.crop ? 0 : (room.h - h) / 2);
    doc.addImage(await blobBytes(raster.blob), 'JPEG', x, y, w, h, `page-${i}`);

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
      doc.text('Connections to other pages', PAGE_MARGIN, top);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      rows.forEach((c, k) => {
        const rowY = top + ROW * (k + 1);
        const cut = (s: string, width: number) => {
          let t = pdfSafe(s);
          while (t.length > 1 && doc.getTextWidth(t) > width) t = t.slice(0, -1);
          return t.length < pdfSafe(s).length ? `${t.slice(0, -1)}...` : t;
        };
        const where = c.page ? `${c.page}, page ${numberOf.get(c.page) ?? '?'}` : '';
        doc.text(cut(c.from, area.w * 0.26), PAGE_MARGIN, rowY);
        doc.text(cut(`to ${c.to}`, area.w * 0.26), PAGE_MARGIN + area.w * 0.28, rowY);
        doc.text(cut(c.about, area.w * 0.22), PAGE_MARGIN + area.w * 0.56, rowY);
        doc.text(cut(where, area.w * 0.2), PAGE_MARGIN + area.w * 0.8, rowY);
      });
    };
    if (fits > 0) list(all.slice(0, fits), PAGE_MARGIN + HEAD + room.h + ROW);
    for (let from = Math.max(0, fits); from < all.length; from += perPage) {
      doc.addPage();
      footer();
      doc.text(pdfSafe(`${page.title}, continued from page ${numberOf.get(page.title)}`), PAGE_MARGIN, PAGE_MARGIN + 6);
      list(all.slice(from, from + perPage), PAGE_MARGIN + ROW * 2.5);
    }
    onPage?.(i + 1, pages.length);
  }
  doc.setTextColor('#000000');
  appendRulesPages(doc, rules, projectName);
  return { blob: doc.output('blob'), pages: doc.getNumberOfPages(), smallest };
}

/** Blob bytes; FileReader fallback for environments (jsdom) whose Blob lacks arrayBuffer(). */
async function blobBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') return new Uint8Array(await blob.arrayBuffer());
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}
