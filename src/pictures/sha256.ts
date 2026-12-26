/** SHA-256 of bytes, as hex. The browser's own needs `https`, and a copy of NexMap may be served without. */
const K = new Uint32Array(64);
const START = new Uint32Array(8);
{
  // The constants are the first bits of the roots of the first primes.
  const frac = (x: number) => ((x - Math.floor(x)) * 0x100000000) | 0;
  let n = 0;
  for (let p = 2; n < 64; p++) {
    let prime = true;
    for (let i = 2; i * i <= p; i++) if (p % i === 0) prime = false;
    if (!prime) continue;
    if (n < 8) START[n] = frac(Math.sqrt(p));
    K[n++] = frac(Math.cbrt(p));
  }
}

export function sha256(bytes: Uint8Array): string {
  const h = START.slice();
  const w = new Uint32Array(64);
  const end = new Uint8Array(((bytes.length + 8) >> 6) * 64 + 64 - (bytes.length & ~63));
  end.set(bytes.subarray(bytes.length & ~63));
  end[bytes.length & 63] = 0x80;
  new DataView(end.buffer).setUint32(end.length - 8, Math.floor(bytes.length / 0x20000000));
  new DataView(end.buffer).setUint32(end.length - 4, bytes.length << 3);
  const block = (d: Uint8Array, at: number) => {
    for (let i = 0; i < 16; i++, at += 4) w[i] = (d[at]! << 24) | (d[at + 1]! << 16) | (d[at + 2]! << 8) | d[at + 3]!;
    for (let i = 16; i < 64; i++) {
      const [a, b] = [w[i - 15]!, w[i - 2]!];
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
      const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) | 0;
    }
    let [a, b, c, dd, e, f, g, hh] = h as unknown as [number, number, number, number, number, number, number, number];
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) + ((e & f) ^ (~e & g)) + K[i]! + w[i]!) | 0;
      const t2 = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      hh = g;
      g = f;
      f = e;
      e = (dd + t1) | 0;
      dd = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    [a, b, c, dd, e, f, g, hh].forEach((v, i) => (h[i] = h[i]! + v));
  };
  for (let at = 0; at + 64 <= bytes.length; at += 64) block(bytes, at);
  for (let at = 0; at < end.length; at += 64) block(end, at);
  return [...h].map((v) => v.toString(16).padStart(8, '0')).join('');
}
