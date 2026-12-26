import { describe, expect, it } from 'vitest';
import { pngBytes } from '@/test/logos';
import { formatName, isLosslessWebp, isWhole, pictureHeader } from './header';

const read = (b: number[]) => pictureHeader(Uint8Array.from(b));
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

describe('pictureHeader', () => {
  it('PNG, with an animated one told apart', () => {
    expect(read(pngBytes(300, 200))).toEqual({ type: 'png', width: 300, height: 200, animated: false });
    expect(read(pngBytes(300, 200, [['acTL', [0, 0, 0, 2, 0, 0, 0, 0]]]))!.animated).toBe(true);
  });
  it('JPEG, past other segments', () => {
    expect(read([0xff, 0xd8, 0xff, 0xe1, 0, 6, 1, 2, 3, 4, 0xff, 0xc2, 0, 17, 8, 1, 0, 2, 0, 3, 0, 0])).toMatchObject({ type: 'jpeg', width: 512, height: 256 });
  });
  it('WebP in its three forms', () => {
    const riff = (kind: string, rest: number[]) => [...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP'), ...ascii(kind), 0, 0, 0, 0, ...rest, ...new Array<number>(12).fill(0)];
    expect(read(riff('VP8X', [2, 0, 0, 0, 99, 0, 0, 49, 0, 0]))).toEqual({ type: 'webp', width: 100, height: 50, animated: true });
    expect(read(riff('VP8 ', [0, 0, 0, 0x9d, 1, 0x2a, 100, 0, 50, 0]))).toMatchObject({ width: 100, height: 50 });
    expect(read(riff('VP8L', [0x2f, 99, 0x40, 0x0c, 0]))).toMatchObject({ width: 100, height: 50 });
  });
  it('tells a cut-off file from a whole one', () => {
    const whole = (b: number[]) => isWhole(Uint8Array.from(b), read(b)!);
    expect(whole([...pngBytes(3, 3), 0, 0, 0, 0, ...ascii('IEND'), 0, 0, 0, 0])).toBe(true);
    expect(whole(pngBytes(3, 3))).toBe(false);
    const jpeg = [0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 1, 0, 2, 0, 3, 0, 0];
    expect([whole(jpeg), whole([...jpeg, 0xff, 0xd9])]).toEqual([false, true]);
  });
  it('names what it is not', () => {
    const name = (t: string) => formatName(Uint8Array.from(ascii(t)));
    expect(['GIF89a', '\0\0\0 ftypheic', '\0\0\0 ftypavif', '%PDF-1.7', 'PK\u0003\u0004', 'hello'].map(name)).toEqual([
      'a GIF picture', 'a HEIC picture', 'an AVIF picture', 'a PDF', 'a ZIP or Office file', null,
    ]);
  });
  it('tells a WebP without loss from one with', () => {
    const riff = (kind: string) => Uint8Array.from([...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP'), ...ascii('ICCP'), 3, 0, 0, 0, 1, 2, 3, 0, ...ascii(kind), 0, 0, 0, 0]);
    expect([isLosslessWebp(riff('VP8L')), isLosslessWebp(riff('VP8 ')), isLosslessWebp(riff('ALPH')), isLosslessWebp(Uint8Array.from(pngBytes(1, 1)))]).toEqual([true, false, false, false]);
  });
  it('anything else is null, however it is cut off', () => {
    for (const b of [[], [0x89], ascii('<svg/>'), ascii('GIF89a'), pngBytes(0, 5), [0xff, 0xd8, 0xff], [0xff, 0xd8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]]) expect(read(b)).toBeNull();
    const all = pngBytes(3, 3);
    for (let n = 0; n < all.length; n++) expect(() => read(all.slice(0, n))).not.toThrow();
  });
});
