/**
 * Read chosen entries of an untrusted ZIP under hard limits. The sizes written in a ZIP
 * are the attacker's claims, so nothing is allocated from them: each entry is inflated
 * in small steps and abandoned the moment it, or the archive as a whole, passes its
 * budget (a "zip bomb" costs one step, not gigabytes). Names are only ever compared,
 * never used as paths.
 */
import { Inflate } from 'fflate';

export interface ZipLimits {
  entries: number;
  /** Decompressed bytes of one entry, and of everything read. */
  entryBytes: number;
  totalBytes: number;
}

export class ZipError extends Error {}

interface Entry {
  method: number;
  flags: number;
  start: number;
  size: number;
}

const STEP = 16 * 1024;
const END = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

export interface ZipReader {
  names: string[];
  /** The entry's bytes, or null when there is no such entry. Throws ZipError past a limit. */
  read(name: string): Uint8Array | null;
}

export function openZip(data: Uint8Array, limits: ZipLimits): ZipReader {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const bad = () => new ZipError('The file is damaged or is not a ZIP archive.');
  const u16 = (o: number) => {
    if (o < 0 || o + 2 > data.length) throw bad();
    return view.getUint16(o, true);
  };
  const u32 = (o: number) => {
    if (o < 0 || o + 4 > data.length) throw bad();
    return view.getUint32(o, true);
  };

  // The directory's end record sits within the last 64 KB (it may carry a comment).
  let end = data.length - 22;
  const floor = Math.max(0, data.length - 65_557);
  while (end >= floor && view.getUint32(end, true) !== END) end--;
  if (end < floor) throw bad();
  const count = u16(end + 10);
  if (count > limits.entries) throw new ZipError('The file holds too many parts to be a drawing.');

  const entries = new Map<string, Entry>();
  const text = new TextDecoder();
  let at = u32(end + 16);
  for (let i = 0; i < count; i++) {
    if (u32(at) !== CENTRAL) throw bad();
    const nameLen = u16(at + 28);
    const name = text.decode(data.subarray(at + 46, at + 46 + nameLen)).replace(/\\/g, '/');
    // First one wins, so a second entry can't swap a part that was already looked at.
    if (!entries.has(name)) {
      entries.set(name, { flags: u16(at + 8), method: u16(at + 10), size: u32(at + 20), start: u32(at + 42) });
    }
    at += 46 + nameLen + u16(at + 30) + u16(at + 32);
  }

  let total = 0;
  const spend = (bytes: number, soFar: number) => {
    total += bytes;
    if (soFar > limits.entryBytes || total > limits.totalBytes) {
      throw new ZipError('The file unpacks to far more data than a drawing should, so it was not read.');
    }
  };

  return {
    names: [...entries.keys()],
    read(name) {
      const e = entries.get(name);
      if (!e) return null;
      if (e.flags & 1) throw new ZipError('The file is password-protected.');
      if (u32(e.start) !== LOCAL) throw bad();
      const from = e.start + 30 + u16(e.start + 26) + u16(e.start + 28);
      if (from + e.size > data.length) throw bad();
      const packed = data.subarray(from, from + e.size);
      if (e.method === 0) {
        spend(packed.length, packed.length);
        return packed.slice();
      }
      if (e.method !== 8) throw new ZipError('The file is packed in a way NexMap cannot read.');
      const chunks: Uint8Array[] = [];
      let size = 0;
      const inflate = new Inflate((chunk) => {
        size += chunk.length;
        spend(chunk.length, size);
        chunks.push(chunk);
      });
      try {
        for (let o = 0; o < packed.length; o += STEP) {
          inflate.push(packed.subarray(o, o + STEP), o + STEP >= packed.length);
        }
      } catch (err) {
        throw err instanceof ZipError ? err : bad();
      }
      const out = new Uint8Array(size);
      let o = 0;
      for (const c of chunks) {
        out.set(c, o);
        o += c.length;
      }
      return out;
    },
  };
}
