/** Which rooms show without racks, what is in one, and copies of racks. Pure. */
import { PARKED } from '@/model/parked';
import { nextNameLike, cloneInterfaces } from '@/model/cloneSelection';
import { nanoid as newId } from 'nanoid';
import type { Device, Link, Location, Rack, RackCable } from '@/model/types';
import { count, placeName } from './areas';
import { roomMarks } from './roomMarks';

/**
 * The rooms to show although no rack is in them. One that was made in the Rack Designer, or has
 * held racks, stays until somebody deletes it. A room from the list of locations shows too,
 * unless it is there for something else: devices of the network diagram stand in it, or it is
 * divided into rooms of its own.
 */
export function emptyRooms(locations: readonly Location[], racks: readonly Rack[], devices: readonly Device[]): string[] {
  const byId = new Map(locations.map((l) => [l.id, l]));
  const used = new Set<string>();
  // Everything round a device's place holds that device. Each place is climbed from once.
  const climb = (id: string | undefined) => {
    for (let at = id; at !== undefined && !used.has(at); at = byId.get(at)?.parentId) used.add(at);
  };
  const racked = new Set(racks.map((r) => r.id));
  for (const d of devices) if (!d.rackId || !racked.has(d.rackId)) climb(d.locationId);
  const divided = new Set(locations.flatMap((l) => (l.kind === 'room' && l.parentId ? [l.parentId] : [])));
  return locations.flatMap((l) =>
    roomMarks(l).kept || (l.kind === 'room' && !used.has(l.id) && !divided.has(l.id)) ? [l.id] : [],
  );
}

/** Everything in a room, for saying what deleting or merging it does. */
export interface RoomContents {
  racks: Rack[];
  /** Units mounted in those racks. */
  gear: Device[];
  /** Rack cables with an end in that gear, and connections of it on the network diagram. */
  cables: number;
  links: number;
  /** Rows inside the room. They go with it. */
  rows: Location[];
  /** Other places inside it. */
  places: Location[];
  /** Devices that stand in the room itself, in none of its racks. */
  devices: Device[];
}

export function roomContents(
  doc: { locations: readonly Location[]; racks: readonly Rack[]; devices: readonly Device[]; rackCables: readonly RackCable[]; links: readonly Link[] },
  roomId: string,
): RoomContents {
  const inside = new Set([roomId]);
  const rows: Location[] = [];
  // Rows can be inside rows; the set grows while it is read.
  for (const at of inside) {
    for (const l of doc.locations) {
      if (l.parentId !== at || l.kind !== 'row' || inside.has(l.id)) continue;
      inside.add(l.id);
      rows.push(l);
    }
  }
  const racks = doc.racks.filter((r) => r.locationId !== undefined && inside.has(r.locationId));
  const rackIds = new Set(racks.map((r) => r.id));
  const gear = doc.devices.filter((d) => d.rackId !== undefined && rackIds.has(d.rackId));
  const gearIds = new Set(gear.map((d) => d.id));
  return {
    racks,
    gear,
    cables: doc.rackCables.filter((c) => gearIds.has(c.aEnd.deviceId) || gearIds.has(c.bEnd.deviceId)).length,
    links: doc.links.filter((l) => gearIds.has(l.sourceId) || gearIds.has(l.targetId)).length,
    rows,
    places: doc.locations.filter((l) => l.parentId !== undefined && inside.has(l.parentId) && !inside.has(l.id)),
    devices: doc.devices.filter((d) => d.locationId !== undefined && inside.has(d.locationId) && !gearIds.has(d.id)),
  };
}

const NAMED = 3;
/** "Bench, AP-1 and 4 more". */
export function someNames(names: readonly string[]): string {
  const shown = names.length > NAMED + 1 ? names.slice(0, NAMED) : names;
  const more = names.length - shown.length;
  if (more > 0) return `${shown.join(', ')} and ${more} more`;
  return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}` : (shown[0] ?? '');
}

/** What is in a room besides its racks, in words; empty when there is nothing. */
export function besideRacks(c: RoomContents): string[] {
  return [
    ...(c.devices.length ? [`${count(c.devices.length, 'device')} (${someNames(c.devices.map((d) => d.name || 'Unnamed'))})`] : []),
    ...(c.places.length ? [`${count(c.places.length, 'place')} inside it (${someNames(c.places.map(placeName))})`] : []),
  ];
}

/** Names for `n` new racks: the first as given, the others counting on from it. */
export function nameSequence(first: string, n: number, racks: readonly Pick<Rack, 'name'>[]): string[] {
  const taken = new Set([...racks.map((r) => r.name.trim().toLowerCase()), first.trim().toLowerCase()]);
  return Array.from({ length: n }, (_, i) => (i === 0 ? first : nextNameLike(first, taken)));
}

/** Copies of racks with their gear and the cables between them, and which rack each is a copy of. */
export interface RackCopies {
  racks: Rack[];
  devices: Device[];
  cables: RackCable[];
  of: Map<string, string>;
}

/**
 * What to keep of racks for a later paste: they can have changed, or be gone, by then.
 */
export type RackClip = Pick<RackCopies, 'racks' | 'devices' | 'cables'>;

export function clipRacks(ids: readonly string[], racks: readonly Rack[], devices: readonly Device[], cables: readonly RackCable[]): RackClip {
  const wanted = new Set(ids);
  const gear = devices.filter((d) => d.rackId !== undefined && wanted.has(d.rackId) && d.ru != null);
  const gearIds = new Set(gear.map((d) => d.id));
  return {
    racks: racks.filter((r) => wanted.has(r.id)),
    devices: gear,
    cables: cables.filter((c) => gearIds.has(c.aEnd.deviceId) && gearIds.has(c.bEnd.deviceId)),
  };
}

/**
 * Copies of these racks. Each unit gets its own ports and none of what belongs to one box: its
 * address, serial number, asset tag, or a place on the network diagram. `taken`: racks whose
 * names are in use.
 */
export function copyRacks(clip: RackClip, taken: readonly Pick<Rack, 'name'>[], locationId: (r: Rack) => string | undefined): RackCopies {
  const names = new Set(taken.map((r) => r.name.trim().toLowerCase()));
  const of = new Map<string, string>();
  const rackIds = new Map<string, string>();
  const racks = clip.racks.map((r) => {
    const id = newId();
    of.set(id, r.id);
    rackIds.set(r.id, id);
    const copy: Rack = { ...structuredClone(r), id, name: nextNameLike(r.name, names) };
    delete copy.order;
    const place = locationId(r);
    if (place) copy.locationId = place;
    else delete copy.locationId;
    return copy;
  });
  const deviceIds = new Map<string, string>();
  const ports = new Map<string, Map<string, string>>();
  const devices = clip.devices.map((d) => {
    const { interfaces, ids } = cloneInterfaces(d.interfaces ?? []);
    const id = newId();
    deviceIds.set(d.id, id);
    ports.set(d.id, ids);
    const copy: Device = { ...structuredClone(d), id, rackId: rackIds.get(d.rackId!)!, interfaces, x: PARKED, y: PARKED };
    for (const k of ['managementIp', 'serial', 'assetTag', 'locked', 'groupId', 'locationId'] as const) delete copy[k];
    return copy;
  });
  const end = (e: RackCable['aEnd']) => ({ deviceId: deviceIds.get(e.deviceId)!, ifaceId: ports.get(e.deviceId)?.get(e.ifaceId) ?? e.ifaceId });
  const cables = clip.cables.map((c) => ({ ...structuredClone(c), id: newId(), aEnd: end(c.aEnd), bEnd: end(c.bEnd) }));
  return { racks, devices, cables, of };
}
