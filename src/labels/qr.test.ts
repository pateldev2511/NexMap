// Reference symbols: `qrencode -t ASCII -m 0 -l M`, which picks its own mask.
import { describe, expect, it } from 'vitest';
import { qrDataCodewords, qrEncode, qrFit, qrFormatBits, qrRuns, reedSolomon } from './qr';

const art = (text: string, mask?: number) => qrEncode(text, { mask })!.dark.map((r) => r.map((d) => (d ? '#' : '.')).join(''));
const masks = (text: string) => Array.from({ length: 8 }, (_, m) => art(text, m).join('\n'));

describe('QR encoder against known vectors', () => {
  it('HELLO WORLD at 1-M: the textbook data and check codewords', () => {
    const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
    expect(qrDataCodewords('HELLO WORLD', 1, 'M')).toEqual(data);
    expect(reedSolomon(data, 10)).toEqual([196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  });

  it('format bits match the published table', () => {
    expect(qrFormatBits('M', 0).toString(2).padStart(15, '0')).toBe('101010000010010');
    expect(qrFormatBits('M', 7).toString(2).padStart(15, '0')).toBe('100101010100000');
    expect(qrFormatBits('L', 4).toString(2).padStart(15, '0')).toBe('110011000101111');
  });

  it('a whole version 1 symbol is what libqrencode draws', () => {
    expect(masks('HELLO WORLD')).toContain(
      [
        '#######...#.#.#######',
        '#.....#.###...#.....#',
        '#.###.#...#.#.#.###.#',
        '#.###.#...#.#.#.###.#',
        '#.###.#.#.###.#.###.#',
        '#.....#..###..#.....#',
        '#######.#.#.#.#######',
        '.....................',
        '#.#.#.#..#..#...#..#.',
        '.####...#..#....#...#',
        '...#######.#..#.##...',
        '####.#.##..###.#.###.',
        '.#..####.#.#..###.#.#',
        '........#.#...#...#.#',
        '#######.....#..#.##..',
        '#.....#..##...##.#...',
        '#.###.#.##..#.#######',
        '#.###.#...##.#.#...#.',
        '#.###.#.####.###.#..#',
        '#.....#....###...#.##',
        '#######.##.#.###....#',
      ].join('\n'),
    );
  });

  it('a whole version 2 byte-mode symbol, a port path, is what libqrencode draws', () => {
    expect(masks('HQ/28/RK001/SW01/Gi1/0/13')).toContain(
      [
        '#######..####..##.#######',
        '#.....#.....#####.#.....#',
        '#.###.#.##....#.#.#.###.#',
        '#.###.#.#...###...#.###.#',
        '#.###.#.#.#.##....#.###.#',
        '#.....#.##..#..##.#.....#',
        '#######.#.#.#.#.#.#######',
        '........##....##.........',
        '#.#####....###.##.#####..',
        '###.##..###...#..#....#..',
        '#....###.##.#..#..#...#.#',
        '#.#..#.#.###..##..#..#.##',
        '....#####.#.##.##.###.#.#',
        '##..##.###...#...#...#.##',
        '#.....##.########.#######',
        '#...#..#####..#.###.##..#',
        '#.#...#.##.###.######.#..',
        '........###.#.#.#...###.#',
        '#######...#....##.#.##.##',
        '#.....#.#.###...#...##.##',
        '#.###.#.#.#..#.########..',
        '#.###.#.##.###..#.#...###',
        '#.###.#.##...###...#..#.#',
        '#.....#.....#.#..#..#...#',
        '#######.#.#..#...#.....##',
      ].join('\n'),
    );
  });
});

describe('fitting and drawing', () => {
  it('picks the smallest symbol, prefers level M, and refuses what will not fit', () => {
    expect(qrFit('HELLO WORLD')).toEqual({ version: 1, level: 'M', size: 21 });
    expect(qrFit('q'.repeat(213))).toEqual({ version: 10, level: 'M', size: 57 });
    expect(qrFit('q'.repeat(214))).toEqual({ version: 9, level: 'L', size: 53 });
    expect(qrFit('q'.repeat(272))).toBeNull();
    expect(qrEncode('')).toBeNull();
  });

  it('counts UTF-8 bytes, not letters', () => {
    expect(qrFit('é'.repeat(107))).toMatchObject({ level: 'L' }); // 214 bytes
  });

  it('runs cover exactly the dark modules', () => {
    const qr = qrEncode('SW01')!;
    const dark = qr.dark.flat().filter(Boolean).length;
    expect(qrRuns(qr).reduce((n, r) => n + r.w, 0)).toBe(dark);
  });
});
