/**
 * Putting rack gear on the network diagram: which devices, where, and how they connect. Pure.
 *
 * Only gear that has no place on the diagram yet is placed; what is already there stays put.
 * Connections come from the real cabling, traced through patch panels, so the first diagram
 * of a built rack is a true one. Power gear, panels and cable managers stay in the rack.
 */
import { autoLayoutPositions } from '@/lib/layout';
import { isParked } from '@/model/parked';
import { belongs, expectsLogicalLinks } from '@/model/topologyRole';
import type { Device, Link, RackCable } from '@/model/types';
import { reconcile } from './reconcile';

const GRID = 16;
const GAP = 160;

/** Network gear waiting to be put on the diagram. */
export function waitingGear(devices: readonly Device[]): Device[] {
  return devices.filter((d) => isParked(d) && expectsLogicalLinks(d));
}

/** Everything in the racks that isn't on the diagram: what waits for it, and what would stay in the rack. */
export function offDiagram(devices: readonly Device[]): { waiting: Device[]; passive: Device[] } {
  const parked = devices.filter(isParked);
  return { waiting: parked.filter(expectsLogicalLinks), passive: parked.filter((d) => !expectsLogicalLinks(d)) };
}

export interface DiagramPlan {
  moves: { id: string; from: { x: number; y: number }; to: { x: number; y: number } }[];
  /** Gear that would stay in its rack by itself, and was asked for. */
  both: Device[];
  /** Connections the cabling has and the diagram doesn't, port to port. */
  links: Pick<Link, 'sourceId' | 'targetId' | 'sourceIfaceId' | 'targetIfaceId' | 'sourceInterface' | 'targetInterface' | 'bandwidth'>[];
}

/** `ids` picks what goes on; without it, everything that waits. */
export function planOntoDiagram(devices: readonly Device[], links: readonly Link[], cables: readonly RackCable[], ids?: readonly string[]): DiagramPlan {
  const picked = ids && new Set(ids);
  const waiting = picked ? devices.filter((d) => isParked(d) && picked.has(d.id)) : waitingGear(devices);
  const placed = devices.filter((d) => !isParked(d));
  if (waiting.length === 0) return { moves: [], links: [], both: [] };
  const byId = new Map([...waiting, ...placed].map((d) => [d.id, d]));
  const isNew = new Set(waiting.map((d) => d.id));

  const found = reconcile(devices, links, cables).undocumented.flatMap((c): DiagramPlan['links'] => {
    const [a, b] = [byId.get(c.a.deviceId), byId.get(c.b.deviceId)];
    // Only for what is being added: a cable between two devices already drawn is a finding for
    // the Cabling tab, not something to change behind the user's back.
    if (!a || !b || a === b || !(isNew.has(a.id) || isNew.has(b.id))) return [];
    const port = (d: Device, id: string) => d.interfaces?.find((i) => i.id === id);
    const [pa, pb] = [port(a, c.a.ifaceId), port(b, c.b.ifaceId)];
    const speed = pa?.speed && pa.speed === pb?.speed ? pa.speed : undefined;
    return [
      {
        sourceId: a.id,
        targetId: b.id,
        sourceIfaceId: c.a.ifaceId,
        targetIfaceId: c.b.ifaceId,
        ...(pa?.name ? { sourceInterface: pa.name } : {}),
        ...(pb?.name ? { targetInterface: pb.name } : {}),
        ...(speed ? { bandwidth: speed } : {}),
      },
    ];
  });

  const pos = autoLayoutPositions(
    waiting.map((d) => ({ id: d.id, type: d.type, name: d.name, width: d.width, height: d.height })),
    [...links, ...found].filter((l) => isNew.has(l.sourceId) && isNew.has(l.targetId)),
    // Gear with no cables yet comes as a block that can be read whole, not one long row.
    { rowWidth: Math.max(900, Math.ceil(Math.sqrt(waiting.length)) * 200) },
  );
  // Beside what is already drawn, tops level.
  const [dx, dy] = placed.length
    ? [Math.max(...placed.map((d) => d.x + d.width)) + GAP, Math.min(...placed.map((d) => d.y))]
    : [0, 0];
  const x0 = Math.min(...[...pos.values()].map((p) => p.x));
  const y0 = Math.min(...[...pos.values()].map((p) => p.y));
  const snap = (v: number) => Math.round(v / GRID) * GRID;
  return {
    moves: waiting.map((d) => {
      const p = pos.get(d.id)!;
      return { id: d.id, from: { x: d.x, y: d.y }, to: { x: snap(p.x - x0 + dx), y: snap(p.y - y0 + dy) } };
    }),
    links: found,
    both: waiting.filter((d) => belongs(d) === 'rack'),
  };
}
