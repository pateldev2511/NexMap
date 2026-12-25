/**
 * Racks that stand on the floor and racks that hang on a wall. Pure.
 *
 * The file records that a rack is on a wall (`postType: 'wall'`), not how high: it is drawn
 * where such a rack usually hangs, with its top about two metres up. An open wall frame is a
 * wall rack made from an open preset.
 */
import type { Device, Rack } from '@/model/types';
import { rackFieldsFromPreset, rackPresetById } from './rackTypes';

type Built = Pick<Rack, 'postType' | 'presetId'>;

export const isOnWall = (r: Built): boolean => r.postType === 'wall';
const isOpenWallFrame = (r: Built): boolean => isOnWall(r) && !!r.presetId?.startsWith('wall-open');
/** Bare posts: no sides, roof or doors. */
export const isOpenRack = (r: Built): boolean => r.postType === 'two-post' || isOpenWallFrame(r);
/** Screwed flat to a wall, so nobody can get at its rear. */
export const isShutBehind = (r: Built): boolean => isOnWall(r) && !isOpenWallFrame(r);

/** Whether there is a rear to look at: not behind a cabinet fixed to a wall, unless gear is there. */
export const showsRear = (r: Rack, devices: readonly Device[]): boolean =>
  !isShutBehind(r) || devices.some((d) => d.rackId === r.id && d.ru != null && d.side === 'rear');

/** How a rack is built, to go in front of `standing`. */
export function rackBuild(r: Built): string {
  if (isOnWall(r)) return isOpenWallFrame(r) ? 'Open frame' : 'Cabinet';
  return r.postType === 'two-post' ? 'Open rack' : 'Cabinet';
}
export const standing = (r: Built): string => (isOnWall(r) ? 'On the wall' : 'On the floor');

/** The mounting depth (mm) a wall cabinet of this height usually has. */
const usualDepth = (units: number): number => (units <= 6 ? 300 : units <= 12 ? 400 : units <= 15 ? 500 : 550);

/** What changes when a rack goes to another build, keeping its size where that makes sense there. */
export function rebuilt(rack: Rack, to: { wall: boolean; open: boolean }): Partial<Rack> {
  if (isOnWall(rack) === to.wall && isOpenRack(rack) === to.open) return {};
  if (to.wall) {
    return {
      postType: 'wall',
      presetId: to.open ? 'wall-open-12u' : `wall-${rack.ruHeight}u`,
      // Nothing as deep as a floor cabinet goes on a wall.
      depthMm: rack.depthMm && rack.depthMm <= 600 ? rack.depthMm : usualDepth(rack.ruHeight),
    };
  }
  const usual = rackPresetById(to.open ? 'open-42u' : 'std-42u')!;
  return {
    ...rackFieldsFromPreset(usual),
    ruHeight: rack.ruHeight,
    widthIn: rack.widthIn ?? 19,
    // An open two-post rack has no depth limit; one off a wall had a shallow one.
    depthMm: to.open || isOnWall(rack) ? undefined : rack.depthMm,
  };
}
