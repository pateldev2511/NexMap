import type { RackCableEnd } from '@/model/types';

/**
 * The rack toolbar's actions, offered in the command palette (which App owns). The palette
 * asks; the mounted designer, which owns the state behind each button, answers.
 */
const ACTIONS = [
  ['add-rack', 'Add a rack', 'Rack'],
  ['new-area', 'New room for racks…', 'Rack'],
  ['rooms', 'All rooms: racks, space, power and weight', 'Rack'],
  ['rename-room', 'Rename this room', 'Rack'],
  ['duplicate-room', 'Duplicate this room', 'Rack'],
  ['merge-room', 'Merge this room into another…', 'Rack'],
  ['delete-room', 'Delete this room…', 'Rack'],
  ['move-racks', 'Move racks to a room…', 'Rack'],
  ['copy-racks', 'Copy racks', 'Rack'],
  ['paste-racks', 'Paste racks into this room', 'Rack'],
  ['all-areas', 'Show all rooms', 'View'],
  ['templates', 'Insert a rack template…', 'Rack'],
  ['parts-list', 'Paste a parts list into the rack…', 'Rack'],
  ['clone', 'Clone this rack', 'Rack'],
  ['connect', 'Connect ports…', 'Rack'],
  ['cable-tool', 'Cable tool', 'Rack'],
  ['ports', 'Ports and parts of the selected device…', 'Rack'],
  ['put-cables-right', 'Put cables right that need something in between…', 'Rack'],
  ['by-kind', 'Colour cables by their kind, or by their own colour', 'View'],
  ['find', 'Find a device in the racks', 'Rack'],
  ['export', 'Export handoff (install packet, cable schedule, BOM, rack elevation)…', 'File'],
  ['view-row', 'Rack row view', 'View'],
  ['view-single', 'Single rack view', 'View'],
  ['view-3d', '3D rack view', 'View'],
  ['flip-face', 'Show the other face of the rack (front / rear)', 'View'],
  ['toggle-names', 'Show or hide device names on the rack', 'View'],
  ['annotate', 'Annotate all devices in the rack', 'Rack'],
  ['title-block', 'Add a title block to the rack', 'Rack'],
  ['legend', 'Add a cable legend to the rack', 'Rack'],
] as const;

/** The ones that make sense without a rack. */
const BEFORE: ReadonlySet<string> = new Set(['add-rack', 'new-area', 'rooms', 'rename-room', 'duplicate-room', 'merge-room', 'delete-room']);

export type RackAction = (typeof ACTIONS)[number][0];

type Listener = (action: RackAction) => void;
const listeners = new Set<Listener>();

/** The palette's entries. Without a rack yet, only the ones that make one. */
export function rackPaletteCommands(hasRacks: boolean) {
  return ACTIONS.filter(([id]) => hasRacks || BEFORE.has(id)).map(([id, label, group]) => ({
    id: `rack-${id}`,
    label,
    group,
    // What NexMap called a room before.
    ...(/room/.test(label) ? { also: 'area' } : {}),
    ...(id === 'cable-tool' ? { hint: 'C' } : {}),
    run: () => runRackAction(id),
  }));
}

/** Ask the open Rack Designer to do one of these. */
export function runRackAction(action: RackAction): void {
  listeners.forEach((l) => l(action));
}

export function onRackAction(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

type Joins = (a: RackCableEnd, b: RackCableEnd) => void;
let joins: Joins | null = null;

/** Join two ports as if the cable was drawn by hand, with the question what goes in between. For the tour. */
export const joinPorts: Joins = (a, b) => joins?.(a, b);

export function onJoinPorts(listener: Joins): () => void {
  joins = listener;
  return () => {
    if (joins === listener) joins = null;
  };
}
