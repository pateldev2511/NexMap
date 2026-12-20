/**
 * Subnet calculator and VLSM planner (IPv4 only), the kind of tool phpIPAM, SolarWinds
 * IPAM and online subnet calculators provide.
 *
 * Pure and dependency-free: parsing and formatting come from ipcidr.ts / ipam.ts so there
 * is one definition of "valid CIDR". Every function returns null (or an "unplaced"
 * result) for invalid or IPv6 input and never throws.
 *
 * All address math is done on plain numbers in [0, 2^32] using arithmetic or `>>> 0`,
 * never on signed 32-bit bit-ops, so /0, /1, /31, /32 and 255.255.255.255 come out right.
 * Free space is computed with interval arithmetic and decomposed into maximal aligned
 * blocks, so there are no per-address loops and a /8 with hundreds of reservations is cheap.
 */
import { parseCidr } from './ipcidr';
import { intToIpv4, usableHostRange } from './ipam';

const ADDRESS_SPACE = 2 ** 32;

export interface SubnetInfo {
  /** Normalized to the network address ("10.0.0.37/24" becomes "10.0.0.0/24"). */
  cidr: string;
  network: string;
  /** Null for /31 and /32, which have no broadcast address (RFC 3021). */
  broadcast: string | null;
  netmask: string;
  wildcard: string;
  prefix: number;
  firstHost: string | null;
  lastHost: string | null;
  usableHosts: number;
  totalAddresses: number;
}

export interface VlsmRequest {
  name: string;
  hosts: number;
}

export interface VlsmAllocation {
  name: string;
  hosts: number;
  cidr: string;
  usableHosts: number;
  /** Usable hosts left over after the request is satisfied. */
  spare: number;
}

export interface VlsmPlan {
  allocations: VlsmAllocation[];
  unplaced: VlsmRequest[];
  /** Remaining free space as the minimal list of aligned CIDR blocks, ascending. */
  free: string[];
  usedAddresses: number;
  totalAddresses: number;
}

/** Half-open address interval [start, end); end may be 2^32. */
interface Interval {
  start: number;
  end: number;
}

function sizeOf(prefix: number): number {
  return 2 ** (32 - prefix);
}

/** Netmask for a prefix as an unsigned int; written so /0 never shifts by 32. */
function maskOf(prefix: number): number {
  return prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
}

function intervalOf(cidr: string): Interval | null {
  const p = parseCidr(cidr);
  if (!p) return null;
  return { start: p.network, end: p.network + sizeOf(p.prefix) };
}

/** Sort and merge overlapping or touching intervals. */
function mergeIntervals(list: Interval[]): Interval[] {
  const sorted = [...list].sort((a, b) => a.start - b.start);
  const out: Interval[] = [];
  for (const iv of sorted) {
    const last = out[out.length - 1];
    if (last && iv.start <= last.end) last.end = Math.max(last.end, iv.end);
    else out.push({ start: iv.start, end: iv.end });
  }
  return out;
}

/** Clip intervals to the parent and merge them; those entirely outside are dropped. */
function clipTo(parent: Interval, list: Interval[]): Interval[] {
  const clipped: Interval[] = [];
  for (const iv of list) {
    const start = Math.max(iv.start, parent.start);
    const end = Math.min(iv.end, parent.end);
    if (start < end) clipped.push({ start, end });
  }
  return mergeIntervals(clipped);
}

/** Parent minus sorted, merged, in-parent `used` intervals. */
function subtractIntervals(parent: Interval, used: Interval[]): Interval[] {
  const free: Interval[] = [];
  let cursor = parent.start;
  for (const iv of used) {
    if (iv.start > cursor) free.push({ start: cursor, end: iv.start });
    cursor = Math.max(cursor, iv.end);
  }
  if (cursor < parent.end) free.push({ start: cursor, end: parent.end });
  return free;
}

/** Decompose intervals into the fewest maximal aligned power-of-two CIDR blocks. */
function intervalsToCidrs(list: readonly Interval[]): string[] {
  const out: string[] = [];
  for (const iv of list) {
    let a = iv.start;
    while (a < iv.end) {
      // Largest power of two that a is aligned to (a === 0 aligns to anything).
      let block = a === 0 ? ADDRESS_SPACE : (a & -a) >>> 0;
      while (block > iv.end - a) block /= 2;
      out.push(`${intToIpv4(a)}/${32 - Math.log2(block)}`);
      a += block;
    }
  }
  return out;
}

/**
 * Everything a subnet calculator shows for a CIDR. Accepts the host-in-subnet form
 * ("10.0.0.37/24") and normalizes to the network address. /31 has 2 usable hosts and /32
 * has 1 (RFC 3021), both with no broadcast.
 */
export function subnetInfo(cidr: string): SubnetInfo | null {
  const p = parseCidr(cidr);
  const range = usableHostRange(cidr);
  if (!p || !range) return null;
  const total = sizeOf(p.prefix);
  const mask = maskOf(p.prefix);
  const hasBroadcast = p.prefix <= 30;
  return {
    cidr: `${intToIpv4(p.network)}/${p.prefix}`,
    network: intToIpv4(p.network),
    broadcast: hasBroadcast ? intToIpv4(p.network + total - 1) : null,
    netmask: intToIpv4(mask),
    wildcard: intToIpv4(~mask >>> 0),
    prefix: p.prefix,
    firstHost: range.count > 0 ? intToIpv4(range.firstInt) : null,
    lastHost: range.count > 0 ? intToIpv4(range.lastInt) : null,
    usableHosts: range.count,
    totalAddresses: total,
  };
}

/**
 * The longest prefix (smallest subnet) holding `hosts` usable addresses, with the network
 * and broadcast addresses reserved. Plain math, no gateway policy: 1 or 2 hosts both give
 * /30 (2 usable), because /31 and /32 have no network/broadcast to reserve and are chosen
 * explicitly, not sized for. Non-integers round up. Null for hosts < 1, NaN, or more than
 * a /0 can hold (2^32 - 2).
 */
export function prefixForHosts(hosts: number): number | null {
  if (!Number.isFinite(hosts) || hosts < 1) return null;
  const need = Math.max(2, Math.ceil(hosts));
  if (need > ADDRESS_SPACE - 2) return null;
  for (let prefix = 30; prefix >= 0; prefix--) {
    if (sizeOf(prefix) - 2 >= need) return prefix;
  }
  return null;
}

/**
 * Equal children of a subnet at a longer prefix, in address order. Same prefix returns
 * the (normalized) subnet itself. Null for a shorter or >32 prefix, invalid input, or
 * more than `limit` children (default 1024), so a careless /8 -> /32 can't hang the UI.
 */
export function splitSubnet(cidr: string, newPrefix: number, limit = 1024): string[] | null {
  const p = parseCidr(cidr);
  if (!p || !Number.isInteger(newPrefix) || newPrefix < p.prefix || newPrefix > 32) return null;
  const count = 2 ** (newPrefix - p.prefix);
  if (!(count <= limit)) return null;
  const step = sizeOf(newPrefix);
  const out: string[] = [];
  for (let i = 0; i < count; i++) out.push(`${intToIpv4(p.network + i * step)}/${newPrefix}`);
  return out;
}

/**
 * The remaining free space of `parent` as the minimal ascending list of aligned CIDR
 * blocks. `used` entries may overlap, repeat, or lie outside the parent; invalid entries
 * and the outside part are ignored. Null if the parent is invalid.
 */
export function freeBlocks(parent: string, used: readonly string[]): string[] | null {
  const par = intervalOf(parent);
  if (!par) return null;
  const usedIvs: Interval[] = [];
  for (const u of used) {
    const iv = intervalOf(u);
    if (iv) usedIvs.push(iv);
  }
  return intervalsToCidrs(subtractIntervals(par, clipTo(par, usedIvs)));
}

/**
 * Classic VLSM: biggest request first (input order breaks ties; allocations are listed in that placement order), each at the lowest
 * aligned free block that avoids `reserved` subnets and earlier allocations. Requests that
 * don't fit, or have hosts <= 0 / non-finite / too large, land in `unplaced` with input
 * order kept. Null only for an invalid parent.
 */
export function planVlsm(
  parent: string,
  requests: readonly VlsmRequest[],
  reserved: readonly string[] = [],
): VlsmPlan | null {
  const par = intervalOf(parent);
  if (!par) return null;
  const reservedIvs: Interval[] = [];
  for (const r of reserved) {
    const iv = intervalOf(r);
    if (iv) reservedIvs.push(iv);
  }
  let free = subtractIntervals(par, clipTo(par, reservedIvs));

  const sized: { req: VlsmRequest; index: number; prefix: number }[] = [];
  const unplacedIdx = new Set<number>();
  requests.forEach((req, index) => {
    const prefix = prefixForHosts(req.hosts);
    if (prefix === null) unplacedIdx.add(index);
    else sized.push({ req, index, prefix });
  });
  // Shortest prefix (largest block) first; Array.sort is stable, ties keep input order.
  sized.sort((a, b) => a.prefix - b.prefix);

  const placed: VlsmAllocation[] = [];
  for (const { req, index, prefix } of sized) {
    const size = sizeOf(prefix);
    let done = false;
    for (let i = 0; i < free.length && !done; i++) {
      const iv = free[i]!;
      const at = Math.ceil(iv.start / size) * size;
      if (at + size > iv.end) continue;
      const pieces: Interval[] = [];
      if (at > iv.start) pieces.push({ start: iv.start, end: at });
      if (at + size < iv.end) pieces.push({ start: at + size, end: iv.end });
      free = [...free.slice(0, i), ...pieces, ...free.slice(i + 1)];
      const usableHosts = size - 2;
      placed.push({
        name: req.name,
        hosts: req.hosts,
        cidr: `${intToIpv4(at)}/${prefix}`,
        usableHosts,
        spare: usableHosts - Math.ceil(req.hosts),
      });
      done = true;
    }
    if (!done) unplacedIdx.add(index);
  }

  const parentSize = par.end - par.start;
  const freeSize = free.reduce((sum, iv) => sum + (iv.end - iv.start), 0);
  return {
    allocations: placed,
    unplaced: [...unplacedIdx].sort((a, b) => a - b).map((i) => requests[i]!),
    free: intervalsToCidrs(free),
    usedAddresses: parentSize - freeSize,
    totalAddresses: parentSize,
  };
}

/**
 * The smallest single supernet containing every CIDR: the lowest network and the highest
 * last address share their top bits, and that common prefix is the answer. Null for an
 * empty list or any invalid entry.
 */
export function summarizeCidrs(cidrs: readonly string[]): string | null {
  if (cidrs.length === 0) return null;
  let low = ADDRESS_SPACE;
  let high = -1;
  for (const c of cidrs) {
    const iv = intervalOf(c);
    if (!iv) return null;
    low = Math.min(low, iv.start);
    high = Math.max(high, iv.end - 1);
  }
  const prefix = Math.clz32((low ^ high) >>> 0);
  return `${intToIpv4((low & maskOf(prefix)) >>> 0)}/${prefix}`;
}
