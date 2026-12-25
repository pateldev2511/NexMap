/**
 * Tidying by site as edits to the project: where devices go, the bends of links, a frame round
 * each site, and the notes and zones that go along. Pure; the store makes one step of it.
 */
import { layoutBySite, type SiteNode } from '@/lib/siteLayout';
import type { Rect } from '@/lib/siteRoutes';
import { isParked } from '@/model/parked';
import { createShapeObject } from '@/model/schema';
import { NO_SITE, frameOf, sitesOf, type SiteLevel } from '@/model/sites';
import type { CanvasObject, Device } from '@/model/types';
import { AddObjectCommand, DeleteCommand, MoveDeviceCommand, UpdateLinkCommand, UpdateObjectCommand, type Command } from './commands';
import type { ModelState } from './modelState';

export interface SiteTidyOptions {
  level: SiteLevel;
  /** Arrange the inside of every site again, also where its devices stand together. */
  redo: boolean;
  /** Draw a frame with its name round each site. */
  frames: boolean;
}

export interface SiteTidy {
  commands: Command[];
  sites: number;
  moved: number;
  /** Links between sites that could not be led round. */
  straight: number;
  /** Devices that kept their place because they are locked, or on a locked layer. */
  locked: number;
}

type Box = Rect;
const middle = (b: Box) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
const inside = (b: Box, p: { x: number; y: number }) => p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height;

export function planSiteTidy(
  model: ModelState,
  visible: (layerId: string) => boolean,
  covers: (d: Device) => Box,
  opts: SiteTidyOptions,
  newLayer: string,
): SiteTidy {
  const locked = (layerId: string) => !!model.layers.get(layerId)?.locked;
  const devices = [...model.devices.values()].filter((d) => !isParked(d) && visible(d.layerId));
  const { sites, siteOf } = sitesOf({ devices, racks: [...model.racks.values()], locations: [...model.locations.values()] }, opts.level);
  const named = sites.filter((s) => s.key !== NO_SITE);
  const nodes = devices.map((d): SiteNode => ({
    id: d.id, type: d.type, name: d.name, site: siteOf.get(d.id)!,
    x: d.x, y: d.y, width: d.width, height: d.height,
    covers: covers(d),
    fixed: !!d.locked || locked(d.layerId),
  }));
  const still = nodes.filter((n) => n.fixed).length;
  const objects = [...model.objects.values()].filter((o) => !(o.kind === 'text' && o.rackScope) && visible(o.layerId));
  const free = (o: CanvasObject) => !o.locked && !locked(o.layerId);
  const oldFrames = new Map(objects.flatMap((o) => (frameOf(o) === null ? [] : [[frameOf(o)!, o] as const])));

  // Notes: one that points at a device goes with it. One among the devices of a site goes with
  // those if they move together. Nothing is put on the others.
  const siteBoxes = named.map((s) => {
    const all = s.devices.map((d) => covers(d));
    const [x, y] = [Math.min(...all.map((r) => r.x)), Math.min(...all.map((r) => r.y))];
    return { site: s, box: { x, y, width: Math.max(...all.map((r) => r.x + r.width)) - x, height: Math.max(...all.map((r) => r.y + r.height)) - y } };
  });
  const among = (o: CanvasObject) => siteBoxes.filter(({ box }) => inside(box, middle(o)));
  const notes = objects.filter((o) => o.kind === 'text');
  const loose = notes.filter((o) => !(o.kind === 'text' && o.anchor?.type === 'device') && among(o).length !== 1);

  const plan = layoutBySite(
    nodes,
    [...model.links.values()].filter((l) => visible(l.layerId)).map((l) => ({
      id: l.id, sourceId: l.sourceId, targetId: l.targetId, waypoints: l.waypoints, fixed: locked(l.layerId),
    })),
    { order: sites.map((s) => s.key), redo: opts.redo, keepClear: loose.map(({ x, y, width, height }) => ({ x, y, width, height })) },
  );

  const commands: Command[] = [];
  const at = (id: string) => plan.moves.get(id) ?? model.devices.get(id)!;
  for (const [id, to] of plan.moves) {
    const d = model.devices.get(id)!;
    commands.push(new MoveDeviceCommand(id, { x: d.x, y: d.y }, to));
  }
  for (const [id, bends] of plan.bends)
    commands.push(new UpdateLinkCommand(id, { waypoints: model.links.get(id)!.waypoints }, { waypoints: bends.length > 0 ? bends : undefined }));

  const put = (o: CanvasObject, to: Partial<Box>) => {
    const keys = (Object.keys(to) as (keyof Box)[]).filter((k) => to[k] !== o[k]);
    if (keys.length === 0) return;
    commands.push(new UpdateObjectCommand(o.id, Object.fromEntries(keys.map((k) => [k, o[k]])), Object.fromEntries(keys.map((k) => [k, to[k]]))));
  };
  /** How far they all went, or null when they didn't go as one. */
  const together = (ds: readonly Device[]) => {
    const by = (d: Device) => ({ x: at(d.id).x - d.x, y: at(d.id).y - d.y });
    const first = ds[0] && by(ds[0]);
    return first && ds.every((d) => by(d).x === first.x && by(d).y === first.y) ? first : null;
  };
  for (const o of objects) {
    if (!free(o) || frameOf(o) !== null || o.kind === 'image') continue;
    if (o.kind === 'text') {
      const by = o.anchor?.type === 'device' && model.devices.has(o.anchor.id)
        ? together([model.devices.get(o.anchor.id)!])
        : among(o).length === 1 ? together(among(o)[0]!.site.devices) : null;
      if (by) put(o, { x: o.x + by.x, y: o.y + by.y });
      continue;
    }
    // A zone somebody drew round devices of one site stays round them.
    const held = devices.filter((d) => inside(o, middle(d)));
    if (held.length === 0 || new Set(held.map((d) => siteOf.get(d.id))).size !== 1) continue;
    const by = together(held);
    if (by) put(o, { x: o.x + by.x, y: o.y + by.y });
    else {
      const boxes = held.map((d) => {
        const c = covers(d);
        return { ...c, x: c.x + at(d.id).x - d.x, y: c.y + at(d.id).y - d.y };
      });
      const [x, y] = [Math.min(...boxes.map((b) => b.x)) - 12, Math.min(...boxes.map((b) => b.y)) - 24];
      put(o, { x, y, width: Math.max(...boxes.map((b) => b.x + b.width)) + 12 - x, height: Math.max(...boxes.map((b) => b.y + b.height)) + 12 - y });
    }
  }

  if (opts.frames) {
    for (const s of named) {
      const box = plan.frames.get(s.key);
      if (!box) continue;
      const old = oldFrames.get(s.key);
      if (!old) commands.push(new AddObjectCommand(createShapeObject(box.x, box.y, box.width, box.height, newLayer, { label: s.name, z: -1, extra: { siteFrame: s.key } })));
      else if (free(old) && old.kind === 'shape') {
        put(old, box);
        if (old.label !== s.name) commands.push(new UpdateObjectCommand(old.id, { label: old.label }, { label: s.name }));
      }
    }
  }
  // Frames of an earlier tidying that no longer stand for anything.
  const gone = [...oldFrames].filter(([key, o]) => free(o) && (!opts.frames || !plan.frames.has(key))).map(([, o]) => o.id);
  if (gone.length > 0) commands.push(new DeleteCommand([], [], gone));
  return { commands, sites: named.length, moved: plan.moves.size, straight: plan.straight, locked: still };
}
