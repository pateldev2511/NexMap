/**
 * "Colour by" in exported diagrams: plates, link bands and the legend as SVG text. Uses the
 * canvas's own geometry (tagArt). Every name comes from the design, so it is escaped here.
 */
import { CHIP_H, PLATE_PAD, PLATE_RADIUS, chips, ellipseOutline, rectOutline, stripes } from '@/canvas/colour/tagArt';
import { GROUP_COLOURS, NO_TAG, colourByInfo, type ColourView, type GroupTag } from '@/model/colourBy';
import { BLUEPRINT } from '@/canvas/blueprintArt';
import { escapeXml } from './escape';

const f = (n: number) => n.toFixed(1);

interface Ink {
  hues: readonly string[];
  paper: string;
  text: string;
  muted: string;
  border: string;
}
const PAPER: Ink = { hues: GROUP_COLOURS.light, paper: '#ffffff', text: '#1c2733', muted: '#64748b', border: '#cbd5e1' };
const SHEET: Ink = {
  hues: ['#5ba3ee', ...GROUP_COLOURS.dark.slice(1)],
  paper: BLUEPRINT.paper,
  text: BLUEPRINT.ink,
  muted: BLUEPRINT.inkDim,
  border: BLUEPRINT.inkDim,
};
export const colourInk = (blueprint: boolean): Ink => (blueprint ? SHEET : PAPER);

const dashes = (s: { dash?: string; offset?: number }) =>
  (s.dash ? ` stroke-dasharray="${s.dash}"` : '') + (s.offset ? ` stroke-dashoffset="${s.offset}"` : '');

/** The one colour a link's own line takes, when it is in exactly one group. */
export function linkHue(tag: GroupTag | undefined, ink: Ink): string | undefined {
  return tag?.marks.length === 1 ? ink.hues[tag.marks[0]!.hue] : undefined;
}

export function linkBandSvg(tag: GroupTag | undefined, d: string, ink: Ink): string {
  return stripes(tag?.marks ?? [])
    .map(
      (s) =>
        `<path d="${d}" fill="none" stroke="${ink.hues[s.hue]}" stroke-width="8" stroke-opacity="0.42" stroke-linejoin="round"${dashes(s)}/>`,
    )
    .join('');
}

/** A device's plate and labels. `floor` = isometric: a disc on the floor. */
export function plateSvg(
  tag: GroupTag = NO_TAG,
  box: { x: number; y: number; w: number; h: number },
  ink: Ink,
  floor?: { x: number; y: number },
): { svg: string; bottom: number } {
  const [x, y] = [box.x - PLATE_PAD, box.y - PLATE_PAD];
  const [w, h] = [box.w + PLATE_PAD * 2, box.h + PLATE_PAD * 2];
  const [rx, ry] = [box.w * 0.72, box.w * 0.36];
  const shape = (attrs: string) =>
    floor
      ? `<ellipse cx="${f(floor.x)}" cy="${f(floor.y)}" rx="${f(rx)}" ry="${f(ry)}" ${attrs}/>`
      : `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="${PLATE_RADIUS}" ${attrs}/>`;
  const one = tag.marks.length === 1 ? tag.marks[0]! : null;
  const parts = [
    one
      ? shape(`fill="${ink.hues[one.hue]}" fill-opacity="0.16"`)
      : shape(`fill="${ink.muted}" fill-opacity="0.07" stroke="${ink.muted}" stroke-opacity="0.35"`),
    ...stripes(tag.marks, floor ? ellipseOutline(rx, ry) : rectOutline(w, h, PLATE_RADIUS)).map((s) =>
      shape(`fill="none" stroke="${ink.hues[s.hue]}" stroke-width="2.5"${dashes(s)}`),
    ),
  ];
  const top = floor ? floor.y + ry - CHIP_H / 2 + 2 : y + h - CHIP_H / 2;
  let bottom = floor ? Math.max(floor.y + ry, box.y + box.h) : y + h;
  for (const c of chips(tag, floor?.x ?? box.x + box.w / 2, top)) {
    bottom = Math.max(bottom, c.y + CHIP_H);
    const hue = c.hue === undefined ? null : ink.hues[c.hue]!;
    parts.push(
      `<rect x="${f(c.x)}" y="${f(c.y)}" width="${f(c.w)}" height="${CHIP_H}" rx="${CHIP_H / 2}" fill="${ink.paper}" stroke="${hue ?? ink.border}" stroke-width="1.25"/>` +
        (hue ? `<circle cx="${f(c.x + 7.5)}" cy="${f(c.y + CHIP_H / 2)}" r="3" fill="${hue}"/>` : '') +
        `<text x="${f(c.x + (hue ? 13.5 : 5))}" y="${f(c.y + CHIP_H / 2 + 3.4)}" fill="${ink.text}" font-size="10" font-weight="600">${escapeXml(c.text)}</text>`,
    );
  }
  return { svg: `<g data-groups="${escapeXml(tag.names || 'none')}">${parts.join('')}</g>`, bottom };
}

const ROW = 20;
const COL = 230;
const HEAD = 34;
const GAP = 24;

export interface Legend {
  w: number;
  h: number;
  /** Space between the diagram and the legend. */
  gap: number;
  svg(x: number, y: number): string;
}

/** The legend, in as many columns as fit beside a diagram `height` tall. */
export function legendBlock(view: ColourView, height: number, ink: Ink): Legend | null {
  const info = colourByInfo(view.by);
  const rows: { name: string; detail?: string; count: number; hue?: number; line?: number }[] = view.groups.map((g) => ({
    name: g.label,
    detail: g.detail,
    count: g.devices,
    hue: g.hue,
    line: g.line,
  }));
  if (rows.length === 0) return null;
  if (view.ungroupedDevices > 0) rows.push({ name: info.none, count: view.ungroupedDevices });
  const perCol = Math.max(8, Math.floor((height - HEAD - 12) / ROW));
  const cols = Math.ceil(rows.length / perCol);
  const w = cols * COL + 8;
  const h = HEAD + Math.min(rows.length, perCol) * ROW + 10;
  return {
    w,
    h,
    gap: GAP,
    svg(x, y) {
      const out = [
        `<g data-legend="${view.by}">`,
        `<rect x="${f(x)}" y="${f(y)}" width="${w}" height="${h}" rx="10" fill="${ink.paper}" stroke="${ink.border}"/>`,
        `<text x="${f(x + 14)}" y="${f(y + 22)}" fill="${ink.text}" font-size="12" font-weight="700">${escapeXml(info.label)}</text>`,
        `<text x="${f(x + COL - 10)}" y="${f(y + 22)}" fill="${ink.muted}" font-size="10" text-anchor="end">Devices</text>`,
      ];
      rows.forEach((r, i) => {
        const rx = x + 14 + Math.floor(i / perCol) * COL;
        const ry = y + HEAD + (i % perCol) * ROW;
        const hue = r.hue === undefined ? null : ink.hues[r.hue]!;
        const dash = r.line ? ` stroke-dasharray="${r.line === 1 ? '5 3' : '2 2.4'}"` : '';
        // Room for about this many characters before the count.
        const name = clipTo(r.name, 28);
        const detail = r.detail && name.length < 24 ? clipTo(r.detail, 27 - name.length) : '';
        out.push(
          `<rect x="${f(rx + 1)}" y="${f(ry + 1)}" width="15" height="11" rx="4" fill="${hue ?? ink.muted}" fill-opacity="${hue ? (r.line ? 0.25 : 0.75) : 0.1}" stroke="${hue ?? ink.muted}" stroke-width="${hue ? 2.5 : 1}"${dash}/>` +
            `<text x="${f(rx + 25)}" y="${f(ry + 10.5)}" fill="${ink.text}" font-size="11">${escapeXml(name)}` +
            (detail ? `<tspan fill="${ink.muted}"> ${escapeXml(detail)}</tspan>` : '') +
            `</text>` +
            `<text x="${f(rx + COL - 24)}" y="${f(ry + 10.5)}" fill="${ink.muted}" font-size="11" text-anchor="end">${r.count}</text>`,
        );
      });
      out.push('</g>');
      return out.join('');
    },
  };
}

const clipTo = (s: string, n: number) => (s.length > n ? s.slice(0, Math.max(1, n - 1)) + '…' : s);
