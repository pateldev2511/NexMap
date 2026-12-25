/**
 * Racks that stand on the floor and racks that hang on a wall. Pure.
 *
 * The file records that a rack is on a wall (`postType: 'wall'`), not how high: it is drawn
 * where such a rack usually hangs, with its top about two metres up. An open wall frame and a
 * vertical bracket are wall racks made from their presets (`wall-open…`, `bracket…`).
 *
 * A vertical bracket holds gear upright against the wall, usually with its faces up: U1 is at the wall and the
 * units count outwards. `portsFace` turns it: ports down, left or right. See bracketArt.ts for
 * how it is drawn.
 */
import type { Device, Rack } from '@/model/types';
import { nearestFreeU, slotOf, topU } from './rackModel';
import { BRACKET_LENGTH_MM, BRACKET_MAX_U, rackFieldsFromPreset, rackPresetById } from './rackTypes';

type Built = Pick<Rack, 'postType' | 'presetId'>;
/** A closed cabinet, an open frame or posts, or a vertical bracket (only on a wall). */
export type Build = 'closed' | 'open' | 'bracket';

export const isOnWall = (r: Built): boolean => r.postType === 'wall';
/** A vertical wall bracket: gear hangs upright in it, its units counting outwards from the wall. */
export const isBracket = (r: Built): boolean => isOnWall(r) && !!r.presetId?.startsWith('bracket');
/** Which way the ports of gear in a bracket point, seen from the room. */
export type Facing = 'up' | 'down' | 'left' | 'right';
export const FACINGS: readonly { key: Facing; label: string }[] = [
  { key: 'up', label: 'Up' },
  { key: 'down', label: 'Down' },
  { key: 'left', label: 'Left' },
  { key: 'right', label: 'Right' },
];
/** Up, unless the file says one of the others. */
export const facing = (r: Pick<Rack, 'portsFace'>): Facing => FACINGS.find((f) => f.key === r.portsFace)?.key ?? 'up';
/** The gear lies on its side, so that its width runs up the wall. */
export const isSideways = (r: Pick<Rack, 'portsFace'>): boolean => facing(r) === 'left' || facing(r) === 'right';
const portsWay = (r: Built & Pick<Rack, 'portsFace'>): string =>
  !isBracket(r) || facing(r) === 'up' ? '' : facing(r) === 'down' ? ', ports down' : `, ports to the ${facing(r)}`;
const isOpenWallFrame = (r: Built): boolean => isOnWall(r) && !!r.presetId?.startsWith('wall-open');
/** Bare posts: no sides, roof or doors. */
export const isOpenRack = (r: Built): boolean => r.postType === 'two-post' || isOpenWallFrame(r);
/** Screwed flat to a wall, so nobody can get at its rear. The rear of a bracket is open below. */
export const isShutBehind = (r: Built): boolean => isOnWall(r) && !isOpenWallFrame(r) && !isBracket(r);
export const buildOf = (r: Built): Build => (isBracket(r) ? 'bracket' : isOpenRack(r) ? 'open' : 'closed');

/** Whether there is a rear to look at: not behind a cabinet fixed to a wall, unless gear is there. */
export const showsRear = (r: Rack, devices: readonly Device[]): boolean =>
  !isShutBehind(r) || devices.some((d) => d.rackId === r.id && d.ru != null && d.side === 'rear');

/** How a rack is built, to go in front of `standing`. */
export function rackBuild(r: Built): string {
  if (isBracket(r)) return 'Vertical bracket';
  if (isOnWall(r)) return isOpenWallFrame(r) ? 'Open frame' : 'Cabinet';
  return r.postType === 'two-post' ? 'Open rack' : 'Cabinet';
}
export const standing = (r: Built): string => (isOnWall(r) ? 'On the wall' : 'On the floor');

/** Both in one: "on the floor", "vertical bracket on the wall". */
export const whereItIs = (r: Built & Pick<Rack, 'portsFace'>): string => `${isBracket(r) ? 'vertical bracket ' : ''}${standing(r).toLowerCase()}${portsWay(r)}`;

/** The mounting depth (mm) a wall cabinet of this height usually has. */
const usualDepth = (units: number): number => (units <= 6 ? 300 : units <= 12 ? 400 : units <= 15 ? 500 : 550);

/** What changes when a rack goes to another build, keeping its size where that makes sense there. */
export function rebuilt(rack: Rack, to: { wall: boolean; build: Build }): Partial<Rack> {
  if (isOnWall(rack) === to.wall && buildOf(rack) === to.build) return {};
  // Only a bracket has a way its ports point.
  const after = otherBuild(rack, to);
  return rack.portsFace === undefined ? after : { ...after, portsFace: undefined };
}

function otherBuild(rack: Rack, to: { wall: boolean; build: Build }): Partial<Rack> {
  // Nothing as deep as a floor cabinet goes on a wall.
  const shallow = rack.depthMm && rack.depthMm <= 600 ? rack.depthMm : undefined;
  if (to.wall && to.build === 'bracket') {
    const units = Math.min(BRACKET_MAX_U, rack.ruHeight);
    return {
      postType: 'wall',
      presetId: `bracket-${units}u`,
      ruHeight: units,
      widthIn: 19,
      depthMm: shallow ?? BRACKET_LENGTH_MM,
    };
  }
  if (to.wall) {
    return {
      postType: 'wall',
      presetId: to.build === 'open' ? 'wall-open-12u' : `wall-${rack.ruHeight}u`,
      depthMm: shallow ?? usualDepth(rack.ruHeight),
    };
  }
  const usual = rackPresetById(to.build === 'open' ? 'open-42u' : 'std-42u')!;
  return {
    ...rackFieldsFromPreset(usual),
    ruHeight: rack.ruHeight,
    widthIn: rack.widthIn ?? 19,
    // An open two-post rack has no depth limit; one off a wall had a shallow one.
    depthMm: to.build === 'open' || isOnWall(rack) ? undefined : rack.depthMm,
  };
}

export interface Rebuild {
  after: Partial<Rack>;
  /** Gear that has to go to another U, because the rack has fewer now. */
  moves: { device: Device; ru: number }[];
  /** Gear there is no room for: the change can't be made while it is in. */
  left: Device[];
}

/** Another build for a rack, and what that means for the gear in it. */
export function planRebuild(rack: Rack, devices: readonly Device[], to: { wall: boolean; build: Build }): Rebuild {
  const after = rebuilt(rack, to);
  const plan: Rebuild = { after, moves: [], left: [] };
  const units = after.ruHeight;
  if (units === undefined || units >= rack.ruHeight) return plan;
  const smaller: Rack = { ...rack, ...after };
  const own = devices.filter((d) => d.rackId === rack.id && d.ru != null);
  // A strip in the side of the rack that is as high as the rack gets as high as the new one.
  const over = own.filter((d) => topU(slotOf(d)) > units && !(slotOf(d).mount === 'rail' && slotOf(d).ruSpan >= rack.ruHeight));
  let kept = own.filter((d) => !over.includes(d));
  for (const d of [...over].sort((a, b) => slotOf(b).ruSpan - slotOf(a).ruSpan || slotOf(a).ru - slotOf(b).ru)) {
    const s = slotOf(d);
    const ru = nearestFreeU(smaller, kept, s.ruSpan, units, s.side, s.bay, s.depth, d.id, s.mount, s.depthMm);
    if (ru === null) plan.left.push(d);
    else {
      plan.moves.push({ device: d, ru });
      kept = [...kept, { ...d, ru }];
    }
  }
  return plan;
}

/** Why a rack can't become a bracket, in words that say what to do. */
export function noRoomText(left: readonly Device[]): string {
  const names = left.slice(0, 3).map((d) => d.name.trim() || 'Unnamed gear');
  const list = left.length > 3 ? `${names.join(', ')} and ${left.length - 3} more` : names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
  return `A vertical bracket has ${BRACKET_MAX_U}U at most. There is no room for ${list}. Move ${left.length === 1 ? 'it' : 'them'} to another rack first.`;
}
