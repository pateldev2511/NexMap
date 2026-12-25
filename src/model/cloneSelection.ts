/**
 * Copies of what's selected: devices and canvas objects, with the links between the
 * copied devices. A copy gets its own ids, its own names and ports, and none of what belongs
 * to one box: address, serial, asset tag, rack slot. Pure.
 */
import { nanoid } from 'nanoid';
import type { CanvasObject, Device, Interface, Link } from './types';

type Movable = Device | CanvasObject;

/**
 * `name` if it's free, else the next free one in the same style: a trailing number counts
 * on and keeps its zeros ("SW-1" → "SW-2", "acc-09" → "acc-10"), anything else gets one
 * ("Core" → "Core 2"). `taken` holds lower-cased names, as validation compares them; the
 * name handed out is added to it.
 */
export function nextNameLike(name: string, taken: Set<string>): string {
  const base = name.trim();
  if (!base) return name;
  const numbered = /^(.*?)(\d{1,9})$/.exec(base);
  let next = base;
  for (let k = 1; taken.has(next.toLowerCase()); k++) {
    next = numbered
      ? numbered[1]! + String(Number(numbered[2]) + k).padStart(numbered[2]!.length, '0')
      : `${base} ${k + 1}`;
  }
  taken.add(next.toLowerCase());
  return next;
}

/** The links with both ends in `ids`: the ones a copy of those devices takes along. */
export function linksWithin(ids: ReadonlySet<string>, links: Iterable<Link>): Link[] {
  return [...links].filter((l) => ids.has(l.sourceId) && ids.has(l.targetId));
}

/** Fresh ids for a device's ports, pass-through pairs kept paired, addresses left behind. */
export function cloneInterfaces(from: readonly Interface[]): { interfaces: Interface[]; ids: Map<string, string> } {
  const ids = new Map(from.map((i) => [i.id, nanoid()]));
  const interfaces = from.map((i) => {
    const { ip: _ip, throughTo, ...rest } = i;
    const partner = throughTo ? ids.get(throughTo) : undefined;
    return { ...rest, id: ids.get(i.id)!, ...(partner ? { throughTo: partner } : {}) };
  });
  return { interfaces, ids };
}

export interface ClonedSelection {
  movables: Movable[];
  links: Link[];
  /** How many copied devices had an address that stayed with the original. */
  addressesLeft: number;
}

export function cloneSelection(
  source: { movables: readonly Movable[]; links: readonly Link[] },
  opts: {
    /** How far the copies sit from the originals. */
    offset: number;
    layerOf: (layerId: string) => string;
    /** The bare copy of one device or object: new id, given place, no ports or address. */
    clone: (item: Movable, x: number, y: number, layerId: string) => Movable;
    /** The copy's name, given the names already handed out to earlier copies. */
    nameOf: (device: Device) => string;
  },
): ClonedSelection {
  const ids = new Map<string, string>();
  const ports = new Map<string, Map<string, string>>();
  let addressesLeft = 0;
  const movables = source.movables.map((item) => {
    const copy = opts.clone(item, item.x + opts.offset, item.y + opts.offset, opts.layerOf(item.layerId));
    ids.set(item.id, copy.id);
    if (item.kind !== 'device' || copy.kind !== 'device') return copy;
    const { interfaces, ids: portIds } = cloneInterfaces(item.interfaces ?? []);
    ports.set(item.id, portIds);
    if (item.managementIp?.trim() || item.interfaces?.some((i) => i.ip?.trim())) addressesLeft++;
    // Everything about the hardware, whatever fields it has, but not what is one box's alone:
    // a slot holds one unit, and a serial or asset tag names one. A racked device's copy waits
    // under Unplaced gear, with its height and 0U mount.
    const { id, x, y, layerId, groupId } = copy;
    const made: Device = { ...structuredClone(item), id, x, y, layerId, groupId, name: opts.nameOf(item), interfaces };
    for (const k of ['managementIp', 'rackId', 'ru', 'side', 'bay', 'serial', 'assetTag', 'locked'] as const) delete made[k];
    return made;
  });
  const links = source.links.flatMap((l) => {
    const sourceId = ids.get(l.sourceId);
    const targetId = ids.get(l.targetId);
    if (!sourceId || !targetId) return [];
    const copy: Link = { ...l, id: nanoid(), sourceId, targetId, layerId: opts.layerOf(l.layerId) };
    if (l.sourceIfaceId) copy.sourceIfaceId = ports.get(l.sourceId)?.get(l.sourceIfaceId);
    if (l.targetIfaceId) copy.targetIfaceId = ports.get(l.targetId)?.get(l.targetIfaceId);
    if (l.waypoints) copy.waypoints = l.waypoints.map((p) => ({ x: p.x + opts.offset, y: p.y + opts.offset }));
    if (l.extra) copy.extra = { ...l.extra };
    return [copy];
  });
  return { movables, links, addressesLeft };
}
