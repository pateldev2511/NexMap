import { describe, expect, it } from 'vitest';
import { placeCard, type Box } from './place';

const meets = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('where the card stands', () => {
  const card = { w: 340, h: 210 };
  const targets: [string, Box][] = [
    ['a device in the middle', { x: 600, y: 300, w: 80, h: 60 }],
    ['a tool at the top', { x: 700, y: 60, w: 40, h: 36 }],
    ['the library at the left', { x: 130, y: 140, w: 100, h: 90 }],
    ['a tab at the foot', { x: 400, y: 740, w: 80, h: 28 }],
    ['the menu at the top right', { x: 1220, y: 8, w: 32, h: 32 }],
  ];
  it.each(targets)('whole in the window and not on %s', (_, target) => {
    for (const [w, h] of [[1280, 800], [1920, 1080], [880, 600]] as const)
      for (const stands of ['beside', 'away'] as const) {
        const t = { ...target, x: Math.min(target.x, w - target.w), y: Math.min(target.y, h - target.h) };
        const at = placeCard(t, card, { w, h }, stands);
        expect(at.x).toBeGreaterThanOrEqual(0);
        expect(at.y).toBeGreaterThanOrEqual(0);
        expect(at.x + card.w).toBeLessThanOrEqual(w);
        expect(at.y + card.h).toBeLessThanOrEqual(h);
        expect(meets(t, { ...at, ...card })).toBe(false);
      }
  });

  it('on a phone at the foot, or above what is there', () => {
    const phone = { w: 366, h: 230 };
    const view = { w: 390, h: 844 };
    expect(placeCard({ x: 100, y: 200, w: 60, h: 60 }, phone, view, 'beside')).toMatchObject({ x: 12, y: 602 });
    const tab = { x: 20, y: 780, w: 80, h: 30 };
    const at = placeCard(tab, phone, view, 'beside');
    expect(meets(tab, { ...at, ...phone })).toBe(false);
    expect(at.y).toBeGreaterThan(0);
  });

  it('stays whole when nothing is there to point at, or the window is hardly larger than it', () => {
    expect(placeCard(null, card, { w: 1280, h: 800 }, 'beside').tail).toBeNull();
    const tight = placeCard({ x: 300, y: 100, w: 300, h: 150 }, card, { w: 700, h: 300 }, 'beside');
    expect(tight.y).toBeGreaterThanOrEqual(0);
    expect(tight.y + card.h).toBeLessThanOrEqual(300);
  });
});
