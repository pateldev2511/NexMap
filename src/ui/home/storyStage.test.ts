import { describe, it, expect } from 'vitest';
import { clamp01, stageAt, storyProgress, withHold } from './storyStage';

const ANCHORS = [400, 1300, 2200, 3100];

describe('stageAt', () => {
  it('is 0 at and above the hero anchor, and the last index at and below the last', () => {
    expect(stageAt(0, ANCHORS)).toBe(0);
    expect(stageAt(400, ANCHORS)).toBe(0);
    expect(stageAt(3100, ANCHORS)).toBe(3);
    expect(stageAt(99999, ANCHORS)).toBe(3);
  });

  it('lands on whole numbers at each anchor and halfway in between', () => {
    expect(stageAt(1300, ANCHORS)).toBe(1);
    expect(stageAt(2200, ANCHORS)).toBe(2);
    expect(stageAt(850, ANCHORS)).toBeCloseTo(0.5, 5);
    expect(stageAt(1750, ANCHORS)).toBeCloseTo(1.5, 5);
  });

  it('holds still near an anchor so a step can be read', () => {
    expect(stageAt(1300 + 100, ANCHORS)).toBe(1); // 11% into the segment, inside the hold
    expect(stageAt(2200 - 100, ANCHORS)).toBe(2);
  });

  it('never goes backwards as the page scrolls down', () => {
    let prev = -1;
    for (let y = 0; y <= 3400; y += 20) {
      const s = stageAt(y, ANCHORS);
      expect(s).toBeGreaterThanOrEqual(prev);
      prev = s;
    }
  });

  it('survives missing or degenerate anchors', () => {
    expect(stageAt(500, [])).toBe(0);
    expect(stageAt(500, [100])).toBe(0);
    expect(stageAt(500, [100, 100, 100])).toBe(2);
  });
});

describe('helpers', () => {
  it('withHold is flat at both ends and symmetric', () => {
    expect(withHold(0)).toBe(0);
    expect(withHold(0.1)).toBe(0);
    expect(withHold(0.5)).toBeCloseTo(0.5, 5);
    expect(withHold(0.95)).toBe(1);
  });

  it('storyProgress runs 0 to 1 between the first and last anchors', () => {
    expect(storyProgress(0, ANCHORS)).toBe(0);
    expect(storyProgress(1750, ANCHORS)).toBeCloseTo(0.5, 5);
    expect(storyProgress(5000, ANCHORS)).toBe(1);
    expect(storyProgress(10, [5])).toBe(0);
  });

  it('clamp01 clamps', () => {
    expect(clamp01(-1)).toBe(0);
    expect(clamp01(2)).toBe(1);
    expect(clamp01(0.3)).toBe(0.3);
  });
});
