import { describe, expect, it } from 'vitest';
import { LINE_TOLERANCE, MAX_PUSH, followBends, tidyPositions, type TidyBox, type TidyItem } from './tidy';

const item = (id: string, x: number, y: number, over: Partial<TidyItem> = {}): TidyItem => ({ id, x, y, width: 56, height: 40, ...over });
const after = (items: TidyItem[], zones: TidyBox[] = []) => {
  const pos = tidyPositions(items, zones);
  return items.map((i) => ({ ...i, ...(pos.get(i.id) ?? {}), covers: i.covers && { ...i.covers, x: i.covers.x + (pos.get(i.id)?.x ?? i.x) - i.x, y: i.covers.y + (pos.get(i.id)?.y ?? i.y) - i.y } }));
};
const area = (a: TidyBox, b: TidyBox) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
const covered = (items: TidyItem[]) =>
  items.reduce((s, a, i) => s + items.slice(i + 1).reduce((t, b) => t + area(a.covers ?? a, b.covers ?? b), 0), 0);

function random(seed: number) {
  let a = seed;
  return () => {
    a = (a * 1664525 + 1013904223) >>> 0;
    return a / 4294967296;
  };
}
/** A drawing the way people leave one: rows and columns, a few pixels off, some free-standing. */
function drawing(seed: number, count = 40): TidyItem[] {
  const r = random(seed);
  return Array.from({ length: count }, (_, i) => {
    const loose = r() < 0.2;
    const x = loose ? r() * 1200 : (i % 8) * 160 + (r() - 0.5) * 16;
    const y = loose ? r() * 900 : Math.floor(i / 8) * 170 + (r() - 0.5) * 16;
    return item(`d${i}`, Math.round(x), Math.round(y), { fixed: r() < 0.08, covers: { x: Math.round(x) - 12, y: Math.round(y) - 44, width: 80, height: 90 } });
  });
}

describe('tidyPositions', () => {
  it('puts a nearly straight row and column exactly straight', () => {
    const row = after([item('a', 0, 100), item('b', 200, 107), item('c', 500, 100)]);
    expect(row.map((i) => i.y)).toEqual([100, 100, 100]);
    const col = after([item('a', 100, 0), item('b', 94, 200), item('c', 100, 500)]);
    expect(col.map((i) => i.x)).toEqual([100, 100, 100]);
  });

  it('lines up centres, so devices of different sizes read as one row', () => {
    const [a, b] = after([item('a', 0, 100), item('b', 200, 95, { height: 60 })]);
    expect(a!.y + 20).toBe(b!.y + 30);
  });

  it('evens almost-equal gaps, and leaves deliberate ones', () => {
    expect(after([item('a', 0, 0), item('b', 190, 0), item('c', 400, 0)]).map((i) => i.x)).toEqual([0, 200, 400]);
    expect(after([item('a', 0, 0), item('b', 100, 0), item('c', 400, 0)]).map((i) => i.x)).toEqual([0, 100, 400]);
  });

  it('keeps a device under the one it sits below, rather than evening its row', () => {
    const got = after([item('top', 190, 0), item('a', 0, 200), item('b', 190, 200), item('c', 400, 200)]);
    expect(got.find((i) => i.id === 'b')!.x).toBe(190);
  });

  it('moves overlapping names just clear of each other', () => {
    const wide = (id: string, x: number) => item(id, x, 0, { covers: { x: x - 40, y: -44, width: 136, height: 84 } });
    const got = after([wide('a', 0), wide('b', 100)]);
    expect(covered(got)).toBe(0);
    expect(got[0]!.x).toBeLessThan(got[1]!.x);
  });

  it('of two in each other\'s way, the one in a column keeps it', () => {
    const got = after([item('core', 300, 0), item('under', 300, 300), item('beside', 340, 304)]);
    expect(got[1]!.x).toBe(300);
    expect(got[2]!.x).toBeGreaterThanOrEqual(356);
  });

  it('leaves a tidy drawing, an empty one and a lone device alone', () => {
    const grid = Array.from({ length: 12 }, (_, i) => item(`${i}`, (i % 4) * 200, Math.floor(i / 4) * 180));
    expect(tidyPositions(grid).size).toBe(0);
    expect(tidyPositions([]).size).toBe(0);
    expect(tidyPositions([item('a', 3, 7)]).size).toBe(0);
  });

  it('never moves a fixed device, and lines the others up with it', () => {
    const pos = tidyPositions([item('a', 0, 100), item('b', 200, 100), item('lock', 400, 110, { fixed: true })]);
    expect(pos.has('lock')).toBe(false);
    expect([pos.get('a')!.y, pos.get('b')!.y]).toEqual([110, 110]);
  });

  it('nobody leaves or enters a zone', () => {
    const zone = { x: 0, y: 0, width: 300, height: 124 };
    const got = after([item('in', 100, 100), item('out', 400, 112), item('out2', 600, 112)], [zone]);
    expect(got.map((i) => i.y + 20 <= 124 && i.x < 300)).toEqual([true, false, false]);
    expect(new Set(got.map((i) => i.y)).size).toBe(1); // the others came to it instead
  });

  it('on any drawing: small moves, same order, no new overlaps, and once is enough', () => {
    for (let seed = 1; seed <= 400; seed++) {
      const items = drawing(seed);
      const got = after(items);
      expect(covered(got), `overlap, seed ${seed}`).toBeLessThanOrEqual(covered(items));
      expect(tidyPositions(got).size, `again, seed ${seed}`).toBe(0);
      items.forEach((a, i) => {
        if (a.fixed) expect([got[i]!.x, got[i]!.y]).toEqual([a.x, a.y]);
        expect(Math.max(Math.abs(got[i]!.x - a.x), Math.abs(got[i]!.y - a.y))).toBeLessThanOrEqual(MAX_PUSH * 2);
        items.forEach((b, j) => {
          if (area(a.covers!, b.covers!) > 0) return; // lying on each other: either may give way
          // Clearly left of (or above) something in the same row (column) stays so.
          if (Math.abs(a.y - b.y) <= LINE_TOLERANCE && b.x - a.x > LINE_TOLERANCE) expect(got[j]!.x, `seed ${seed}`).toBeGreaterThan(got[i]!.x);
          if (Math.abs(a.x - b.x) <= LINE_TOLERANCE && b.y - a.y > LINE_TOLERANCE) expect(got[j]!.y, `seed ${seed}`).toBeGreaterThan(got[i]!.y);
        });
      });
    }
  });

  it('is quick on a big design', () => {
    const items = drawing(7, 600).map((i, n) => ({ ...i, x: i.x + (n % 5) * 1500 }));
    const t = performance.now();
    tidyPositions(items);
    expect(performance.now() - t).toBeLessThan(1500);
  });
});

describe('followBends', () => {
  it('keeps a leg in line with its device, and leaves other bends', () => {
    const ends = [
      { from: { x: 100, y: 100 }, to: { x: 100, y: 108 } },
      { from: { x: 500, y: 400 }, to: { x: 496, y: 400 } },
    ];
    expect(followBends([{ x: 300, y: 102 }, { x: 300, y: 250 }, { x: 499, y: 250 }], ends)).toEqual([
      { x: 300, y: 108 },
      { x: 300, y: 250 },
      { x: 496, y: 250 },
    ]);
  });
});
