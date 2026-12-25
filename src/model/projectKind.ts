/**
 * What a project is: a network diagram, racks, or both. Worked out from its contents every
 * time and never stored in the file, so it can't disagree with them. Pure.
 *
 * Defensive about missing lists, because a draft can come from an older build.
 */
import { isParked } from './parked';
import type { NexMapDocument } from './types';

export type Designer = 'network' | 'rack';

export interface ProjectSides {
  /** There is something on the network diagram, or in the IP plan or rules that go with it. */
  network: boolean;
  /** There is a rack, or gear made for one. */
  rack: boolean;
}

/** The parts of a document that decide it. */
export type ProjectContents = Partial<
  Pick<
    NexMapDocument,
    'devices' | 'links' | 'objects' | 'subnets' | 'vlans' | 'racks' | 'rackCables' | 'invariants' | 'customRules'
  >
>;

const list = <T>(v: readonly T[] | undefined): readonly T[] => (Array.isArray(v) ? v : []);
const any = (v: readonly unknown[] | undefined) => list(v).length > 0;

export function projectSides(doc: ProjectContents): ProjectSides {
  return {
    network:
      list(doc.devices).some((d) => !isParked(d)) ||
      any(doc.links) ||
      list(doc.objects).some((o) => o.kind !== 'text' || !o.rackScope) ||
      any(doc.subnets) ||
      any(doc.vlans) ||
      any(doc.invariants) ||
      any(doc.customRules),
    rack: any(doc.racks) || any(doc.rackCables) || list(doc.devices).some(isParked),
  };
}

/**
 * The designer a project belongs in by its contents alone: racks when everything in it lives
 * in racks, else the network diagram. Null when it is empty and could be either.
 */
export function designerFor(doc: ProjectContents): Designer | null {
  const sides = projectSides(doc);
  if (!sides.network && !sides.rack) return null;
  if (!sides.network) return 'rack';
  const onCanvas =
    list(doc.devices).some((d) => !d.rackId && !isParked(d)) ||
    any(doc.links) ||
    list(doc.objects).some((o) => o.kind !== 'text' || !o.rackScope);
  return !onCanvas && any(doc.racks) ? 'rack' : 'network';
}

/**
 * The designer to open a project in: the one it was last used in, else the only one it has
 * something for, else the one already on screen, else what its contents suggest.
 */
export function openingDesigner(
  doc: ProjectContents,
  last: Designer | null,
  current: Designer | null,
): Designer {
  if (last) return last;
  const sides = projectSides(doc);
  if (sides.network !== sides.rack) return sides.rack ? 'rack' : 'network';
  return current ?? designerFor(doc) ?? 'network';
}
