/**
 * What hidden layers keep out of the written exports: the documentation, the lists and the
 * reports. The pictures leave out the same things (`withoutLayers`).
 *
 * Two kinds of statement need care. A name never appears: not in a list, a finding, a rule's
 * reason or the far end of a cable. But what is hidden still exists, so it still counts where
 * leaving it out would mislead somebody: the space, power and addresses that are taken, and the
 * verdicts on the design. Each of those places says so.
 */
import type { CanvasObject, Device, Link, NexMapDocument, RackCable } from '@/model/types';
import { isParked } from '@/model/parked';

export interface LeftOut {
  /** Ids of every device, connection, drawn item and rack cable that isn't named. */
  ids: ReadonlySet<string>;
  devices: number;
  links: number;
  objects: number;
  cables: number;
}

const count = (n: number, one: string, many = `${one}s`): string[] => (n === 0 ? [] : [`${n} ${n === 1 ? one : many}`]);

/** "2 devices, 1 connection and 3 patch cables" */
export function leftOutText(l: LeftOut): string {
  const parts = [
    ...count(l.devices, 'device'),
    ...count(l.links, 'connection'),
    ...count(l.cables, 'patch cable'),
    ...count(l.objects, 'other item'),
  ];
  return parts.length < 2 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/**
 * A scene without what is on these layers, as the canvas shows it. A connection goes when
 * either end does. Rack gear that isn't on the diagram stays: layers are a thing of the
 * drawing, and it is still in its rack.
 */
export function withoutLayers<S extends { devices: Device[]; links: Link[]; objects: CanvasObject[] }>(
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

/** The design without what is on these layers, and what that was; null when it was nothing. */
export function leaveOut(
  doc: NexMapDocument,
  hiddenLayers: ReadonlySet<string> | undefined,
): { doc: NexMapDocument; left: LeftOut | null } {
  if (!hiddenLayers?.size) return { doc, left: null };
  // A note on a rack belongs to that rack, and no layer shows or hides it.
  const seen = withoutLayers(doc, hiddenLayers);
  const objects = doc.objects.filter((o) => (o.kind === 'text' && o.rackScope) || !hiddenLayers.has(o.layerId));
  const devices = new Set(seen.devices.map((d) => d.id));
  const gone = new Set(doc.devices.filter((d) => !devices.has(d.id)).map((d) => d.id));
  const cables = (doc.rackCables ?? []).filter((c: RackCable) => !gone.has(c.aEnd.deviceId) && !gone.has(c.bEnd.deviceId));
  const ids = new Set(gone);
  const drop = (all: readonly { id: string }[], kept: readonly { id: string }[]): number => {
    const keep = new Set(kept.map((x) => x.id));
    const out = all.filter((x) => !keep.has(x.id));
    for (const x of out) ids.add(x.id);
    return out.length;
  };
  const left: LeftOut = {
    ids,
    devices: gone.size,
    links: drop(doc.links, seen.links),
    objects: drop(doc.objects, objects),
    cables: drop(doc.rackCables ?? [], cables),
  };
  if (ids.size === 0) return { doc, left: null };
  return { doc: { ...doc, devices: seen.devices, links: seen.links, objects, rackCables: cables }, left };
}

/** Findings that are about something left out, taken away. */
export function withoutFindings<T extends { objectIds: readonly string[] }>(issues: readonly T[], left: LeftOut | null): T[] {
  return left ? issues.filter((i) => !i.objectIds.some((id) => left.ids.has(id))) : [...issues];
}

/** The same design to explain a rule with: what may not be named is called what it is, and its VLANs are gone. */
export function unnamed<C extends { devices: Device[]; links: Link[] }>(design: C, hidden: ReadonlySet<string> | undefined): C {
  if (!hidden?.size) return design;
  return {
    ...design,
    devices: design.devices.map((d) =>
      hidden.has(d.id)
        ? { ...d, name: 'something on a hidden layer', interfaces: d.interfaces?.map((i) => ({ ...i, name: '', vlan: undefined })) }
        : d,
    ),
    links: design.links.map((l) => (hidden.has(l.id) ? { ...l, name: undefined, vlan: undefined, nativeVlan: undefined } : l)),
  };
}

/** Whether a connection between these pairs ("a|b", see `criticalLinkPairs`) can be shown. */
export const shownPairs = (pairs: readonly string[], links: readonly Link[]): string[] => {
  const shown = new Set(links.map((l) => [l.sourceId, l.targetId].sort().join('|')));
  return pairs.filter((p) => shown.has(p));
};
