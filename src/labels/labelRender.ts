/** Draws laid-out label pages as SVG (preview and print). Pure; every string is escaped. */
import { escapeXml } from '@/io/export/buildSvg';
import type { LabelPage, PlacedLabel, Shape } from './labelLayout';
import { qrEncode, qrRuns, type QrCode } from './qr';

const FONT = "Helvetica, Arial, 'Liberation Sans', 'Nimbus Sans', sans-serif";
export const INK = '#000000';
/** Hairline round a swatch, so a white cable's still shows on white stock. */
export const SWATCH_EDGE = '#8a8a8a';

const n = (v: number) => String(Math.round(v * 1000) / 1000);

/** Codes are drawn once per text: a cable's copies, and both faces of a flag, share one. */
export function qrCache(): (text: string) => QrCode | null {
  const seen = new Map<string, QrCode | null>();
  return (text) => {
    if (!seen.has(text)) seen.set(text, qrEncode(text));
    return seen.get(text)!;
  };
}

function shapeSvg(s: Shape, qr: (text: string) => QrCode | null): string {
  if (s.kind === 'swatch') {
    return `<rect x="${n(s.x)}" y="${n(s.y)}" width="${n(s.w)}" height="${n(s.h)}" fill="${escapeXml(s.color)}" stroke="${SWATCH_EDGE}" stroke-width="0.1"/>`;
  }
  if (s.kind === 'picture') {
    return `<image href="${escapeXml(s.href)}" x="${n(s.x)}" y="${n(s.y)}" width="${n(s.w)}" height="${n(s.h)}"/>`;
  }
  if (s.kind === 'text') {
    // textLength holds the drawn width to the measured one whichever font the system has.
    return (
      `<text x="${n(s.x)}" y="${n(s.y)}" font-size="${n(s.size)}"${s.bold ? ' font-weight="700"' : ''} ` +
      `textLength="${n(s.w)}" lengthAdjust="spacingAndGlyphs" xml:space="preserve">${escapeXml(s.text)}</text>`
    );
  }
  const code = qr(s.text);
  if (!code) return '';
  const m = s.size / code.size;
  const d = qrRuns(code).map((r) => `M${r.x} ${r.y}h${r.w}v1h-${r.w}z`).join('');
  return `<path transform="translate(${n(s.x)} ${n(s.y)}) scale(${(m).toFixed(5)})" d="${d}" shape-rendering="crispEdges"/>`;
}

export function labelSvg(l: PlacedLabel, qr: (text: string) => QrCode | null): string {
  return `<g transform="translate(${n(l.x)} ${n(l.y)})">${l.shapes.map((s) => shapeSvg(s, qr)).join('')}</g>`;
}

/** One page at its real size. */
export function pageSvg(page: LabelPage, qr = qrCache()): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n(page.w)}mm" height="${n(page.h)}mm" viewBox="0 0 ${n(page.w)} ${n(page.h)}" ` +
    `font-family="${FONT}" fill="${INK}">${page.labels.map((l) => labelSvg(l, qr)).join('')}</svg>`
  );
}

/** Style and body for a print window: one page box per label page, at 100%, no margins. */
export function printParts(pages: readonly LabelPage[]): { css: string; body: string } {
  // Tape labels differ in length; each size gets its own named page.
  const names = new Map<string, string>();
  const qr = qrCache();
  const body = pages.map((p) => {
    const key = `${n(p.w)}mm ${n(p.h)}mm`;
    if (!names.has(key)) names.set(key, `s${names.size}`);
    return `<div class="p ${names.get(key)}">${pageSvg(p, qr)}</div>`;
  });
  const rules = [...names].map(([size, name]) => {
    const [w, h] = size.split(' ');
    return `@page ${name}{size:${size};margin:0}.${name}{page:${name};width:${w};height:${h}}`;
  });
  // The unnamed rule covers a browser without named pages when every page is one size.
  const only = names.size === 1 ? `@page{size:${[...names.keys()][0]};margin:0}` : '@page{margin:0}';
  return {
    css:
      `${only}${rules.join('')}html,body{margin:0;padding:0;background:#fff}` +
      `.p{overflow:hidden;break-after:page}.p:last-child{break-after:auto}svg{display:block}` +
      `*{-webkit-print-color-adjust:exact;print-color-adjust:exact}`,
    body: body.join(''),
  };
}
