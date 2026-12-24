/**
 * A small QR Code encoder (ISO/IEC 18004, model 2) for printed labels. Pure, no dependency.
 *
 * Covers what a label needs and no more: versions 1-10, error correction M (falling back to
 * L when M doesn't fit), and alphanumeric or byte (UTF-8) data. Text longer than version 10
 * holds returns null: a denser symbol wouldn't scan at label size anyway.
 */

export interface QrCode {
  /** Modules per side, without the quiet zone. */
  size: number;
  /** `dark[y][x]`. */
  dark: boolean[][];
  version: number;
  level: QrLevel;
}
export type QrLevel = 'L' | 'M';

export const QR_MAX_VERSION = 10;
/** Blank modules a scanner needs on every side. */
export const QR_QUIET = 4;

/** Per version (index 0 = version 1). */
const TOTAL_CODEWORDS = [26, 44, 70, 100, 134, 172, 196, 242, 292, 346];
const EC_PER_BLOCK: Record<QrLevel, number[]> = {
  L: [7, 10, 15, 20, 26, 18, 20, 24, 30, 18],
  M: [10, 16, 26, 18, 24, 16, 18, 22, 22, 26],
};
const BLOCKS: Record<QrLevel, number[]> = {
  L: [1, 1, 1, 1, 1, 2, 2, 2, 2, 4],
  M: [1, 1, 1, 2, 2, 4, 4, 4, 5, 5],
};
const ALIGNMENT = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const LEVEL_BITS: Record<QrLevel, number> = { L: 1, M: 0 };
const ALNUM = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';

const dataCodewords = (version: number, level: QrLevel) =>
  TOTAL_CODEWORDS[version - 1]! - EC_PER_BLOCK[level][version - 1]! * BLOCKS[level][version - 1]!;

const isAlnum = (text: string) => [...text].every((c) => ALNUM.includes(c));

/** Bits the header and the data take at `version`. */
function bitLength(chars: number, bytes: number, alnum: boolean, version: number): number {
  return alnum
    ? 4 + (version < 10 ? 9 : 11) + Math.floor(chars / 2) * 11 + (chars % 2) * 6
    : 4 + (version < 10 ? 8 : 16) + bytes * 8;
}

/** The smallest symbol that holds `text`, without drawing it; null when none does. */
export function qrFit(text: string): { version: number; level: QrLevel; size: number } | null {
  if (!text) return null;
  const alnum = isAlnum(text);
  const bytes = alnum ? 0 : new TextEncoder().encode(text).length;
  for (const level of ['M', 'L'] as const) {
    for (let v = 1; v <= QR_MAX_VERSION; v++) {
      if (bitLength(text.length, bytes, alnum, v) <= dataCodewords(v, level) * 8) {
        return { version: v, level, size: 17 + 4 * v };
      }
    }
  }
  return null;
}

/* ── data and error correction ───────────────────────────────────────────── */

/** The padded data codewords of `text` (exported for the known-vector tests). */
export function qrDataCodewords(text: string, version: number, level: QrLevel): number[] {
  const bits: number[] = [];
  const push = (value: number, n: number) => {
    for (let i = n - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  if (isAlnum(text)) {
    push(0b0010, 4);
    push(text.length, version < 10 ? 9 : 11);
    for (let i = 0; i + 1 < text.length; i += 2) push(ALNUM.indexOf(text[i]!) * 45 + ALNUM.indexOf(text[i + 1]!), 11);
    if (text.length % 2) push(ALNUM.indexOf(text[text.length - 1]!), 6);
  } else {
    const bytes = new TextEncoder().encode(text);
    push(0b0100, 4);
    push(bytes.length, version < 10 ? 8 : 16);
    for (const b of bytes) push(b, 8);
  }
  const capacity = dataCodewords(version, level) * 8;
  push(0, Math.min(4, capacity - bits.length));
  while (bits.length % 8) bits.push(0);
  const out: number[] = [];
  for (let i = 0; i < bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; out.length < capacity / 8; pad ^= 0xec ^ 0x11) out.push(pad);
  return out;
}

/** GF(256) product, reduced by x^8 + x^4 + x^3 + x^2 + 1. */
function gfMul(a: number, b: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((b >>> i) & 1) * a;
  }
  return z;
}

/** Reed-Solomon remainder of `data` for `n` check codewords (exported for tests). */
export function reedSolomon(data: readonly number[], n: number): number[] {
  // Generator polynomial: the product of (x - 2^i), highest power implied.
  const gen: number[] = Array.from({ length: n }, (_, i) => (i === n - 1 ? 1 : 0));
  let root = 1;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) gen[j] = gfMul(gen[j]!, root) ^ (gen[j + 1] ?? 0);
    root = gfMul(root, 2);
  }
  const rem = new Array<number>(n).fill(0);
  for (const b of data) {
    const factor = b ^ rem.shift()!;
    rem.push(0);
    for (let j = 0; j < n; j++) rem[j]! ^= gfMul(gen[j]!, factor);
  }
  return rem;
}

/** Split into blocks, add check codewords, and interleave as the symbol stores them. */
function interleave(data: readonly number[], version: number, level: QrLevel): number[] {
  const blocks = BLOCKS[level][version - 1]!;
  const ec = EC_PER_BLOCK[level][version - 1]!;
  const shortLen = Math.floor(data.length / blocks);
  const longBlocks = data.length % blocks;
  const parts: { d: number[]; e: number[] }[] = [];
  let at = 0;
  for (let b = 0; b < blocks; b++) {
    const len = shortLen + (b >= blocks - longBlocks ? 1 : 0);
    const d = data.slice(at, at + len);
    at += len;
    parts.push({ d, e: reedSolomon(d, ec) });
  }
  const out: number[] = [];
  for (let i = 0; i <= shortLen; i++) for (const p of parts) if (i < p.d.length) out.push(p.d[i]!);
  for (let i = 0; i < ec; i++) for (const p of parts) out.push(p.e[i]!);
  return out;
}

/* ── drawing ─────────────────────────────────────────────────────────────── */

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** The 15 format bits, most significant first (exported for tests). */
export function qrFormatBits(level: QrLevel, mask: number): number {
  const data = (LEVEL_BITS[level] << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}

/** The finder-like run 1:1:3:1:1 with four light modules on one side. */
const FINDER_A = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
const FINDER_B = [...FINDER_A].reverse();

/** The standard's four mask penalties: the lowest total scans best. */
function penalty(m: Uint8Array[], size: number): number {
  let score = 0;
  let dark = 0;
  for (const byRow of [true, false]) {
    const at = (i: number, j: number) => (byRow ? m[i]![j]! : m[j]![i]!);
    for (let i = 0; i < size; i++) {
      let run = 1;
      for (let j = 1; j <= size; j++) {
        if (j < size && at(i, j) === at(i, j - 1)) run++;
        else {
          if (run >= 5) score += run - 2;
          run = 1;
        }
      }
      for (let j = 0; j + 11 <= size; j++) {
        let a = true;
        let b = true;
        for (let k = 0; k < 11 && (a || b); k++) {
          const v = at(i, j + k);
          if (v !== FINDER_A[k]) a = false;
          if (v !== FINDER_B[k]) b = false;
        }
        if (a || b) score += 40;
      }
    }
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = m[y]![x]!;
      dark += v;
      if (x + 1 < size && y + 1 < size && v === m[y]![x + 1] && v === m[y + 1]![x] && v === m[y + 1]![x + 1]) score += 3;
    }
  }
  const pct = (dark * 100) / (size * size);
  return score + Math.floor(Math.abs(pct - 50) / 5) * 10;
}

/** Encode `text`. `force` pins a mask, so a test can compare with a reference symbol. */
export function qrEncode(text: string, force: { mask?: number } = {}): QrCode | null {
  const fit = qrFit(text);
  if (!fit) return null;
  const { version, level, size } = fit;
  const base = Array.from({ length: size }, () => new Uint8Array(size));
  const fixed = Array.from({ length: size }, () => new Uint8Array(size));
  const set = (x: number, y: number, on: boolean) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    base[y]![x] = on ? 1 : 0;
    fixed[y]![x] = 1;
  };

  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]] as const) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const r = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, r !== 2 && r !== 4);
      }
    }
  }
  const align = ALIGNMENT[version - 1]!;
  const last = align.length - 1;
  align.forEach((cy, i) =>
    align.forEach((cx, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }),
  );
  const drawFormat = (put: (x: number, y: number, on: boolean) => void, mask: number) => {
    const bits = qrFormatBits(level, mask);
    const bit = (i: number) => ((bits >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) put(8, i, bit(i));
    put(8, 7, bit(6));
    put(8, 8, bit(7));
    put(7, 8, bit(8));
    for (let i = 9; i < 15; i++) put(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) put(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) put(8, size - 15 + i, bit(i));
    put(8, size - 8, true);
  };
  drawFormat(set, 0); // reserves the cells; the chosen mask's bits go in below
  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const on = ((bits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      set(a, b, on);
      set(b, a, on);
    }
  }

  const code = interleave(qrDataCodewords(text, version, level), version, level);
  let n = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5; // the vertical timing column
    for (let v = 0; v < size; v++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const y = ((right + 1) & 2) === 0 ? size - 1 - v : v;
        if (fixed[y]![x]) continue;
        if (n < code.length * 8) base[y]![x] = (code[n >>> 3]! >>> (7 - (n & 7))) & 1;
        n++;
      }
    }
  }

  let best: Uint8Array[] | null = null;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    if (force.mask != null && force.mask !== mask) continue;
    const m = base.map((row, y) => row.map((v, x) => (fixed[y]![x] ? v : v ^ (MASKS[mask]!(x, y) ? 1 : 0))));
    drawFormat((x, y, on) => (m[y]![x] = on ? 1 : 0), mask);
    const score = penalty(m, size);
    if (score < bestScore) {
      best = m;
      bestScore = score;
    }
  }
  return { size, version, level, dark: best!.map((row) => Array.from(row, (v) => v === 1)) };
}

/** The dark modules as horizontal runs: far fewer shapes to draw than one per module. */
export function qrRuns(qr: QrCode): { x: number; y: number; w: number }[] {
  const out: { x: number; y: number; w: number }[] = [];
  qr.dark.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (!row[x]) continue;
      const from = x;
      while (row[x + 1]) x++;
      out.push({ x: from, y, w: x - from + 1 });
    }
  });
  return out;
}
