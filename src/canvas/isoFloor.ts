/** The isometric floor's own scale: one 16px flat cell → a 32×16 diamond (true 2:1). */
import type { IsoTile } from './iso';
import { GRID_SIZE } from './viewport';

export const ISO_TILE: IsoTile = { w: 32, h: 16 };
export const ISO_A = ISO_TILE.w / (2 * GRID_SIZE);
export const ISO_B = ISO_TILE.h / (2 * GRID_SIZE);
/** Maps flat coordinates onto the floor. The projection is linear, so one matrix does it all. */
export const ISO_MATRIX = `matrix(${ISO_A} ${ISO_B} ${-ISO_A} ${ISO_B} 0 0)`;
