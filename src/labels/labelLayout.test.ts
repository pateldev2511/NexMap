import { jsPDF } from 'jspdf';
import { describe, expect, it } from 'vitest';
import type { LabelItem } from './labelContent';
import { fitLine, layoutFace, MIN_MODULE, MIN_TEXT, planJob, type JobOptions, type Shape } from './labelLayout';
import { labelsPdf } from './labelPdf';
import { pageSvg, printParts } from './labelRender';
import { defaultStock, safeSettings, stockById } from './labelSettings';
import { customStock, DEFAULT_CUSTOM, PAGE_MM, safeCustom, sheetProblem, SHEETS, TAPES } from './labelStock';
import { inPdfFont, textWidth } from './textMetrics';

const item = (id: string, p: Partial<LabelItem> = {}): LabelItem => ({
  id,
  lines: [
    { text: 'UPLINK-1', head: true },
    { text: 'core-sw-01', tail: '  Gi1/0/13' },
    { lead: 'To ', text: 'PP01', tail: '  24' },
    { text: 'Blue  10 ft' },
  ],
  color: '#2563eb',
  ...p,
});
const opts = (p: Partial<JobOptions> = {}): JobOptions => ({
  stock: SHEETS[0]!, style: 'flat', cableDia: 6, copies: 1, start: 1, tapeLength: 'auto', nudgeX: 0, nudgeY: 0, ...p,
});
const texts = (shapes: Shape[]) => shapes.flatMap((s) => (s.kind === 'text' ? [s] : []));
const extent = (s: Shape) =>
  s.kind === 'text' ? { r: s.x + s.w, t: s.y - s.size * 0.8, b: s.y + s.size * 0.25 } : s.kind === 'qr' ? { r: s.x + s.size, t: s.y, b: s.y + s.size } : { r: s.x + s.w, t: s.y, b: s.y + s.h };

describe('stock', () => {
  it('every sheet fits its page, centred to within a millimetre or so', () => {
    for (const s of SHEETS) {
      expect(sheetProblem(s), s.id).toBeNull();
      const page = PAGE_MM[s.page];
      const right = page.w - (s.left + (s.cols - 1) * s.pitchX + s.labelW);
      const bottom = page.h - (s.top + (s.rows - 1) * s.pitchY + s.labelH);
      expect(Math.abs(right - s.left), s.id).toBeLessThan(0.6);
      expect(Math.abs(bottom - s.top), s.id).toBeLessThan(0.6);
      expect(s.pitchX).toBeGreaterThanOrEqual(s.labelW);
    }
  });

  it('a measured sheet is clamped, and says when it runs off the page', () => {
    expect(safeCustom({ cols: 1e9, rows: NaN, labelW: 'x', page: 'Tabloid' })).toMatchObject({ cols: 20, rows: DEFAULT_CUSTOM.rows, labelW: DEFAULT_CUSTOM.labelW, page: 'A4' });
    expect(sheetProblem(customStock(DEFAULT_CUSTOM))).toBeNull();
    expect(sheetProblem(customStock({ ...DEFAULT_CUSTOM, cols: 4 }))).toMatch(/past the right edge/);
  });
});

describe('text metrics', () => {
  it('match the font the PDF uses', () => {
    const doc = new jsPDF();
    for (const bold of [false, true]) {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      for (const s of ['core-sw-01  Gi1/0/13', 'The quick brown fox (42U) @ 100%', 'Zürich Café']) {
        const pdf = doc.getStringUnitWidth(s);
        expect(Math.abs(textWidth(s, 1, bold) - pdf) / pdf).toBeLessThan(0.02);
      }
    }
  });
  it('knows what the built-in font lacks', () => {
    expect(inPdfFont('Zürich 10')).toBe(true);
    expect(inPdfFont('Łódź')).toBe(false);
  });
});

describe('one label', () => {
  it('stays inside the label and never below readable size, on every stock', () => {
    const long = item('l', {
      lines: [
        { text: 'A very long cable label that nobody should ever have typed', head: true },
        { text: 'distribution-switch-building-nine-floor-two', tail: '  TenGigabitEthernet1/0/48' },
        { lead: 'To ', text: 'W'.repeat(200) },
        { text: 'a' }, { text: 'b' }, { text: 'c' },
      ],
      qr: 'HQ/28/RK001/SW01/Gi1/0/13',
    });
    const faces = [...SHEETS.map((s) => [s.labelW, s.labelH, 0]), ...TAPES.map((t) => [60, t.width, t.edge]), [8, 5, 0], [210, 290, 0]] as [number, number, number][];
    for (const [w, h, edge] of faces) {
      for (const it of [long, item('n'), item('q', { qr: 'SW01' })]) {
        for (const s of layoutFace(it, w, h, edge).shapes) {
          const e = extent(s);
          expect(e.r, `${w}x${h} ${s.kind}`).toBeLessThanOrEqual(w + 0.01);
          expect(e.t, `${w}x${h} ${s.kind}`).toBeGreaterThanOrEqual(-0.01);
          expect(e.b, `${w}x${h} ${s.kind}`).toBeLessThanOrEqual(h + 0.01);
          if (s.kind === 'text') expect(s.size).toBeGreaterThanOrEqual(MIN_TEXT - 0.8);
        }
      }
    }
  });

  it('shortens the device name and keeps the port', () => {
    const got = fitLine({ lead: 'To ', text: 'distribution-switch-09', tail: '  Gi1/0/13' }, 2, false, 25);
    expect(got.cut).toBe(true);
    expect(got.text).toMatch(/^To dist.*\.\.\. {2}Gi1\/0\/13$/);
    expect(textWidth(got.text, 2)).toBeLessThanOrEqual(25);
    expect(fitLine({ text: 'distribution-switch-09', tail: '  Gi1/0/13' }, 2, false, 9).text).toBe('Gi1/0/13');
  });

  it('drops the least important lines first and reports it', () => {
    const face = layoutFace(item('x', { color: undefined }), 38, 6);
    expect(texts(face.shapes)[0]!.text).toBe('UPLINK-1');
    expect(texts(face.shapes).length).toBeLessThan(4);
    expect(face.cut).toBe(true);
  });

  it('draws a QR code only when it is big enough to scan', () => {
    const big = layoutFace(item('q', { qr: 'HQ/28/RK001/SW01/Gi1/0/13' }), 63.5, 38.1);
    const code = big.shapes.find((s) => s.kind === 'qr')!;
    expect(code.kind === 'qr' && code.size / 25).toBeGreaterThanOrEqual(MIN_MODULE);
    // The scanner's quiet zone stays clear of the text.
    for (const t of texts(big.shapes)) expect(t.x + t.w).toBeLessThanOrEqual(code.x - 4 * MIN_MODULE);
    const small = layoutFace(item('q', { qr: 'x'.repeat(150) }), 25.4, 10);
    expect(small.qrLeftOut).toBe(true);
    expect(small.shapes.some((s) => s.kind === 'qr')).toBe(false);
  });
});

describe('pages', () => {
  const many = Array.from({ length: 70 }, (_, i) => item(`i${i}`));

  it('fills a part-used sheet from the chosen label and says what is left', () => {
    const job = planJob(many, opts({ start: 11 }));
    expect(job).toMatchObject({ total: 70, pages: 2, perPage: 65, nextFree: 16 });
    expect(job.page(0).labels).toHaveLength(55);
    const first = job.page(0).labels[0]!;
    expect(first.slot).toBe(11);
    expect(first.x).toBeCloseTo(4.75);
    expect(first.y).toBeCloseTo(10.7 + 2 * 21.2);
    expect(job.page(1).labels.map((l) => l.slot)).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));
  });

  it('a full last sheet has no next label; nothing to print is no pages', () => {
    expect(planJob(many.slice(0, 65), opts()).nextFree).toBeNull();
    expect(planJob([], opts({ start: 5 }))).toMatchObject({ total: 0, pages: 0, nextFree: null });
  });

  it('copies sit side by side and the printer nudge moves every label', () => {
    const job = planJob([item('a'), item('b', { lines: [{ text: 'B', head: true }] })], opts({ copies: 2, nudgeX: 1, nudgeY: -0.5 }));
    const names = job.page(0).labels.map((l) => texts(l.shapes)[0]!.text);
    expect(names).toEqual(['UPLINK-1', 'UPLINK-1', 'B', 'B']);
    expect(job.page(0).labels[0]).toMatchObject({ x: 5.75, y: 10.2 });
  });

  it('a flag repeats the text either side of a blank strip as long as the way round the cable', () => {
    const job = planJob([item('a')], opts({ style: 'flag', stock: SHEETS[1]! }));
    const l = job.page(0).labels[0]!;
    expect(l.wrap!.w).toBeCloseTo(Math.PI * 6);
    const t = texts(l.shapes);
    expect(t).toHaveLength(8);
    for (const s of t) expect(s.x + s.w <= l.wrap!.x + 0.01 || s.x >= l.wrap!.x + l.wrap!.w).toBe(true);
  });

  it('tape: one page per label, cut to the text or to a fixed length, nothing in the unprintable edge', () => {
    for (const tape of TAPES) {
      const job = planJob([item('a'), item('b', { lines: [{ text: 'B', head: true }] })], opts({ stock: tape }));
      expect(job.pages).toBe(2);
      const [a, b] = [job.page(0), job.page(1)];
      expect(a.h).toBe(tape.width);
      expect(a.w).toBeGreaterThan(b.w);
      expect(job.cut === 0 || tape.width < 12, tape.id).toBe(true);
      for (const s of a.labels[0]!.shapes) {
        if (s.kind === 'swatch') expect(s.y).toBeGreaterThanOrEqual(tape.edge);
      }
    }
    expect(planJob([item('a')], opts({ stock: TAPES[1]!, tapeLength: 70 })).page(0).w).toBe(70);
  });
});

describe('drawing', () => {
  it('escapes names in the preview and the printout, at true millimetre size', () => {
    const job = planJob([item('a', { lines: [{ text: '<img src=x onerror=1>&"', head: true }], qr: 'SW01' })], opts());
    const svg = pageSvg(job.page(0));
    expect(svg).toContain('width="210mm" height="297mm" viewBox="0 0 210 297"');
    expect(svg).not.toContain('<img');
    expect(new DOMParser().parseFromString(svg, 'image/svg+xml').querySelector('parsererror')).toBeNull();
    const { css, body } = printParts([job.page(0)]);
    expect(css).toContain('@page{size:210mm 297mm;margin:0}');
    expect(body).not.toContain('<img');
  });

  it('gives tape labels of different lengths their own page size', () => {
    const job = planJob([item('a'), item('b', { lines: [{ text: 'B', head: true }] })], opts({ stock: TAPES[1]! }));
    const { css } = printParts([job.page(0), job.page(1)]);
    expect(css).toContain(`@page s0{size:${job.page(0).w}mm 12mm`);
    expect(css).toContain(`@page s1{size:${job.page(1).w}mm 12mm`);
  });

  it('writes a PDF with real page sizes, vector text and no scaling', async () => {
    const read = (blob: Blob) => new Promise<string>((ok) => {
      const r = new FileReader();
      r.onload = () => ok(r.result as string);
      r.readAsText(blob, 'latin1');
    });
    const job = planJob([item('a', { qr: 'SW01' })], opts());
    const pdf = await read(await labelsPdf(job.pages, job.page, 't'));
    const box = pdf.match(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/)!;
    expect(Number(box[1])).toBeCloseTo((210 * 72) / 25.4, 0);
    expect(Number(box[2])).toBeCloseTo((297 * 72) / 25.4, 0);
    expect(pdf).toMatch(/\/PrintScaling \/None/);
    expect(pdf).not.toMatch(/\/Subtype \/Image/);
    const tape = planJob([item('a')], opts({ stock: TAPES[1]! }));
    const strip = (await read(await labelsPdf(1, tape.page, 't'))).match(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/)!;
    expect(Number(strip[2])).toBeCloseTo((12 * 72) / 25.4, 0);
    expect(Number(strip[1])).toBeGreaterThan(Number(strip[2]));
  });
});

describe('remembered settings', () => {
  it('survives junk and picks Letter stock where Letter is sold', () => {
    const s = safeSettings({ kind: 'x', stock: { cables: 'gone', ports: 'tape12' }, copies: -4, cableDia: Infinity, fields: { near: 'no', qr: true }, custom: 7 }, 'en-GB');
    expect(s).toMatchObject({ kind: 'cables', copies: 1, cableDia: 6, stock: { cables: 'L7651', ports: 'tape12' } });
    expect(s.fields).toMatchObject({ near: true, qr: true });
    for (const loc of ['en-US', 'de-DE']) for (const id of Object.values(defaultStock(loc))) expect(stockById(id, DEFAULT_CUSTOM)).toBeTruthy();
    expect(defaultStock('en-US').cables).toBe('5160');
  });
});

describe('a full project', () => {
  it('plans ten thousand labels without laying every page out', () => {
    const items = Array.from({ length: 10_000 }, (_, i) => item(`i${i}`, { qr: `HQ/28/RK001/SW${i}/Gi1/0/13` }));
    const t0 = performance.now();
    const job = planJob(items, opts({ copies: 2 }));
    job.page(job.pages - 1);
    expect(job.total).toBe(20_000);
    expect(performance.now() - t0).toBeLessThan(2000); // about 100 ms; loose for a busy CI box
  });
});
