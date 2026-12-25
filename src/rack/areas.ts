/**
 * Areas: racks grouped by where they are. Pure.
 *
 * An area is a place of the location tree, so the areas in the Rack Designer, the Locations
 * list and the colours by site all say the same. A rack's area is the nearest room round its
 * place, or that place itself where there is no room, so the rows of one hall are one area.
 * Nothing about areas is stored besides that place and the racks' order.
 */
import { MAX_LOCATION_DEPTH } from '@/model/location';
import type { Device, Location, Rack, RackCable } from '@/model/types';
import { rackBudget } from './rackBudget';
import { orderRacks } from './rackModel';
import { estimateCableLengthFt } from './cableLength';
import { isOnWall } from './wall';

/** What the racks without a place go under. */
export const NO_AREA = 'No area yet';

export interface RackArea {
  /** The place's id; null for the racks that have none. */
  id: string | null;
  name: string;
  /** Where it is, such as "Head office / 1st floor"; "" for one that stands alone. */
  within: string;
  note: string;
  /** Its racks, left to right. */
  racks: Rack[];
}

export interface AreaIndex {
  /** In row order, the racks without an area last. Empty when no rack has a place. */
  areas: RackArea[];
  /** Every rack, area by area. */
  racks: Rack[];
  areaOf: (rackId: string | undefined) => RackArea | undefined;
  /** Whether two racks are in different areas: nobody can tell from the row how far apart they are. */
  apart: (rackA: string | undefined, rackB: string | undefined) => boolean;
}

/** The nearest room round a place, or the place itself. Undefined when there is no such place. */
export function areaPlace(byId: ReadonlyMap<string, Location>, placeId: string | undefined): Location | undefined {
  const own = placeId ? byId.get(placeId) : undefined;
  // Counted, not followed for ever: a damaged file can have places inside each other.
  let at = own;
  for (let i = 0; at && i < MAX_LOCATION_DEPTH; i++) {
    if (at.kind === 'room') return at;
    at = at.parentId ? byId.get(at.parentId) : undefined;
  }
  return own;
}

export const placeName = (l: Location | undefined): string => l?.name.trim() || 'Unnamed';

function namesAround(byId: ReadonlyMap<string, Location>, place: Location): string {
  const names: string[] = [];
  let at = place.parentId ? byId.get(place.parentId) : undefined;
  for (let i = 0; at && i < MAX_LOCATION_DEPTH && at !== place; i++) {
    names.unshift(placeName(at));
    at = at.parentId ? byId.get(at.parentId) : undefined;
  }
  return names.join(' / ');
}

/** `keep`: places to show although no rack is in them yet, such as an area just made. */
export function rackAreas(racks: readonly Rack[], locations: readonly Location[], keep: readonly string[] = []): AreaIndex {
  const byId = new Map(locations.map((l) => [l.id, l]));
  const groups = new Map<string | null, RackArea>();
  const group = (place: Location | undefined): RackArea => {
    const id = place?.id ?? null;
    let g = groups.get(id);
    if (!g) {
      g = place
        ? { id, name: placeName(place), within: namesAround(byId, place), note: place.notes?.trim() ?? '', racks: [] }
        : { id, name: NO_AREA, within: '', note: '', racks: [] };
      groups.set(id, g);
    }
    return g;
  };
  const ordered = orderRacks([...racks]);
  const of = new Map<string, RackArea>();
  for (const r of ordered) {
    const g = group(areaPlace(byId, r.locationId));
    g.racks.push(r);
    of.set(r.id, g);
  }
  for (const id of keep) if (byId.has(id)) group(byId.get(id));
  const areas = [...groups.values()].sort((a, b) => Number(a.id === null) - Number(b.id === null));
  if (areas.every((a) => a.id === null)) {
    return { areas: [], racks: ordered, areaOf: () => undefined, apart: () => false };
  }
  return {
    areas,
    racks: areas.flatMap((a) => a.racks),
    areaOf: (id) => (id === undefined ? undefined : of.get(id)),
    apart: (a, b) => {
      const [x, y] = [a, b].map((id) => (id === undefined ? undefined : of.get(id)));
      return !!x && !!y && x !== y;
    },
  };
}

export const areaKey = (a: Pick<RackArea, 'id'>): string => a.id ?? '';

/** A cable that leaves an area, seen from one end. */
export interface AreaRun {
  cable: RackCable;
  near: RackCable['aEnd'];
  far: RackCable['bEnd'];
  farRack: Rack;
  farArea: RackArea;
}

/** The cables that leave these racks for another area, each from its end here. */
export function runsOut(index: AreaIndex, rackIds: ReadonlySet<string>, devices: readonly Device[], cables: readonly RackCable[]): AreaRun[] {
  if (index.areas.length < 2) return [];
  const rackOf = new Map(devices.filter((d) => d.ru != null).map((d) => [d.id, d.rackId]));
  const byId = new Map(index.racks.map((r) => [r.id, r]));
  const out: AreaRun[] = [];
  for (const cable of cables) {
    const [a, b] = [rackOf.get(cable.aEnd.deviceId), rackOf.get(cable.bEnd.deviceId)];
    if (!a || !b || !index.apart(a, b)) continue;
    if (rackIds.has(a)) out.push({ cable, near: cable.aEnd, far: cable.bEnd, farRack: byId.get(b)!, farArea: index.areaOf(b)! });
    if (rackIds.has(b)) out.push({ cable, near: cable.bEnd, far: cable.aEnd, farRack: byId.get(a)!, farArea: index.areaOf(a)! });
  }
  return out;
}

/** Runs to the same rack, counted together: "3 to Wall cabinet, Reception". */
export interface RunGroup {
  key: string;
  farRack: Rack;
  farArea: RackArea;
  runs: AreaRun[];
  /** Which side of the area faces the other one. */
  side: 'left' | 'right';
}

export function groupRuns(index: AreaIndex, home: RackArea, runs: readonly AreaRun[]): RunGroup[] {
  const at = index.areas.findIndex((a) => a.id === home.id);
  const groups = new Map<string, RunGroup>();
  for (const r of runs) {
    const g = groups.get(r.farRack.id);
    if (g) g.runs.push(r);
    else {
      groups.set(r.farRack.id, {
        key: r.farRack.id, farRack: r.farRack, farArea: r.farArea, runs: [r],
        side: index.areas.indexOf(r.farArea) < at ? 'left' : 'right',
      });
    }
  }
  const order = new Map(index.racks.map((r, i) => [r.id, i]));
  return [...groups.values()].sort((a, b) => order.get(a.farRack.id)! - order.get(b.farRack.id)!);
}

/** "Wall cabinet, Reception": the far rack and its area, once where both are called the same. */
export function farLabel(g: { farRack: Pick<Rack, 'name'>; farArea: Pick<RackArea, 'id' | 'name'> }): string {
  const rack = g.farRack.name.trim() || 'Unnamed rack';
  return g.farArea.id === null || rack.toLowerCase() === g.farArea.name.toLowerCase() ? rack : `${rack}, ${g.farArea.name}`;
}
export const runLabel = (g: RunGroup): string => `${g.runs.length} to ${farLabel(g)}`;

/** What an area holds. */
export interface AreaFacts {
  racks: number;
  onWall: number;
  usedU: number;
  totalU: number;
  watts: number;
  weightKg: number;
  /** Cables to other areas, and how many of them have no length. */
  runs: number;
  unmeasured: number;
}

export function areaFacts(index: AreaIndex, area: RackArea, devices: readonly Device[], cables: readonly RackCable[]): AreaFacts {
  const ids = new Set(area.racks.map((r) => r.id));
  const here = devices.filter((d) => d.rackId != null && ids.has(d.rackId));
  const facts: AreaFacts = { racks: area.racks.length, onWall: 0, usedU: 0, totalU: 0, watts: 0, weightKg: 0, runs: 0, unmeasured: 0 };
  for (const r of area.racks) {
    const b = rackBudget(r, here);
    facts.onWall += Number(isOnWall(r));
    facts.usedU += b.usedU;
    facts.totalU += r.ruHeight;
    facts.watts += b.watts;
    facts.weightKg += b.weightKg;
  }
  for (const { cable } of runsOut(index, ids, devices, cables)) {
    facts.runs++;
    if (cable.lengthFt == null) facts.unmeasured++;
  }
  facts.weightKg = Math.round(facts.weightKg * 10) / 10;
  return facts;
}

export const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

export function rackCountLabel(f: Pick<AreaFacts, 'racks' | 'onWall'>): string {
  if (f.racks === 0) return 'No racks yet';
  const wall = f.onWall === 0 ? '' : f.onWall === f.racks ? ' on the wall' : ` (${f.onWall} on the wall)`;
  return `${count(f.racks, 'rack')}${wall}`;
}

/** "2 racks (1 on the wall) · 12 of 30U in use · 0.42 kW · 38 kg", one string per fact. */
export function factLines(f: AreaFacts): string[] {
  return [
    rackCountLabel(f),
    ...(f.racks ? [`${f.usedU} of ${f.totalU}U in use`] : []),
    ...(f.watts ? [`${(f.watts / 1000).toFixed(2)} kW`] : []),
    ...(f.weightKg ? [`${f.weightKg} kg`] : []),
    ...(f.runs ? [`${count(f.runs, 'cable')} to other areas${f.unmeasured ? `, ${f.unmeasured} without a length` : ''}`] : []),
  ];
}

// ── Edits, as plans the store applies in one step ───────────────────────────

/** New values for the racks a move touches. */
export interface RackPatch {
  id: string;
  after: Partial<Pick<Rack, 'order' | 'locationId'>>;
}

const renumber = (before: readonly Rack[], row: readonly string[]): RackPatch[] => {
  const byId = new Map(before.map((r) => [r.id, r]));
  return row.flatMap((id, i) => (byId.get(id)!.order === i ? [] : [{ id, after: { order: i } }]));
};

/**
 * Put racks in an area (or in none), before another rack or after the last one there. A rack
 * that is in the area already keeps its own place, such as a row in the room.
 */
export function planPlaceRacks(
  racks: readonly Rack[],
  locations: readonly Location[],
  ids: readonly string[],
  areaId: string | null,
  beforeRackId?: string,
): RackPatch[] {
  const index = rackAreas(racks, locations);
  const byPlace = new Map(locations.map((l) => [l.id, l]));
  const here = (r: Rack) => (areaPlace(byPlace, r.locationId)?.id ?? null) === areaId;
  const moving = index.racks.filter((r) => ids.includes(r.id));
  const row = index.racks.filter((r) => !ids.includes(r.id));
  let at = beforeRackId ? row.findIndex((r) => r.id === beforeRackId) : -1;
  if (at < 0) at = row.reduce((last, r, i) => (here(r) ? i + 1 : last), -1);
  if (at < 0) at = row.length;
  const next = [...row.slice(0, at), ...moving, ...row.slice(at)].map((r) => r.id);
  const patches = new Map(renumber(racks, next).map((p) => [p.id, p]));
  for (const r of moving) {
    if (here(r)) continue;
    const p = patches.get(r.id) ?? { id: r.id, after: {} };
    p.after = { ...p.after, locationId: areaId ?? undefined };
    patches.set(r.id, p);
  }
  return [...patches.values()];
}

/** Move a whole area one step along the row. The racks without one stay at the end. */
export function planMoveArea(index: AreaIndex, areaId: string, dir: -1 | 1): RackPatch[] {
  const areas = index.areas.filter((a) => a.id !== null);
  const from = areas.findIndex((a) => a.id === areaId);
  const to = from + dir;
  if (from < 0 || to < 0 || to >= areas.length) return [];
  [areas[from], areas[to]] = [areas[to]!, areas[from]!];
  const rest = index.areas.filter((a) => a.id === null);
  return renumber(index.racks, [...areas, ...rest].flatMap((a) => a.racks).map((r) => r.id));
}

/**
 * Cables whose length was NexMap's own estimate, and that run between areas after a change:
 * the estimate says nothing about the way between two rooms, so it goes. A length somebody
 * measured stays.
 */
export function lostEstimates(
  devices: readonly Device[],
  cables: readonly RackCable[],
  before: AreaIndex,
  after: AreaIndex,
): RackCable[] {
  if (after.areas.length === 0) return [];
  const byId = new Map(devices.map((d) => [d.id, d]));
  return cables.filter((c) => {
    if (c.lengthFt == null) return false;
    const [a, b] = [byId.get(c.aEnd.deviceId), byId.get(c.bEnd.deviceId)];
    if (!a || !b || !after.apart(a.rackId, b.rackId)) return false;
    return estimateCableLengthFt(a, b, before) === c.lengthFt;
  });
}
