/**
 * Joining two ports with what goes in between: turns an answer from model/between.ts into the
 * modules, the converter and the cables it takes. Pure; the store applies a plan as one step.
 */
import { nanoid } from 'nanoid';
import { answer, isSettled, type Answer, type Way } from '@/model/between';
import { connector, endAt, type PortAt } from '@/model/portFit';
import { kindBetween, FT_PER_M } from '@/model/cableKind';
import { createDevice, createRackCable } from '@/model/schema';
import type { Device, Interface, Rack, RackCable, RackCableEnd } from '@/model/types';
import { PARKED } from '@/model/parked';
import { nearestFreeU, slotOf, topU } from './rackModel';

/** What was decided about two ports that need something: one of the ways, or none on purpose. */
export type How = { way: Way } | { asIs: true };

/** Legs of a breakout cable: one QSFP plug and up to four of the smaller kind. */
export const BREAKOUT_LEGS = 4;

export interface JoinScene {
  deviceOf: (id: string) => Device | undefined;
  devices: () => Device[];
  racks: () => Rack[];
  cables: readonly RackCable[];
}

const endKey = (e: RackCableEnd) => `${e.deviceId}:${e.ifaceId}`;
const uses = (c: RackCable, key: string) => endKey(c.aEnd) === key || endKey(c.bEnd) === key;

/** The wide end of a breakout cable: a QSFP or an MPO port, which several legs share. */
function isShared(p: PortAt | undefined): boolean {
  const c = p && connector(p);
  return c?.is === 'wide-cage' || (c?.is === 'fibre' && c.plug === 'MPO');
}

/** Ports with a breakout cable in them that still has free legs. */
export function openLegs(cables: readonly RackCable[], deviceOf: JoinScene['deviceOf']): Set<string> {
  const legs = new Map<string, number>();
  for (const c of cables) {
    if (c.kind !== 'breakout') continue;
    for (const e of [c.aEnd, c.bEnd]) if (isShared(endAt(deviceOf, e))) legs.set(endKey(e), (legs.get(endKey(e)) ?? 0) + 1);
  }
  return new Set([...legs].filter(([, n]) => n < BREAKOUT_LEGS).map(([k]) => k));
}

/** Whether a port can take one more cable: it is free, or a breakout cable in it has a leg left. */
export function hasRoom(scene: Pick<JoinScene, 'cables' | 'deviceOf'>, end: RackCableEnd, kind: string | undefined): boolean {
  const own = scene.cables.filter((c) => uses(c, endKey(end)));
  if (own.length === 0) return true;
  return kind === 'breakout' && own.length < BREAKOUT_LEGS && own.every((c) => c.kind === 'breakout') && isShared(endAt(scene.deviceOf, end));
}

/** The answer for two ends of a cable. Ports that are gone fit anything. */
export function answerFor(deviceOf: JoinScene['deviceOf'], a: RackCableEnd, b: RackCableEnd, lengthFt?: number): Answer {
  const [pa, pb] = [endAt(deviceOf, a), endAt(deviceOf, b)];
  return pa && pb ? answer(pa, pb, lengthFt ? lengthFt / FT_PER_M : undefined) : { is: 'fits' };
}

export interface JoinPlan {
  /** Ports that get a module, by device. */
  modules: { end: RackCableEnd; module: string }[];
  /** The converter, if there is one. */
  add?: Device;
  cables: RackCable[];
}

export interface JoinWant {
  aEnd: RackCableEnd;
  bEnd: RackCableEnd;
  label?: string;
  lengthFt?: number;
  /** The colour of a cable, by what it is. */
  colour: (kind: string | undefined) => string;
}

/**
 * The plan for one pair, or in words why it can't be. Without `how` a pair that needs something
 * in between is refused: whoever calls has to ask first.
 */
export function planJoin(scene: JoinScene, want: JoinWant, how?: How): JoinPlan | { why: string } {
  const found = answerFor(scene.deviceOf, want.aEnd, want.bEnd, want.lengthFt);
  const asIs = !!how && 'asIs' in how;
  let way = how && 'way' in how ? how.way : undefined;
  if (found.is === 'no' && !asIs) return { why: found.why };
  if (found.is === 'between' && found.needed && !how) {
    // A leg of a breakout cable that is there already needs no question.
    const open = openLegs(scene.cables, scene.deviceOf);
    way = found.ways.find((w) => w.key === 'breakout' && (open.has(endKey(want.aEnd)) || open.has(endKey(want.bEnd))));
    if (!way) return { why: found.why };
  }
  if (way?.port) {
    const next = way.port.end === 0 ? { ...want, aEnd: way.port.at } : { ...want, bEnd: way.port.at };
    return planJoin(scene, next);
  }
  const { aEnd, bEnd } = want;
  if (endKey(aEnd) === endKey(bEnd)) return { why: 'That is the same port.' };
  const [pa, pb] = [endAt(scene.deviceOf, aEnd), endAt(scene.deviceOf, bEnd)];
  if (!pa || !pb) return { why: 'One of the two ports is gone.' };
  if (!hasRoom(scene, aEnd, way?.kind) || !hasRoom(scene, bEnd, way?.kind)) return { why: 'One of the two ports is already in use.' };

  const modules = ([aEnd, bEnd] as const).flatMap((end, i) => (way?.modules[i] ? [{ end, module: way.modules[i]! }] : []));
  const at = (p: PortAt, i: 0 | 1): PortAt => (way?.modules[i] ? { ...p, iface: { ...p.iface, module: way.modules[i] } } : p);
  const text = { ...(want.label ? { label: want.label } : {}), ...(want.lengthFt && Number.isFinite(want.lengthFt) && want.lengthFt > 0 ? { lengthFt: want.lengthFt } : {}) };

  if (!way?.converter) {
    const kind = way?.kind ?? kindBetween(at(pa, 0), at(pb, 1), want.lengthFt ? want.lengthFt / FT_PER_M : undefined);
    const marked = asIs && (found.is === 'no' || (found.is === 'between' && found.needed));
    return { modules, cables: [createRackCable(aEnd, bEnd, want.colour(kind), { ...text, ...(way?.kind ? { kind: way.kind } : {}), ...(marked ? { asIs: true } : {}) })] };
  }

  const box = converterFor(scene, way, pa.device as Device, pb.device as Device);
  if ('why' in box) return box;
  const [near, far] = box.interfaces!.slice(0, 2).map((i) => ({ deviceId: box.id, ifaceId: i.id })) as [RackCableEnd, RackCableEnd];
  const leg = (from: RackCableEnd, to: RackCableEnd, p: PortAt, q: Interface) =>
    createRackCable(from, to, want.colour(kindBetween(p, { device: box, iface: q })), want.label ? { label: want.label } : {});
  return {
    modules,
    add: box,
    cables: [leg(aEnd, near, at(pa, 0), box.interfaces![0]!), leg(far, bEnd, at(pb, 1), box.interfaces![1]!)],
  };
}

/** A media converter: two ports and a supply of its own, mounted in the half U nearest to the first device. */
function converterFor(scene: JoinScene, way: Way, a: Device, b: Device): Device | { why: string } {
  const home = [a, b].find((d) => d.rackId != null && d.ru != null);
  const rack = scene.racks().find((r) => r.id === home?.rackId);
  const supply = nanoid();
  const ports = nanoid();
  const names = way.converter!.map((p) => p.name);
  const interfaces: Interface[] = [
    ...way.converter!.map((p, i) => ({ id: nanoid(), name: names[0] === names[1] ? `${p.name} ${i + 1}` : p.name, kind: p.kind, speed: p.speed, partId: ports })),
    { id: nanoid(), name: 'Power', kind: 'C14', side: 'rear' as const, partId: supply },
  ];
  const taken = new Set(scene.devices().map((d) => d.name));
  let name = way.title.includes('mode') ? 'Mode converter' : 'Media converter';
  for (let n = 2, base = name; taken.has(name); n++) name = `${base} ${n}`;
  const box = createDevice('generic', PARKED, PARKED, a.layerId, {
    name,
    model: way.title,
    interfaces,
    parts: [
      { id: ports, kind: 'ports', name: '' },
      { id: supply, kind: 'supply', name: 'PSU', side: 'rear', feed: 'A' },
    ],
    watts: 5,
    topologyRole: 'physical-only',
  });
  if (!home || !rack) return { ...box, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const slot = slotOf(home);
  const near = slot.ru > 1 ? slot.ru - 1 : topU(slot) + 1;
  for (const bay of ['left', 'right'] as const) {
    const ru = nearestFreeU(rack, scene.devices().filter((d) => d.rackId === rack.id), 1, near, slot.side, bay, 'shallow');
    if (ru != null) return { ...box, rackId: rack.id, ru, ruSpan: 1, mount: 'rack', side: slot.side, bay };
  }
  return { why: `There is no free U in ${rack.name} for the converter. Make room for half a U, or choose another way.` };
}

/** Another free port that joins the other end with a plain cable and is about as fast, if there is one. */
export function otherPorts(scene: JoinScene, a: RackCableEnd, b: RackCableEnd): Way[] {
  const used = new Set(scene.cables.flatMap((c) => [endKey(c.aEnd), endKey(c.bEnd)]));
  const out: Way[] = [];
  for (const end of [0, 1] as const) {
    const [own, far] = end === 0 ? [a, b] : [b, a];
    const [p, q] = [endAt(scene.deviceOf, own), endAt(scene.deviceOf, far)];
    const device = scene.deviceOf(own.deviceId);
    if (!p || !q || !device) continue;
    const side = p.iface && (p.iface as Interface).side;
    const free = (device.interfaces ?? []).find((i) => {
      if (i.id === own.ifaceId || used.has(`${device.id}:${i.id}`) || !i.kind?.trim() || i.throughTo) return false;
      const found = answer({ device, iface: i }, q);
      return found.is === 'fits' && !found.caution;
    });
    if (free) out.push({ key: 'port', title: `Use ${free.name} of ${device.name} instead`, says: `It is free${(free.side ?? 'front') === (side ?? 'front') ? '' : `, on the ${free.side ?? 'front'},`} and takes the cable as it is${free.speed ? `, at ${free.speed}` : ''}.`, modules: [undefined, undefined], port: { end, at: { deviceId: device.id, ifaceId: free.id } } });
  }
  return out;
}

/** Whether there is something to ask before these two are joined: nothing for a plain fit. */
export function question(scene: JoinScene, a: RackCableEnd, b: RackCableEnd, lengthFt?: number): (Extract<Answer, { is: 'between' }>) | null {
  const found = answerFor(scene.deviceOf, a, b, lengthFt);
  if (found.is !== 'between') return null;
  const open = openLegs(scene.cables, scene.deviceOf);
  if (found.case === 'wide-cage' && (open.has(endKey(a)) || open.has(endKey(b)))) return null;
  return { ...found, ways: [...found.ways, ...(found.needed ? otherPorts(scene, a, b) : [])] };
}

/** What is still open about a cable that is there; null when nothing is. */
export function openQuestion(scene: JoinScene, c: RackCable): Extract<Answer, { is: 'between' }> | null {
  const found = answerFor(scene.deviceOf, c.aEnd, c.bEnd, c.lengthFt);
  return found.is === 'between' && !isSettled(found, c.kind) ? found : null;
}
