import { describe, expect, it } from 'vitest';
import {
  DEG,
  DOCUMENT_ZOOM,
  ISO_PITCH,
  ISO_YAW,
  PLAN_PITCH,
  applyAffine,
  damp,
  faceAffine,
  faceVisibility,
  fitView,
  lerp,
  project,
  smoothstep,
  storyCamera,
  viewMatrix,
  type Camera,
} from './projection';

const plan: Camera = { yaw: 0, pitch: PLAN_PITCH, scale: 10, cx: 100, cy: 50 };
const iso: Camera = { yaw: ISO_YAW, pitch: ISO_PITCH, scale: 10, cx: 0, cy: 0 };

describe('project', () => {
  it('maps the floor linearly in plan view and ignores height', () => {
    const a = project({ x: 2, y: 3, z: 0 }, plan);
    expect(a.x).toBeCloseTo(120);
    expect(a.y).toBeCloseTo(80);
    const raised = project({ x: 2, y: 3, z: 7 }, plan);
    expect(raised.x).toBeCloseTo(a.x);
    expect(raised.y).toBeCloseTo(a.y);
    // Twice as far from the origin is twice as far on screen.
    const b = project({ x: 4, y: 6, z: 0 }, plan);
    expect(b.x - plan.cx).toBeCloseTo(2 * (a.x - plan.cx));
    expect(b.y - plan.cy).toBeCloseTo(2 * (a.y - plan.cy));
  });

  it('puts taller things nearer the camera in plan view', () => {
    expect(project({ x: 0, y: 0, z: 2 }, plan).depth).toBeGreaterThan(
      project({ x: 0, y: 0, z: 0 }, plan).depth,
    );
  });

  it('draws height upwards and the near side lower in the isometric view', () => {
    const floor = project({ x: 0, y: 0, z: 0 }, iso);
    const up = project({ x: 0, y: 0, z: 1 }, iso);
    expect(up.y).toBeLessThan(floor.y);
    expect(up.x).toBeCloseTo(floor.x);
    const near = project({ x: 0, y: 1, z: 0 }, iso);
    expect(near.y).toBeGreaterThan(floor.y);
    expect(near.depth).toBeGreaterThan(floor.depth);
    // +x still reads left to right.
    expect(project({ x: 1, y: 0, z: 0 }, iso).x).toBeGreaterThan(floor.x);
  });

  it('agrees with the flattened view matrix', () => {
    const m = viewMatrix(iso);
    const p = project({ x: 1.5, y: -2, z: 0.75 }, iso);
    expect(m.cx + 1.5 * m.xx - 2 * m.xy).toBeCloseTo(p.x);
    expect(m.cy + 1.5 * m.yx - 2 * m.yy + 0.75 * m.yz).toBeCloseTo(p.y);
  });
});

describe('faceVisibility', () => {
  it('shows only the top in plan view', () => {
    expect(faceVisibility(plan)).toEqual({ top: true, front: 0, side: 0 });
  });

  it('shows the top, the front and one side in the isometric view', () => {
    expect(faceVisibility(iso)).toEqual({ top: true, front: 1, side: -1 });
    expect(faceVisibility({ yaw: 35 * DEG, pitch: ISO_PITCH }).side).toBe(1);
    expect(faceVisibility({ yaw: 180 * DEG, pitch: ISO_PITCH }).front).toBe(-1);
  });
});

describe('faceAffine', () => {
  it('maps the image corners onto the face parallelogram', () => {
    const origin = { x: 10, y: 20 };
    const uEnd = { x: 110, y: 40 };
    const vEnd = { x: 5, y: 60 };
    const t = faceAffine(origin, uEnd, vEnd, 480, 88);
    expect(applyAffine(t, 0, 0)).toEqual(origin);
    const tr = applyAffine(t, 480, 0);
    expect(tr.x).toBeCloseTo(uEnd.x);
    expect(tr.y).toBeCloseTo(uEnd.y);
    const bl = applyAffine(t, 0, 88);
    expect(bl.x).toBeCloseTo(vEnd.x);
    expect(bl.y).toBeCloseTo(vEnd.y);
    const br = applyAffine(t, 480, 88);
    expect(br.x).toBeCloseTo(uEnd.x + vEnd.x - origin.x);
    expect(br.y).toBeCloseTo(uEnd.y + vEnd.y - origin.y);
  });

  it('keeps a front face the right way up: image top on the top edge, left on the left', () => {
    // Front (+y) face of a box 2 wide and 1 tall, seen in the isometric view.
    const tl = project({ x: -1, y: 0, z: 1 }, iso);
    const tr = project({ x: 1, y: 0, z: 1 }, iso);
    const bl = project({ x: -1, y: 0, z: 0 }, iso);
    const t = faceAffine(tl, tr, bl, 480, 88);
    expect(applyAffine(t, 0, 88).y).toBeGreaterThan(applyAffine(t, 0, 0).y);
    expect(applyAffine(t, 480, 0).x).toBeGreaterThan(applyAffine(t, 0, 0).x);
  });
});

describe('fitView', () => {
  const corners = [-7, -7, 0, 7, -7, 0, 7, 6, 0, -7, 6, 0, 4, -6, 3];

  it('fits the points inside the padded viewport from any story angle', () => {
    for (const [w, h] of [
      [820, 900],
      [390, 320],
      [1400, 300],
    ] as const) {
      for (const stage of [0, 0.5, 1, 2, 3]) {
        const view = storyCamera(stage);
        const pad = 20;
        const fit = fitView(corners, view.yaw, view.pitch, w, h, pad);
        const cam: Camera = {
          yaw: view.yaw,
          pitch: view.pitch,
          scale: fit.scale,
          cx: w / 2 - fit.midX * fit.scale,
          cy: h / 2 - fit.midY * fit.scale,
        };
        for (let i = 0; i < corners.length; i += 3) {
          const p = project(
            { x: corners[i]!, y: corners[i + 1]!, z: corners[i + 2]! },
            cam,
          );
          expect(p.x).toBeGreaterThanOrEqual(pad - 1e-6);
          expect(p.x).toBeLessThanOrEqual(w - pad + 1e-6);
          expect(p.y).toBeGreaterThanOrEqual(pad - 1e-6);
          expect(p.y).toBeLessThanOrEqual(h - pad + 1e-6);
        }
      }
    }
  });

  it('survives an empty list and a zero-sized viewport', () => {
    expect(fitView([], 0, PLAN_PITCH, 100, 100, 10).scale).toBe(1);
    expect(fitView(corners, 0, PLAN_PITCH, 0, 0, 10).scale).toBeGreaterThan(0);
  });
});

describe('storyCamera', () => {
  it('opens on the isometric view with nothing written on it', () => {
    const v = storyCamera(0);
    expect(v.yaw).toBeCloseTo(ISO_YAW);
    expect(v.pitch).toBeCloseTo(ISO_PITCH);
    expect(v.labels).toBe(0);
    expect(v.details).toBe(0);
  });

  it('is a straight-down, labelled plan at stage 1', () => {
    const v = storyCamera(1);
    expect(v.yaw).toBeCloseTo(0);
    expect(v.pitch).toBeCloseTo(PLAN_PITCH);
    expect(v.labels).toBe(1);
    expect(storyCamera(0.5).labels).toBe(0);
  });

  it('shrinks and lifts the plan, with details, at stage 3', () => {
    const v = storyCamera(3);
    expect(v.pitch).toBeCloseTo(PLAN_PITCH);
    expect(v.zoom).toBeCloseTo(DOCUMENT_ZOOM);
    expect(v.lift).toBe(1);
    expect(v.details).toBe(1);
  });

  it('never tips past straight down, and clamps out-of-range or bad stages', () => {
    for (let s = -1; s <= 4; s += 0.05) {
      expect(storyCamera(s).pitch).toBeLessThanOrEqual(PLAN_PITCH + 1e-9);
    }
    expect(storyCamera(-5)).toEqual(storyCamera(0));
    expect(storyCamera(99)).toEqual(storyCamera(3));
    expect(storyCamera(Number.NaN)).toEqual(storyCamera(0));
  });
});

describe('easing', () => {
  it('lerps, smoothsteps and damps', () => {
    expect(lerp(2, 6, 0.25)).toBe(3);
    expect(smoothstep(0, 1, -1)).toBe(0);
    expect(smoothstep(0, 1, 0.5)).toBeCloseTo(0.5);
    expect(smoothstep(0, 1, 2)).toBe(1);
    const once = damp(0, 1, 6, 0.016);
    expect(once).toBeGreaterThan(0);
    expect(once).toBeLessThan(1);
    // Two half steps land where one full step does: frame-rate independent.
    expect(damp(damp(0, 1, 6, 0.008), 1, 6, 0.008)).toBeCloseTo(once);
  });
});
