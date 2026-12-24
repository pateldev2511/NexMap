import { describe, it, expect } from 'vitest';
import {
  connectorPoints,
  curvedPoints,
  orthogonalPoints,
  pairKey,
  pathD,
  segmentMidpoints,
  signalColor,
  SIGNAL_DEFAULT,
  HEALTH_RED,
  HEALTH_AMBER,
} from './connector';
import { createDevice, createLink } from '@/model/schema';

const L = 'layer';
const a = createDevice('router', 0, 0, L, { name: 'A' }); // center 28,20
const b = createDevice('switch', 200, 0, L, { name: 'B' }); // center 228,20

describe('connector geometry', () => {
  it('builds points through waypoints', () => {
    const link = createLink(a.id, b.id, L, { waypoints: [{ x: 100, y: 80 }] });
    const pts = connectorPoints(link, a, b);
    expect(pts).toHaveLength(3);
    expect(pts[1]).toEqual({ x: 100, y: 80 });
  });

  it('pathD emits a polyline', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 10, y: 10 },
      { x: 20, y: 0 },
    ];
    expect(pathD(pts)).toBe('M0 0 L10 10 L20 0');
  });

  it('segment midpoints count = points - 1', () => {
    const link = createLink(a.id, b.id, L, { waypoints: [{ x: 100, y: 80 }] });
    expect(segmentMidpoints(connectorPoints(link, a, b))).toHaveLength(2);
  });

});

describe('parallel links', () => {
  it('pairKey is order-independent', () => {
    expect(pairKey(createLink(a.id, b.id, L))).toBe(pairKey(createLink(b.id, a.id, L)));
  });

});

describe('routing', () => {
  it('leaves along the longer axis', () => {
    const pts = orthogonalPoints({ x: 0, y: 0 }, { x: 100, y: 60 });
    expect(pts).toEqual([
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 60 },
      { x: 100, y: 60 },
    ]);
    expect(orthogonalPoints({ x: 0, y: 0 }, { x: 60, y: 100 }).slice(1, 3)).toEqual([
      { x: 0, y: 50 },
      { x: 60, y: 50 },
    ]);
  });

  it('a curve joins the two ends without leaving the space between them', () => {
    const pts = curvedPoints({ x: 0, y: 0 }, { x: 100, y: 60 });
    expect([pts[0], pts[pts.length - 1]]).toEqual([{ x: 0, y: 0 }, { x: 100, y: 60 }]);
    for (const p of pts) expect(p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 60).toBe(true);
  });

  it('orthogonalPoints leaves already-straight runs alone', () => {
    expect(orthogonalPoints({ x: 0, y: 0 }, { x: 100, y: 0 })).toHaveLength(2);
  });

});

describe('signal flow', () => {
  const base = { dashed: false, width: 1.5 };

  it('selected links flow in the live accent', () => {
    expect(signalColor({ ...base, color: null }, true)).toBe('var(--accent)');
    // selection wins even over a manual colour
    expect(signalColor({ ...base, color: '#ff00ff' }, true)).toBe('var(--accent)');
  });

  it('health urgency colours drive the flow when not selected', () => {
    expect(signalColor({ ...base, color: HEALTH_RED }, false)).toBe(HEALTH_RED);
    expect(signalColor({ ...base, color: HEALTH_AMBER }, false)).toBe(HEALTH_AMBER);
  });

  it('a manual link colour flows in its own hue', () => {
    expect(signalColor({ ...base, color: '#8b5cf6' }, false)).toBe('#8b5cf6');
  });

  it('an idle healthy link falls back to the cyan signal default', () => {
    expect(signalColor({ ...base, color: null }, false)).toBe(`var(--accent-2, ${SIGNAL_DEFAULT})`);
  });
});
