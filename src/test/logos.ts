/** Pictures for tests of the logo: headers that are real, pixels that aren't there. */
import { sha256 } from '@/pictures/sha256';
import type { EdgeColour } from '@/pictures/pixels';
import type { PictureAsset as LogoPicture } from '@/pictures/stored';

/** Named by its content like a real one, but with a number, so that two of one size differ. */
let made = 0;
const newLogoPicture = (p: Omit<LogoPicture, 'id' | 'kind'>): LogoPicture => ({ id: `picture-${sha256(new TextEncoder().encode(p.href + JSON.stringify(p.edge) + made++)).slice(0, 40)}`, kind: 'picture', ...p });

const b64 = (bytes: number[]) => btoa(String.fromCharCode(...bytes));
const be32 = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

export function pngBytes(w: number, h: number, chunks: [string, number[]][] = []): number[] {
  const chunk = (kind: string, data: number[]) => [...be32(data.length), ...[...kind].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
  return [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk('IHDR', [...be32(w), ...be32(h), 8, 6, 0, 0, 0]), ...chunks.flatMap(([k, d]) => chunk(k, d)), ...chunk('IDAT', [])];
}
export const pngHref = (w: number, h: number) => `data:image/png;base64,${b64(pngBytes(w, h))}`;

export const BLACK: EdgeColour[] = [{ color: '#000000', share: 1 }];
export const WHITE: EdgeColour[] = [{ color: '#ffffff', share: 1 }];
export const picture = (edge: EdgeColour[] = BLACK, w = 400, h = 100): LogoPicture => newLogoPicture({ href: pngHref(w, h), width: w, height: h, edge });
/** As large as a stored picture may be. */
export function heavyPicture(bytes: number, seed = 65): LogoPicture {
  const head = b64(pngBytes(2048, 2048)).replace(/=+$/, '');
  const size = Math.floor((bytes * 4) / 3 / 4) * 4;
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let x = seed;
  const body = Array.from({ length: size - head.length }, () => letters[(x = (x * 1103515245 + 12345) % 2147483648) >> 25]).join('');
  return newLogoPicture({ href: `data:image/png;base64,${head}${body}`, width: 2048, height: 2048, edge: BLACK });
}
