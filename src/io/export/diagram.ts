/**
 * The one diagram render every network export shares: the Export dialog's live
 * preview, the SVG/PNG/JPG/PDF/HTML files, and the ZIP package's diagram.svg/.png/
 * .pdf. One builder and one option set, so what the preview shows is what each
 * file contains (projection, style, labels, risk tint, title block).
 */
import type { StrokeHealth } from '@/canvas/connector';
import type { SpriteData } from '@/canvas/sprites';
import type { CanvasObject, Device, Link, Vlan } from '@/model/types';
import type { ColourView } from '@/model/colourBy';
import { isParked } from '@/model/parked';
import { buildSvg } from './buildSvg';

export interface DiagramScene {
  devices: Device[];
  links: Link[];
  objects: CanvasObject[];
  /** For the names and colours of the VLANs on connections. */
  vlans?: Vlan[];
  /** Lettered in the blueprint title block. */
  projectName: string;
}

export interface DiagramRenderOptions {
  background: string | null; // null = transparent (png/svg)
  includeLabels: boolean;
  /** Render the isometric projection, or the blueprint sheet, instead of the flat scene. */
  projection?: 'flat' | 'iso' | 'blueprint';
  /** Topology-health context to tint risky links (null = no tint). */
  health?: StrokeHealth | null;
  /** Modern styling (dot-grid, rounded zone cards, node chips, callout cards). */
  modern?: boolean;
  /** Device artwork as data URIs (`loadSpriteData`); lettered tiles without it. */
  sprites?: SpriteData;
  /** "Color by" view to draw, with its legend. */
  colour?: ColourView | null;
}

/**
 * A scene without what is on these layers, as the canvas shows it. A connection goes when
 * either end does. Rack gear that isn't on the diagram stays: layers are a thing of the
 * drawing, and it is still in its rack.
 */
export function withoutLayers<S extends Pick<DiagramScene, 'devices' | 'links' | 'objects'>>(
  scene: S,
  hidden: ReadonlySet<string> | undefined,
): S {
  if (!hidden?.size) return scene;
  const gone = new Set(scene.devices.filter((d) => hidden.has(d.layerId) && !isParked(d)).map((d) => d.id));
  return {
    ...scene,
    devices: scene.devices.filter((d) => !gone.has(d.id)),
    links: scene.links.filter((l) => !hidden.has(l.layerId) && !gone.has(l.sourceId) && !gone.has(l.targetId)),
    objects: scene.objects.filter((o) => !hidden.has(o.layerId)),
  };
}

/** Today as YYYY-MM-DD in the user's own time zone — the blueprint title block's date. */
export function localDate(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

export function buildDiagramSvg(
  scene: DiagramScene,
  opts: DiagramRenderOptions,
  date: string = localDate(),
): string {
  // Rack gear that was never put on the diagram isn't part of the drawing.
  const drawn = scene.devices.filter((d) => !isParked(d));
  return buildSvg(drawn, scene.links, {
    background: opts.background,
    includeLabels: opts.includeLabels,
    objects: scene.objects,
    vlans: scene.vlans,
    projection: opts.projection,
    health: opts.health,
    modern: opts.modern,
    sprites: opts.sprites,
    colour: opts.colour,
    title: scene.projectName,
    date,
  });
}
