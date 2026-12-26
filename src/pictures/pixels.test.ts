import { describe, expect, it } from 'vitest';
import { contentBox, edgeColours, type Pixels } from './pixels';

type Rgba = [number, number, number, number];
function canvas(width: number, height: number, at: (x: number, y: number) => Rgba): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(at(x, y), (y * width + x) * 4);
  return { data, width, height };
}
const CLEAR: Rgba = [0, 0, 0, 0];
const WHITE: Rgba = [255, 255, 255, 255];
const RED: Rgba = [200, 0, 0, 255];
const inside = (x: number, y: number, x0: number, y0: number, x1: number, y1: number) => x >= x0 && x <= x1 && y >= y0 && y <= y1;

describe('contentBox', () => {
  it('cuts see-through margins off to the pixel', () => {
    expect(contentBox(canvas(40, 30, (x, y) => (inside(x, y, 5, 7, 20, 12) ? RED : CLEAR)))).toEqual({ x: 5, y: 7, w: 16, h: 6 });
  });
  it('leaves a little of a plain background', () => {
    const uneven = (x: number): Rgba => [255 - (x % 5), 255, 255, 255];
    expect(contentBox(canvas(100, 100, (x, y) => (inside(x, y, 40, 40, 59, 49) ? RED : uneven(x))))).toEqual({ x: 38, y: 38, w: 24, h: 14 });
  });
  it('leaves a photograph whole, and finds nothing in an empty picture', () => {
    expect(contentBox(canvas(20, 10, (x) => [x * 12, 0, 0, 255]))).toEqual({ x: 0, y: 0, w: 20, h: 10 });
    expect(contentBox(canvas(9, 9, () => CLEAR))).toBeNull();
    expect(contentBox(canvas(9, 9, () => WHITE))).toBeNull();
  });
});

describe('edgeColours', () => {
  it('sees the outline, not what is inside it', () => {
    // White letters in a red box: only the box meets the background.
    const box = canvas(40, 40, (x, y) => (inside(x, y, 15, 15, 25, 25) ? WHITE : inside(x, y, 5, 5, 35, 35) ? RED : CLEAR));
    expect(edgeColours(box)).toEqual([{ color: '#c80000', share: 1 }]);
  });
  it('is empty for a picture with a background of its own', () => {
    expect(edgeColours(canvas(10, 10, () => WHITE))).toEqual([]);
  });
  it('weighs several colours, and reads a faint logo too', () => {
    const two = canvas(60, 20, (x, y) => (!inside(x, y, 5, 5, 54, 14) || x === 30 ? CLEAR : x < 30 ? RED : [0, 0, 200, 90]));
    const found = edgeColours(two);
    expect(found[0]!.color).toBe('#c80000');
    const faint = canvas(20, 20, (x, y) => (inside(x, y, 5, 5, 14, 14) ? [0, 0, 200, 60] : CLEAR));
    expect(edgeColours(faint)).toEqual([{ color: '#0000c8', share: 1 }]);
  });
});
