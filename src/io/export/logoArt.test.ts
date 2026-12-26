import { describe, expect, it } from 'vitest';
import type { Brand } from '@/model/logo';
import { createDevice, createEmptyDocument } from '@/model/schema';
import { buildTemplate } from '@/model/templates';
import { BLACK, picture, WHITE } from '@/test/logos';
import { exportDiagramSvg, formatHasLogo, logoInDrawing, pdfPages, sceneNetworkDoc, type ExportOptions, type ExportScene } from './index';
import { buildStandaloneHtml } from './html';
import { fitLogo, logoAbove, logoForPage, logoRoom } from './logoArt';
import { isSafeDiagramSvg, networkDocToHtml, networkDocToMarkdown } from './networkDoc';
import { viewBoxOf } from './pdf';
import { svgDimensions } from './raster';
import { packageTextFiles } from './zip';

const doc = buildTemplate('branch-office', '2026-01-01T00:00:00.000Z');
const scene: ExportScene = { ...doc, projectName: 'Office', doc };
const brand: Brand = { light: picture(BLACK), dark: picture(WHITE), organisation: 'Quill <haven>' };
const opts = (o: Partial<ExportOptions> = {}): ExportOptions => ({
  format: 'png', scale: 1, quality: 1, pageSize: 'a4', orientation: 'landscape', fileName: '', background: '#ffffff', includeLabels: true, projection: 'flat', brand, ...o,
});
const logoIn = (svg: string) => /<g data-logo="1".*?<\/g>/.exec(svg)?.[0];

describe('the logo above a drawing', () => {
  it('has a strip of its own: the drawing is as it was, below it', () => {
    for (const projection of ['flat', 'iso'] as const) {
      const [without, withIt] = [exportDiagramSvg(scene, opts({ brand: null, projection })), exportDiagramSvg(scene, opts({ projection }))];
      const [a, b] = [viewBoxOf(without), viewBoxOf(withIt)];
      expect([b.x, b.w, b.y + b.h]).toEqual([a.x, a.w, a.y + a.h]);
      expect(b.h).toBeGreaterThan(a.h + 24);
      expect(svgDimensions(withIt).h).toBeCloseTo(b.h);
      const [, y, , h] = /<image [^>]*x="([-\d.]+)" y="([-\d.]+)" width="([\d.]+)" height="([\d.]+)"/.exec(logoIn(withIt)!)!.slice(1).map(Number) as [number, number, number, number];
      expect(y).toBeGreaterThan(b.y);
      expect(y + h).toBeLessThan(a.y);
      expect(isSafeDiagramSvg(withIt)).toBe(true);
      expect(logoIn(withIt)).toContain('Logo of Quill &lt;haven&gt;');
    }
  });

  it('fits the paper: the dark one on dark paper, a plate for one that would be lost', () => {
    expect(logoIn(exportDiagramSvg(scene, opts()))).toContain(brand.light!.href);
    expect(logoIn(exportDiagramSvg(scene, opts({ background: '#0c1015' })))).toContain(brand.dark!.href);
    expect(logoIn(exportDiagramSvg(scene, opts({ background: null, format: 'svg' })))).toContain(brand.light!.href);
    expect(logoIn(exportDiagramSvg(scene, opts({ brand: { dark: brand.dark, organisation: '' } })))).toContain('fill="#1f2937"');
  });

  it('is in the title block of a blueprint, which grows for it', () => {
    const [without, withIt] = [exportDiagramSvg(scene, opts({ brand: null, projection: 'blueprint' })), exportDiagramSvg(scene, opts({ projection: 'blueprint' }))];
    expect(withIt).toContain('data-owner');
    expect(withIt).toContain(brand.dark!.href);
    expect(withIt).toContain('Quill &lt;haven&gt;');
    expect(viewBoxOf(withIt).h).toBe(viewBoxOf(without).h + 46);
    const name = exportDiagramSvg(scene, opts({ projection: 'blueprint', brand: { organisation: 'A very long name that will never fit in the block' } }));
    expect(name).toContain('A very long name');
    expect(name).toContain('…</text>');
  });

  it('is modest and never stretched, whatever its shape and the drawing\'s', () => {
    for (const [w, h] of [[3000, 60], [40, 2000], [500, 500]] as const)
      for (const drawing of [{ w: 120, h: 90 }, { w: 90, h: 9000 }, { w: 20000, h: 300 }, { w: 40000, h: 40000 }]) {
        const room = logoRoom(drawing);
        const p = picture(WHITE, w, h);
        for (const plate of [null, '#1f2937']) {
          const at = fitLogo({ picture: p, plate, borrowed: false }, room);
          expect(at.w).toBeLessThanOrEqual(room.w + 1e-9);
          expect(at.h).toBeLessThanOrEqual(room.h + 1e-9);
          expect(room.w).toBeLessThanOrEqual(drawing.w);
          expect((at.w - at.air * 2) / (at.h - at.air * 2)).toBeCloseTo(w / h);
        }
      }
    expect(logoAbove('<svg>', brand, null)).toBe('<svg>');
    expect(logoAbove('x', { organisation: 'Only a name' }, null)).toBe('x');
  });
});

describe('where each format has it', () => {
  it('in the drawing, or in the head of the page, never both', () => {
    expect((['png', 'jpg', 'svg', 'zip', 'html', 'doc-html'] as const).map((format) => logoInDrawing({ format }))).toEqual([true, true, true, true, false, false]);
    expect(logoInDrawing({ format: 'pdf', pages: 'one' })).toBe(true);
    expect(logoInDrawing({ format: 'pdf', pages: 'sheets' })).toBe(false);
    for (const p of pdfPages(scene, opts({ format: 'pdf', pages: 'sheets' }))) expect(logoIn(p.svg)).toBeUndefined();
    expect(formatHasLogo('csv-links')).toBe(false);
    expect(formatHasLogo('doc-md')).toBe(false);
  });

  it('web pages follow the reader\'s light or dark setting', () => {
    for (const html of [buildStandaloneHtml('<svg/>', { projectName: 'Office', deviceCount: 1, linkCount: 1, brand }), networkDocToHtml(sceneNetworkDoc(scene), { brand })]) {
      expect(html).toContain(`class="nx-logo nx-on-light" alt="Logo of Quill &lt;haven&gt;" src="${brand.light!.href}"`);
      expect(html).toContain(brand.dark!.href);
      expect(html).toContain('Quill &lt;haven&gt; · ');
      expect(html).toContain('img-src data:');
    }
    const one = logoForPage({ light: brand.light, organisation: '' }, '#ffffff', '#12161d');
    expect(one.html.match(/<img/g)).toHaveLength(1);
    expect(one.css).toMatch(/prefers-color-scheme:dark\)\{\.nx-logo\{background:#f1f4f8/);
  });

  it('without a logo every page is as it was', () => {
    const meta = { projectName: 'Office', deviceCount: 1, linkCount: 1 };
    expect(buildStandaloneHtml('<svg/>', { ...meta, brand: null })).toBe(buildStandaloneHtml('<svg/>', meta));
    expect(networkDocToHtml(sceneNetworkDoc(scene), { brand: null })).not.toContain('nx-logo');
  });

  it('Markdown has the name only', () => {
    const md = networkDocToMarkdown(sceneNetworkDoc(scene), brand);
    expect(md).toContain('Organisation: Quill &lt;haven&gt;');
    expect(md).not.toContain('data:image');
  });

  it('the package\'s documents have it too', () => {
    const files = packageTextFiles({ doc, projectName: 'Office' }, undefined, brand);
    expect(files['documentation.html']).toContain('nx-logo');
    const empty = createEmptyDocument('2026-01-01T00:00:00.000Z');
    empty.devices.push(createDevice('router', 0, 0, 'l'));
    expect(packageTextFiles({ doc: empty, projectName: 'x' })['documentation.html']).not.toContain('nx-logo');
  });
});
