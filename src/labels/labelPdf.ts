/** Writes laid-out label pages as a PDF at true size: vector text, swatches and QR codes. */
import type { LabelPage, Shape } from './labelLayout';
import { qrCache, SWATCH_EDGE } from './labelRender';
import { qrRuns, type QrCode } from './qr';
import { inPdfFont } from './textMetrics';

const PT_PER_MM = 72 / 25.4;

/** The slice of jsPDF a label needs. */
interface Doc {
  setFont(name: string, style: string): unknown;
  setFontSize(pt: number): unknown;
  text(text: string, x: number, y: number): unknown;
  setFillColor(hex: string): unknown;
  setDrawColor(hex: string): unknown;
  setLineWidth(mm: number): unknown;
  rect(x: number, y: number, w: number, h: number, style: string | null): unknown;
  fill(): unknown;
  addImage(data: string, format: string, x: number, y: number, w: number, h: number, alias?: string, compression?: 'FAST'): unknown;
}

/**
 * Text the PDF's built-in font lacks (Polish, Greek, Japanese...), drawn by the browser at
 * 600 dpi instead, so a name never prints as question marks. Null without a canvas.
 */
function textImage(s: Extract<Shape, { kind: 'text' }>): { data: string; h: number; up: number } | null {
  const px = 600 / 25.4;
  const h = s.size * 1.5;
  const up = s.size * 1.1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(s.w * px));
  canvas.height = Math.ceil(h * px);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.font = `${s.bold ? 700 : 400} ${s.size * px}px Helvetica, Arial, 'Liberation Sans', sans-serif`;
  const natural = ctx.measureText(s.text).width || 1;
  ctx.scale(canvas.width / natural, 1);
  ctx.fillText(s.text, 0, up * px);
  return { data: canvas.toDataURL('image/png'), h, up };
}

function drawShape(doc: Doc, s: Shape, ox: number, oy: number, qr: (text: string) => QrCode | null): void {
  const x = ox + s.x;
  const y = oy + s.y;
  if (s.kind === 'swatch') {
    doc.setFillColor(s.color);
    doc.setDrawColor(SWATCH_EDGE);
    doc.setLineWidth(0.1);
    doc.rect(x, y, s.w, s.h, 'FD');
    doc.setFillColor('#000000');
  } else if (s.kind === 'picture') {
    doc.addImage(s.href, 'PNG', x, y, s.w, s.h, 'logo', 'FAST'); // one copy for all labels
  } else if (s.kind === 'text') {
    if (!inPdfFont(s.text)) {
      const img = textImage(s);
      if (img) {
        doc.addImage(img.data, 'PNG', x, y - img.up, s.w, img.h);
        return;
      }
    }
    doc.setFont('helvetica', s.bold ? 'bold' : 'normal');
    doc.setFontSize(s.size * PT_PER_MM);
    doc.text(s.text, x, y);
  } else {
    const code = qr(s.text);
    if (!code) return;
    const m = s.size / code.size;
    // One path, filled once: separate fills can show seams between rows.
    for (const r of qrRuns(code)) doc.rect(x + r.x * m, y + r.y * m, r.w * m, m, null);
    doc.fill();
  }
}

/** Build the PDF. `page(i)` is asked for one page at a time. */
export async function labelsPdf(pages: number, page: (i: number) => LabelPage, title: string): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const shape = (p: LabelPage) => ({ format: [p.w, p.h] as [number, number], orientation: p.w > p.h ? ('landscape' as const) : ('portrait' as const) });
  const first = page(0);
  const doc = new jsPDF({ unit: 'mm', compress: true, ...shape(first) });
  doc.setProperties({ title });
  // Viewers shrink pages to the printer's margins by default; labels must print at 100%.
  doc.viewerPreferences({ PrintScaling: 'None' });
  const qr = qrCache();
  for (let i = 0; i < pages; i++) {
    const p = i === 0 ? first : page(i);
    if (i > 0) {
      const { format, orientation } = shape(p);
      doc.addPage(format, orientation);
      // Long jobs hand the browser a moment, so the dialog stays alive.
      if (i % 20 === 0) await new Promise((r) => setTimeout(r));
    }
    for (const l of p.labels) for (const s of l.shapes) drawShape(doc as unknown as Doc, s, l.x, l.y, qr);
  }
  return doc.output('blob');
}
