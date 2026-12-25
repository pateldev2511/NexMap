/**
 * What the Rack Designer notes about a room, in the free fields (`extra`) of its place: its
 * colour, that it belongs among the racks, and where it stands while no rack is in it. Text
 * from a file is not trusted: anything unexpected reads as not there.
 */
import type { Location } from '@/model/types';

export interface RoomMarks {
  /** #rrggbb. */
  color?: string;
  /** Made here, or has held racks: it stays among them when it is empty. */
  kept?: boolean;
  /** Which room of the row it is while it is empty, from 0. */
  at?: number;
}

const KEYS = { color: 'roomColor', kept: 'rackRoom', at: 'rackRoomAt' } as const;

/** Colours to tell rooms apart: all of them show on a light and on a dark wall. */
export const ROOM_COLORS: readonly (readonly [hex: string, name: string])[] = [
  ['#2563eb', 'Blue'], ['#0891b2', 'Teal'], ['#16a34a', 'Green'], ['#ca8a04', 'Yellow'],
  ['#ea580c', 'Orange'], ['#dc2626', 'Red'], ['#c026d3', 'Pink'], ['#7c3aed', 'Purple'],
];

export function roomMarks(place: Pick<Location, 'extra'>): RoomMarks {
  const x = place.extra ?? {};
  const [color, at] = [x[KEYS.color], x[KEYS.at]];
  return {
    ...(typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? { color } : {}),
    ...(x[KEYS.kept] === true ? { kept: true } : {}),
    ...(typeof at === 'number' && Number.isInteger(at) && at >= 0 ? { at } : {}),
  };
}

/** The place's `extra` with these marks changed; one that is undefined goes. */
export function withMarks(extra: Location['extra'], marks: RoomMarks): Location['extra'] {
  const next: Record<string, unknown> = { ...extra };
  for (const key of Object.keys(marks) as (keyof RoomMarks)[]) {
    if (marks[key] === undefined) delete next[KEYS[key]];
    else next[KEYS[key]] = marks[key];
  }
  return Object.keys(next).length > 0 ? next : undefined;
}
