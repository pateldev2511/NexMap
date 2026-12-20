import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FAILED_LINK,
  FLOOR,
  INTERNET_ID,
  LINKS,
  LINK_ORDER,
  LINK_PATHS,
  NODES,
  RACK,
  blastRadius,
  deadLinks,
  linkById,
  linkLabel,
  nextLink,
  nodeById,
  reachableFrom,
  roundedRoute,
  unitHeight,
} from './siteModel';

describe('site model', () => {
  it('has unique node and link ids, and every link joins two real nodes', () => {
    expect(new Set(NODES.map((n) => n.id)).size).toBe(NODES.length);
    expect(new Set(LINKS.map((l) => l.id)).size).toBe(LINKS.length);
    for (const link of LINKS) {
      expect(nodeById(link.a), `${link.id} a`).toBeDefined();
      expect(nodeById(link.b), `${link.id} b`).toBeDefined();
      expect(link.a).not.toBe(link.b);
    }
  });

  it('routes every cable from one device to the other, in straight orthogonal legs', () => {
    for (const link of LINKS) {
      const a = nodeById(link.a)!;
      const b = nodeById(link.b)!;
      const first = link.route[0]!;
      const last = link.route[link.route.length - 1]!;
      // Each end lands inside the footprint of the device it plugs into.
      expect(Math.abs(first[0] - a.pos[0])).toBeLessThanOrEqual(a.size[0] / 2);
      expect(Math.abs(first[1] - a.pos[1])).toBeLessThanOrEqual(a.size[1] / 2);
      expect(Math.abs(last[0] - b.pos[0])).toBeLessThanOrEqual(b.size[0] / 2);
      expect(Math.abs(last[1] - b.pos[1])).toBeLessThanOrEqual(b.size[1] / 2);
      for (let i = 1; i < link.route.length; i++) {
        const p = link.route[i - 1]!;
        const q = link.route[i]!;
        expect(p[0] === q[0] || p[1] === q[1], `${link.id} leg ${i}`).toBe(true);
      }
    }
  });

  it('keeps everything on the floor', () => {
    const inside = (x: number, y: number) =>
      x >= FLOOR.x0 && x <= FLOOR.x1 && y >= FLOOR.y0 && y <= FLOOR.y1;
    for (const n of NODES) {
      expect(inside(n.pos[0] - n.size[0] / 2, n.pos[1] - n.size[1] / 2), n.id).toBe(true);
      expect(inside(n.pos[0] + n.size[0] / 2, n.pos[1] + n.size[1] / 2), n.id).toBe(true);
    }
    expect(inside(RACK.pos[0] + RACK.size[0] / 2, RACK.pos[1] - RACK.size[1] / 2)).toBe(
      true,
    );
  });

  it('fills the rack with six devices taking seven U', () => {
    expect(RACK.units).toHaveLength(6);
    expect(RACK.units.reduce((sum, u) => sum + unitHeight(u), 0)).toBe(7);
  });
});

describe('reachability', () => {
  it('reaches every node from the Internet when nothing has failed', () => {
    expect(reachableFrom(INTERNET_ID).size).toBe(NODES.length);
    expect(reachableFrom(INTERNET_ID, []).size).toBe(NODES.length);
  });

  it('reaches nothing from a node that does not exist', () => {
    expect(reachableFrom('nope').size).toBe(0);
  });

  it('cuts off at least two nodes with the default failure', () => {
    expect(linkById(DEFAULT_FAILED_LINK)).toBeDefined();
    const cut = blastRadius(DEFAULT_FAILED_LINK);
    expect(cut.length).toBeGreaterThanOrEqual(2);
    expect(cut).toEqual(['accB', 'ap2', 'pc4', 'pc5', 'pc6']);
  });

  it('cuts off nobody when a redundant uplink fails', () => {
    expect(blastRadius('core-accA')).toEqual([]);
    expect(blastRadius('rtr-accA')).toEqual([]);
  });

  it('cuts off everything behind a link with no way round it', () => {
    expect(blastRadius('inet-fw')).toHaveLength(NODES.length - 1);
    expect(blastRadius('accA-pc2')).toEqual(['pc2']);
  });

  it('returns nothing for no link or an unknown link', () => {
    expect(blastRadius(null)).toEqual([]);
    expect(blastRadius('nope')).toEqual([]);
    expect(deadLinks(null)).toEqual([]);
  });

  it('lists the failed link and the stranded links as dead, and leaves the rest alive', () => {
    expect(deadLinks(DEFAULT_FAILED_LINK)).toEqual([
      'core-accB',
      'accB-ap2',
      'accB-pc4',
      'accB-pc5',
      'accB-pc6',
    ]);
    // The backup uplink keeps ACC-A's cables alive: only the cut cable itself is dead.
    expect(deadLinks('core-accA')).toEqual(['core-accA']);
  });
});

describe('fail order', () => {
  it('names every link exactly once, starting with the default failure', () => {
    expect(LINK_ORDER[0]).toBe(DEFAULT_FAILED_LINK);
    expect([...LINK_ORDER].sort()).toEqual(LINKS.map((l) => l.id).sort());
  });

  it('cycles', () => {
    expect(nextLink(null)).toBe(LINK_ORDER[0]);
    expect(nextLink(LINK_ORDER[0]!)).toBe(LINK_ORDER[1]);
    expect(nextLink(LINK_ORDER[LINK_ORDER.length - 1]!)).toBe(LINK_ORDER[0]);
    expect(nextLink('nope')).toBe(LINK_ORDER[0]);
  });

  it('names a link by the devices it joins', () => {
    expect(linkLabel(DEFAULT_FAILED_LINK)).toBe('CORE-1 to ACC-B');
    expect(linkLabel('nope')).toBeNull();
  });
});

describe('roundedRoute', () => {
  it('leaves a straight run alone', () => {
    const path = roundedRoute([
      [0, 0],
      [4, 0],
    ]);
    expect(Array.from(path.pts)).toEqual([0, 0, 4, 0]);
    expect(path.length).toBeCloseTo(4);
  });

  it('rounds a corner: same ends, never touches the corner point, a little shorter', () => {
    const path = roundedRoute(
      [
        [0, 0],
        [2, 0],
        [2, 2],
      ],
      0.5,
    );
    const n = path.pts.length / 2;
    expect(path.pts[0]).toBe(0);
    expect(path.pts[1]).toBe(0);
    expect(path.pts[n * 2 - 2]).toBe(2);
    expect(path.pts[n * 2 - 1]).toBe(2);
    for (let k = 0; k < n; k++) {
      expect(path.pts[k * 2] === 2 && path.pts[k * 2 + 1] === 0).toBe(false);
    }
    expect(path.length).toBeLessThan(4);
    expect(path.length).toBeGreaterThan(3.5);
    expect(path.cum[n - 1]).toBeCloseTo(path.length);
  });

  it('shrinks the radius on a leg too short for it', () => {
    const path = roundedRoute(
      [
        [0, 0],
        [0.2, 0],
        [0.2, 3],
      ],
      0.5,
    );
    for (let k = 0; k < path.pts.length / 2; k++) {
      expect(path.pts[k * 2]!).toBeGreaterThanOrEqual(0);
      expect(path.pts[k * 2]!).toBeLessThanOrEqual(0.2 + 1e-6);
    }
  });

  it('has a path for every link, with rising distances', () => {
    expect(LINK_PATHS).toHaveLength(LINKS.length);
    for (const path of LINK_PATHS) {
      expect(path.length).toBeGreaterThan(0);
      for (let k = 1; k < path.cum.length; k++) {
        expect(path.cum[k]!).toBeGreaterThan(path.cum[k - 1]!);
      }
    }
  });
});
