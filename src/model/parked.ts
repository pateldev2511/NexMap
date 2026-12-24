/**
 * Gear made in the rack designer has a rack slot but no place on the network diagram yet. It
 * waits at PARKED, far off any drawing, until someone puts it on the diagram; nothing about
 * the diagram (its size, exports, minimap, Select all) may count it before then.
 */
import type { Device } from './types';

export const PARKED = -9999;

export const isParked = (d: Pick<Device, 'x' | 'y'>): boolean => d.x <= -9000 && d.y <= -9000;
