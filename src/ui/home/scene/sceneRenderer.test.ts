import { describe, expect, it } from 'vitest';
import { blankFrameState, createRenderer, type Renderer } from './sceneRenderer';
import { LINKS, LINK_PATHS, NODES, RACK } from './siteModel';

/** jsdom has no canvas: a context where every method does nothing and any property can be set. */
function stubContext(): CanvasRenderingContext2D {
  const target: Record<string | symbol, unknown> = {};
  return new Proxy(target, {
    get: (t, key) => (key in t ? t[key] : () => undefined),
    set(t, key, value) {
      t[key] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

function drawn(stage: number, width = 900, height = 700): Renderer {
  const r = createRenderer(stubContext());
  r.setSize(width, height, 1);
  const st = blankFrameState();
  st.stage = stage;
  r.draw(st);
  return r;
}

/** The first point along a cable that is in plain view, in canvas pixels. */
function visiblePointOn(r: Renderer, link: number): { x: number; y: number } | null {
  const pts = LINK_PATHS[link]!.pts;
  for (let k = 0; k + 3 < pts.length; k += 2) {
    // Halfway along each stretch: clear of the corners, where two cables can meet.
    const p = r.project((pts[k]! + pts[k + 2]!) / 2, (pts[k + 1]! + pts[k + 3]!) / 2, 0);
    if (!r.covered(p.x, p.y) && r.hitTest(p.x, p.y, 2) === link) return p;
  }
  return null;
}

const nodeIndex = (id: string) => NODES.findIndex((n) => n.id === id);

describe('sceneRenderer hit testing', () => {
  it('hits nothing before the first frame', () => {
    const r = createRenderer(stubContext());
    r.setSize(900, 700, 1);
    expect(r.hitTest(450, 350, 50)).toBe(-1);
    expect(r.covered(450, 350)).toBe(false);
  });

  // Stage 0 is the room seen from an angle, 1 the plan from above, 3 the plan on its sheet.
  describe.each([0, 0.5, 1, 2, 3])('at stage %s', (stage) => {
    it('does not hit a cable where a device is drawn over its end', () => {
      const r = drawn(stage);
      LINKS.forEach((link) => {
        for (const end of [link.a, link.b]) {
          const n = NODES[nodeIndex(end)]!;
          // An access point stands on a thin post: the cable runs to its foot in plain view.
          if (n.kind === 'ap' && stage < 1) continue;
          // Every other cable end is on the floor at the middle of a device, underneath it.
          const foot = r.project(n.pos[0], n.pos[1], 0);
          expect(r.covered(foot.x, foot.y), `${n.name} covers its own footprint`).toBe(true);
          expect(r.hitTest(foot.x, foot.y, 8), `${link.id} under ${n.name}`).toBe(-1);
          expect(r.hitTest(foot.x, foot.y, 16), `${link.id} under ${n.name}, touch`).toBe(-1);
        }
      });
    });

    it('does not hit a cable through the body of a device', () => {
      const r = drawn(stage);
      for (const n of NODES) {
        if (n.kind === 'internet') continue;
        // The middle of the lid: on the box, and above the floor the cables lie on.
        const top = r.project(n.pos[0], n.pos[1], n.size[2]);
        expect(r.hitTest(top.x, top.y, 16), n.name).toBe(-1);
      }
      const rackTop = r.project(RACK.pos[0], RACK.pos[1], RACK.size[2]);
      expect(r.covered(rackTop.x, rackTop.y)).toBe(true);
      expect(r.hitTest(rackTop.x, rackTop.y, 16)).toBe(-1);
    });

    it('still hits every cable where it is in plain view', () => {
      const r = drawn(stage);
      LINKS.forEach((link, i) => {
        const p = visiblePointOn(r, i);
        expect(p, `${link.id} can be reached somewhere`).not.toBeNull();
        expect(r.hitTest(p!.x, p!.y, 8)).toBe(i);
      });
    });

    it('leaves the bare floor alone', () => {
      const r = drawn(stage);
      expect(r.hitTest(-500, -500, 8)).toBe(-1);
      expect(r.covered(-500, -500)).toBe(false);
    });
  });

  it('does not reach a cable that is hidden behind a device from just beside it', () => {
    const r = drawn(0);
    // Walk every device's footprint centre outwards along the screen; wherever the point
    // has left the device, a hit must be on a stretch of cable that is itself visible.
    for (const n of NODES) {
      if (n.kind === 'internet') continue;
      const foot = r.project(n.pos[0], n.pos[1], 0);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        for (let d = 0; d < 80; d += 2) {
          const x = foot.x + dx * d;
          const y = foot.y + dy * d;
          const hit = r.hitTest(x, y, 8);
          if (hit < 0) continue;
          expect(r.covered(x, y)).toBe(false);
          // (2 px of slack for the sampling in nearestVisible.)
          expect(nearestVisible(r, hit, x, y)).toBeLessThanOrEqual(8 + 2);
        }
      }
    }
  });
});

/** Distance from a point to the nearest part of a cable that nothing is drawn over. */
function nearestVisible(r: Renderer, link: number, x: number, y: number): number {
  const pts = LINK_PATHS[link]!.pts;
  let best = Infinity;
  for (let k = 0; k + 3 < pts.length; k += 2) {
    for (let t = 0; t <= 1; t += 0.004) {
      const p = r.project(
        pts[k]! + (pts[k + 2]! - pts[k]!) * t,
        pts[k + 1]! + (pts[k + 3]! - pts[k + 1]!) * t,
        0,
      );
      if (r.covered(p.x, p.y)) continue;
      best = Math.min(best, Math.hypot(p.x - x, p.y - y));
    }
  }
  return best;
}
