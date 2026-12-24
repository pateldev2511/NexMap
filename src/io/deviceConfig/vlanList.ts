/** VLAN lists such as "10,20-30", kept as ranges so "1-4094" stays one entry. */
import { isValidVlanId } from '@/rack/vlan';

/** Inclusive. */
export type VlanRange = readonly [number, number];

/** Sorted, merged ranges. */
export function mergeRanges(ranges: readonly VlanRange[]): VlanRange[] {
  const out: [number, number][] = [];
  for (const [lo, hi] of [...ranges].sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1];
    if (last && lo <= last[1] + 1) last[1] = Math.max(last[1], hi);
    else out.push([lo, hi]);
  }
  return out;
}

/** "10,20-30" */
export function formatRanges(ranges: readonly VlanRange[]): string {
  return ranges.map(([lo, hi]) => (lo === hi ? `${lo}` : `${lo}-${hi}`)).join(',');
}

export const inRanges = (ranges: readonly VlanRange[], id: number): boolean =>
  ranges.some(([lo, hi]) => id >= lo && id <= hi);

/** The single VLAN a list names, if it names exactly one. */
export function singleOf(ranges: readonly VlanRange[]): number | undefined {
  return ranges.length === 1 && ranges[0]![0] === ranges[0]![1] ? ranges[0]![0] : undefined;
}

export interface ParsedVlans {
  ranges: VlanRange[];
  /** False when some of the text couldn't be read as a VLAN. */
  complete: boolean;
}

/**
 * Read a link's free-text VLAN field: ids, ranges, "VLAN 10", or a VLAN's name when
 * `idByName` (lower-case keys) knows it. Anything else is reported, not guessed at.
 */
export function parseVlanList(text: unknown, idByName?: ReadonlyMap<string, number>): ParsedVlans {
  const ranges: VlanRange[] = [];
  let complete = true;
  const read = (token: string): boolean => {
    const m = /^(?:vlans?\s*)?(\d{1,4})(?:\s*-\s*(\d{1,4}))?$/i.exec(token);
    if (m) {
      const lo = Number(m[1]);
      const hi = m[2] === undefined ? lo : Number(m[2]);
      if (!isValidVlanId(lo) || !isValidVlanId(hi) || hi < lo) return false;
      ranges.push([lo, hi]);
      return true;
    }
    const named = idByName?.get(token.toLowerCase());
    if (named === undefined) return false;
    ranges.push([named, named]);
    return true;
  };
  const source = typeof text === 'string' ? text.slice(0, 2000) : '';
  for (const part of source.split(/[,;\r\n]+/).map((p) => p.trim())) {
    if (!part || read(part)) continue;
    for (const word of part.split(/\s+/)) if (!read(word)) complete = false;
  }
  return { ranges: mergeRanges(ranges), complete };
}
