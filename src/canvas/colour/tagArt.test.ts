import { describe, expect, it } from 'vitest';
import { chips, stripes } from './tagArt';
import type { GroupMark, GroupTag } from '@/model/colourBy';

const mark = (i: number, line = 0): GroupMark => ({ key: `k${i}`, hue: i % 6, line, text: `${i * 10}` });
const tag = (...marks: GroupMark[]): GroupTag => ({ id: 't', marks, names: '' });

describe('stripes', () => {
  it('draws one group in its own line style', () => {
    expect(stripes([mark(1)])).toEqual([{ hue: 1 }]);
    expect(stripes([mark(1, 1)])[0]!.dash).toBeTruthy();
    expect(stripes([])).toEqual([]);
  });
  it('fits whole repeats around a closed outline, and never a zero-length dash', () => {
    const s = stripes([mark(1), mark(2), mark(3)], 300);
    const [on, off] = s[0]!.dash!.split(' ').map(Number) as [number, number];
    const repeats = 300 / (on + off);
    expect(repeats).toBeCloseTo(Math.round(repeats), 1);
    expect(s.map((x) => x.hue)).toEqual([1, 2, 3]);
    expect(Number(stripes([mark(1), mark(2)])[0]!.dash!.split(' ')[0])).toBeGreaterThan(5);
  });
});

describe('chips', () => {
  it('counts what does not fit instead of dropping it', () => {
    expect(chips(tag(...[1, 2, 3, 4, 5].map((i) => mark(i))), 0, 0).map((c) => c.text)).toEqual(['10', '20', '+3']);
    expect(chips(tag(mark(1), mark(2), mark(3)), 0, 0)).toHaveLength(3);
  });
  it('stacks long labels and centres each row', () => {
    const c = chips(tag({ ...mark(1), text: '10.0.10.0/24' }, { ...mark(2), text: '10.0.20.0/24' }), 100, 0);
    expect(c[1]!.y).toBeGreaterThan(c[0]!.y);
    expect(c[0]!.x + c[0]!.w / 2).toBeCloseTo(100);
  });
});
