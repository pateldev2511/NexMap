/**
 * Connections in exported diagrams, as SVG text: the canvas's own geometry and labels
 * (linkArt), so a printed diagram says everything the screen does. Every name and colour
 * comes from the design, so all of it is escaped or checked here.
 */
import type { SpriteView } from '@/canvas/sprites';
import { deriveLinkStroke, type Pt, type StrokeHealth } from '@/canvas/connector';
import { bundleArt, bundles, placeLabels, solidBoxes, LABEL_FONT, PORT_FONT, type BundleArt, type LabelBox, type LinkArtOptions, type Rect } from '@/canvas/linkArt';
import type { ColourView } from '@/model/colourBy';
import { safeColor } from '@/model/schema';
import type { Device, Link } from '@/model/types';
import type { VlanLook } from '@/model/vlanLook';
import type { colourInk } from './colourLegend';
import { linkBandSvg, linkHue } from './colourLegend';
import { escapeXml } from './escape';

export interface LinkSvgInput {
  devices: readonly Device[];
  links: readonly Link[];
  view: SpriteView;
  project: (p: Pt) => Pt;
  nameBox: LinkArtOptions['nameBox'];
  labels: boolean;
  vlans: ReadonlyMap<number, VlanLook>;
  health: StrokeHealth | null;
  colour: ColourView | null;
  ink: ReturnType<typeof colourInk>;
  /** A cable without a colour of its own. */
  cable: string;
  /** The page behind it, or null when it is transparent. */
  paper: string | null;
  /** Everything in one ink (a blueprint). */
  mono: boolean;
}

export interface LinkSvg {
  lines: string;
  labels: string;
  /** Everything drawn, so the page can be made big enough. */
  boxes: Rect[];
}

const f = (n: number) => (Number.isFinite(n) ? String(Math.round(n * 100) / 100) : '0');

export function linksSvg(o: LinkSvgInput): LinkSvg {
  const byId = new Map(o.devices.map((d) => [d.id, d]));
  const vlans = new Map(o.vlans);
  if (o.mono) for (const [id, v] of vlans) vlans.set(id, { ...v, color: o.ink.text });
  else if (o.colour?.by === 'vlan')
    for (const g of o.colour.groups) {
      const id = Number(g.key.slice('vlan:'.length));
      const v = vlans.get(id);
      if (v) vlans.set(id, { ...v, color: o.ink.hues[g.hue]! });
    }
  const options: LinkArtOptions = { view: o.view, project: o.project, nameBox: o.nameBox, vlans, labels: o.labels, interfaces: true };

  const all = new Map<string, BundleArt>();
  const lines: string[] = [];
  const boxes: Rect[] = [];
  for (const [key, group] of bundles(o.links)) {
    const a = byId.get(group[0]!.sourceId);
    const b = byId.get(group[0]!.targetId);
    if (!a || !b) continue;
    const art = bundleArt(key, group, a, b, options);
    all.set(key, art);
    for (const l of group) {
      const drawn = art.links.get(l.id);
      if (!drawn) continue;
      const tag = o.colour?.links.get(l.id);
      const stroke = deriveLinkStroke(o.colour ? { ...l, color: undefined } : l, o.health, group.length === 1);
      if (o.colour) stroke.color ??= linkHue(tag, o.ink) ?? null;
      const own = stroke.color ?? drawn.color ?? null;
      const warning = drawn.strands.some((s) => s.vlan) && !l.color ? stroke.color : null;
      const parts = [linkBandSvg(tag, drawn.d, o.ink)];
      if (warning) parts.push(`<path d="${drawn.d}" fill="none" stroke="${safeColor(warning, o.cable)}" stroke-width="${f(stroke.width + 7)}" stroke-opacity="0.26" stroke-linecap="round" stroke-linejoin="round"/>`);
      for (const s of drawn.strands) {
        const color = escapeXml(safeColor(s.vlan?.color ?? own, o.cable));
        const width = f(s.width);
        const dash = stroke.dashed ? ` stroke-dasharray="${f(s.width * 2 + 3)} ${f(s.width + 3.5)}"` : '';
        const round = 'stroke-linejoin="round"';
        if (o.paper) parts.push(`<path d="${s.d}" fill="none" stroke="${escapeXml(o.paper)}" stroke-width="${f(s.width + 3.5)}" ${round}/>`);
        parts.push(`<path data-strand="${s.vlan ? s.vlan.id : ''}" d="${s.d}" fill="none" stroke="${color}" stroke-width="${width}"${dash} stroke-linecap="round" ${round}/>`);
        if (s.heads) parts.push(`<path data-arrow="" d="${s.heads}" fill="${color}"/>`);
        for (const p of s.plugs)
          parts.push(`<circle cx="${f(p.x)}" cy="${f(p.y)}" r="${f(p.r)}" fill="${escapeXml(o.paper ?? '#ffffff')}" stroke="${color}" stroke-width="1.7"/>`);
        for (const p of s.pts) boxes.push({ x: p.x - 6, y: p.y - 6, w: 12, h: 12 });
      }
      lines.push(`<g data-id="${escapeXml(l.id)}">${parts.join('')}</g>`);
    }
  }

  const placed = placeLabels([...all.values()], () => solidBoxes(o.devices, options));
  const labels: string[] = [];
  for (const [key, art] of all)
    for (const box of [...art.ports, ...(placed.get(key) ?? [])]) {
      labels.push(labelSvg(box, o));
      boxes.push(box);
    }
  return { lines: lines.join(''), labels: labels.join(''), boxes };
}

function labelSvg(box: LabelBox, o: LinkSvgInput): string {
  const { ink } = o;
  const port = box.kind === 'port';
  const edge = escapeXml(safeColor(box.color, port ? ink.border : o.cable));
  const out: string[] = [];
  if (box.leader)
    out.push(
      `<path d="${box.leader.d}" fill="none" stroke="${edge}" stroke-width="1.2"/>` +
        `<circle cx="${f(box.leader.dot.x)}" cy="${f(box.leader.dot.y)}" r="2.8" fill="${edge}" stroke="${escapeXml(o.paper ?? '#ffffff')}" stroke-width="1.4"/>`,
    );
  const rx = port ? 3.5 : box.rows.length > 1 ? 7 : box.h / 2;
  out.push(`<rect x="${f(box.x)}" y="${f(box.y)}" width="${f(box.w)}" height="${f(box.h)}" rx="${f(rx)}" fill="${ink.paper}" stroke="${edge}" stroke-width="${port ? 0.8 : 1.1}"/>`);
  for (const row of box.rows)
    for (const run of row.runs) {
      if (run.chip) out.push(`<rect x="${f(run.x)}" y="${f(row.y - 8)}" width="8" height="8" rx="2.5" fill="${escapeXml(safeColor(run.chip, o.cable))}"/>`);
      const size = port ? PORT_FONT : run.mono ? PORT_FONT + 0.5 : LABEL_FONT;
      out.push(
        `<text x="${f(run.x + (run.chip ? 12 : 0))}" y="${f(row.y)}" fill="${run.muted ? ink.muted : ink.text}" font-size="${size}"` +
          `${run.bold ? ' font-weight="700"' : ''}${run.mono ? ' font-family="monospace"' : ''}>${escapeXml(run.text)}</text>`,
      );
    }
  // Its own font: boxes are sized for it, whatever the rest of the page is set in.
  return `<g data-link-label="${escapeXml(box.linkId)}" font-family="Inter, 'Segoe UI', Roboto, Arial, sans-serif">${out.join('')}</g>`;
}
