/** linkArt with the canvas's own settings: its projection, name cards and artwork. */
import { cardOptions, type CardOptions } from '@/lib/settings';
import type { Device, Link } from '@/model/types';
import type { VlanLook } from '@/model/vlanLook';
import { bundleArt, bundles, placeLabels, solidBoxes, type LinkArtOptions, type Rect } from './linkArt';
import { isoProjectPx, isoUnprojectPx } from './iso';
import { ISO_TILE } from './isoFloor';
import type { Pt } from './connector';
import { nameCardBox } from './nameCard';
import { GRID_SIZE } from './viewport';

const NO_VLANS: ReadonlyMap<number, VlanLook> = new Map();
const flat = (p: Pt) => p;
const toFloor = (p: Pt) => isoProjectPx(p.x, p.y, GRID_SIZE, ISO_TILE);

interface CanvasLinks {
  iso: boolean;
  vlans?: ReadonlyMap<number, VlanLook>;
  interfaces?: boolean;
  cards?: CardOptions;
}

export function canvasLinkOptions(o: CanvasLinks): LinkArtOptions {
  const cards = o.cards ?? cardOptions();
  return {
    view: o.iso ? 'iso' : 'hero',
    project: o.iso ? toFloor : flat,
    nameBox: (d, art) => {
      const middle = { x: d.x + d.width / 2, y: d.y + d.height / 2 };
      return nameCardBox(d, art, (o.iso ? toFloor(middle) : middle).x, cards);
    },
    vlans: o.vlans ?? NO_VLANS,
    labels: true,
    interfaces: o.interfaces ?? true,
  };
}

/**
 * Where the canvas draws one connection, in flat coordinates, source → target. `siblings` are
 * all the connections between the same two devices: they decide its lane.
 */
export function drawnLine(
  link: Link,
  siblings: readonly Link[],
  source: Device,
  target: Device,
  iso: boolean,
  vlans?: ReadonlyMap<number, VlanLook>,
): Pt[] {
  const art = bundleArt('', siblings, source, target, canvasLinkOptions({ iso, vlans }));
  const pts = art.links.get(link.id)?.pts ?? [];
  return iso ? pts.map((p) => isoUnprojectPx(p.x, p.y, GRID_SIZE, ISO_TILE)) : pts;
}

/** Past this many the labels are a small part of the picture, and not worth working out. */
const MAX_MEASURED = 1500;

/** The box around every cable and label, in the canvas's own (projected) coordinates. */
export function linkExtent(
  links: readonly Link[],
  getDevice: (id: string) => Device | undefined,
  o: CanvasLinks,
): Rect | null {
  if (links.length === 0 || links.length > MAX_MEASURED) return null;
  const options = canvasLinkOptions(o);
  const near = new Set<Device>();
  const all = [...bundles(links)].flatMap(([key, group]) => {
    const a = getDevice(group[0]!.sourceId);
    const b = getDevice(group[0]!.targetId);
    if (!a || !b) return [];
    near.add(a).add(b);
    return [bundleArt(key, group, a, b, options)];
  });
  const labels = placeLabels(all, () => solidBoxes([...near], options));
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  const grow = (x: number, y: number) => {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  };
  for (const art of all) {
    for (const l of art.links.values()) for (const s of l.strands) for (const p of s.pts) grow(p.x, p.y);
    for (const r of [...art.ports, ...(labels.get(art.key) ?? [])]) {
      grow(r.x, r.y);
      grow(r.x + r.w, r.y + r.h);
    }
  }
  return x1 >= x0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}
