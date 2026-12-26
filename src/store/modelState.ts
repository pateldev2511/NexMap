/**
 * The mutable, normalized in-memory model (eng review DA-D2).
 *
 * Devices and links are keyed by ID for O(1) lookup, with a device→links
 * adjacency index so "what connects to X" and cascade-delete are O(degree), not
 * O(all links). Commands mutate this structure; the file format stays array-based.
 *
 * All mutation flows through these helpers so the adjacency index can never drift
 * out of sync with the device/link maps.
 */
import { createEmptyDocument, isCanvasObject } from '@/model/schema';
import type {
  CanvasObject,
  Device,
  Layer,
  Link,
  Location,
  NexMapDocument,
  PortLayout,
  ProjectMeta,
  Rack,
  RackCable,
  Subnet,
  View,
  Vlan,
} from '@/model/types';

export interface ModelState {
  project: ProjectMeta;
  layers: Map<string, Layer>;
  devices: Map<string, Device>;
  links: Map<string, Link>;
  /** Text notes + shapes/zones, keyed by id. */
  objects: Map<string, CanvasObject>;
  vlans: Map<string, Vlan>;
  subnets: Map<string, Subnet>;
  racks: Map<string, Rack>;
  /** Physical rack cables (schema v3), keyed by id. Separate from logical `links`. */
  rackCables: Map<string, RackCable>;
  /**
   * Location tree (schema v5), keyed by id. Flat by design — the hierarchy lives
   * in each node's `parentId`, so a reparent is one field write and no index can
   * drift. Tree questions are answered by the pure helpers in `model/location.ts`.
   */
  locations: Map<string, Location>;
  views: Map<string, View>;
  /** Saved port layouts, and the remembered answers about what goes in between two ports. */
  portMemory: { layouts: PortLayout[]; joins: Record<string, string> };
  /** The document's `assets`, as they are: the project's logo and whatever else a file had. */
  assets: readonly unknown[] | undefined;
  /** deviceId → set of link IDs touching it. */
  adjacency: Map<string, Set<string>>;
}

export function emptyModel(now: string): ModelState {
  return fromDocument(createEmptyDocument(now));
}

export function fromDocument(doc: NexMapDocument): ModelState {
  const state: ModelState = {
    project: doc.project,
    layers: new Map(doc.layers.map((l) => [l.id, l])),
    devices: new Map(),
    links: new Map(),
    objects: new Map(),
    vlans: new Map((doc.vlans ?? []).map((v) => [v.id, v])),
    subnets: new Map((doc.subnets ?? []).map((s) => [s.id, s])),
    racks: new Map((doc.racks ?? []).map((r) => [r.id, r])),
    rackCables: new Map((doc.rackCables ?? []).map((c) => [c.id, c])),
    // `?? []` is load-bearing: a hand-authored or future v5 file can be stamped
    // v5 yet omit the collection, in which case the migration never runs.
    locations: new Map((doc.locations ?? []).map((l) => [l.id, l])),
    views: new Map((doc.views ?? []).map((v) => [v.id, v])),
    portMemory: { layouts: doc.portLayouts ?? [], joins: doc.joinChoices ?? {} },
    assets: Array.isArray(doc.assets) ? doc.assets : undefined,
    adjacency: new Map(),
  };
  for (const d of doc.devices) addDevice(state, d);
  for (const l of doc.links) addLink(state, l);
  for (const o of doc.objects ?? []) if (isCanvasObject(o)) state.objects.set(o.id, o);
  return state;
}

export function toDocument(state: ModelState, base: NexMapDocument): NexMapDocument {
  // Preserve the base document's forward-declared/unknown collections (DA-D1).
  // The two optional fields about ports are only written once there is something in them.
  const { portLayouts: _layouts, joinChoices: _joins, ...rest } = base;
  const { layouts, joins } = state.portMemory;
  return {
    ...rest,
    ...(layouts.length > 0 ? { portLayouts: layouts } : {}),
    ...(Object.keys(joins).length > 0 ? { joinChoices: joins } : {}),
    ...(state.assets ? { assets: state.assets as unknown[] } : {}),
    project: state.project,
    layers: [...state.layers.values()].sort((a, b) => a.order - b.order),
    devices: [...state.devices.values()],
    links: [...state.links.values()],
    objects: [...state.objects.values()],
    vlans: [...state.vlans.values()],
    subnets: [...state.subnets.values()],
    racks: [...state.racks.values()],
    rackCables: [...state.rackCables.values()],
    locations: [...state.locations.values()],
    views: [...state.views.values()],
  };
}

export function addDevice(state: ModelState, device: Device): void {
  state.devices.set(device.id, device);
  if (!state.adjacency.has(device.id)) state.adjacency.set(device.id, new Set());
}

export function removeDevice(state: ModelState, id: string): void {
  state.devices.delete(id);
  state.adjacency.delete(id);
}

export function addLink(state: ModelState, link: Link): void {
  state.links.set(link.id, link);
  if (link.sourceId) state.adjacency.get(link.sourceId)?.add(link.id);
  if (link.targetId) state.adjacency.get(link.targetId)?.add(link.id);
}

export function removeLink(state: ModelState, id: string): void {
  const link = state.links.get(id);
  if (!link) return;
  state.adjacency.get(link.sourceId)?.delete(id);
  state.adjacency.get(link.targetId)?.delete(id);
  state.links.delete(id);
}

/** Link IDs touching a device (its incident edges). */
export function linksForDevice(state: ModelState, deviceId: string): string[] {
  return [...(state.adjacency.get(deviceId) ?? [])];
}
