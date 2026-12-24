import { describe, it, expect } from 'vitest';
import { autoLayoutPositions, type LayoutNode, type LayoutLink } from './layout';

const n = (id: string): LayoutNode => ({ id, width: 56, height: 40 });

describe('autoLayoutPositions', () => {
  it('returns a position for every node', () => {
    const nodes = ['a', 'b', 'c', 'd'].map(n);
    const links: LayoutLink[] = [
      { sourceId: 'a', targetId: 'b' },
      { sourceId: 'a', targetId: 'c' },
      { sourceId: 'b', targetId: 'd' },
    ];
    const pos = autoLayoutPositions(nodes, links);
    for (const node of nodes) expect(pos.has(node.id)).toBe(true);
  });

  it('layers by BFS depth from the highest-degree root (star → root above leaves)', () => {
    // 'hub' connects to 3 leaves → hub is the root (layer 0), leaves layer 1.
    const nodes = ['hub', 'l1', 'l2', 'l3'].map(n);
    const links: LayoutLink[] = [
      { sourceId: 'hub', targetId: 'l1' },
      { sourceId: 'hub', targetId: 'l2' },
      { sourceId: 'hub', targetId: 'l3' },
    ];
    const pos = autoLayoutPositions(nodes, links);
    const hubY = pos.get('hub')!.y;
    for (const leaf of ['l1', 'l2', 'l3']) {
      expect(pos.get(leaf)!.y).toBeGreaterThan(hubY); // leaves below the hub
    }
    // leaves share a layer (same y)
    expect(pos.get('l1')!.y).toBe(pos.get('l2')!.y);
    expect(pos.get('l2')!.y).toBe(pos.get('l3')!.y);
  });

  it('separates disconnected components (no overlap)', () => {
    const nodes = ['a', 'b', 'x', 'y'].map(n);
    const links: LayoutLink[] = [
      { sourceId: 'a', targetId: 'b' },
      { sourceId: 'x', targetId: 'y' },
    ];
    const pos = autoLayoutPositions(nodes, links);
    // Components are packed apart — every node has a distinct position.
    const keys = new Set([...pos.values()].map((p) => `${p.x},${p.y}`));
    expect(keys.size).toBe(4);
  });

  it('is deterministic for the same input', () => {
    const nodes = ['a', 'b', 'c'].map(n);
    const links: LayoutLink[] = [{ sourceId: 'a', targetId: 'b' }];
    const p1 = autoLayoutPositions(nodes, links);
    const p2 = autoLayoutPositions(nodes, links);
    for (const node of nodes) {
      expect(p1.get(node.id)).toEqual(p2.get(node.id));
    }
  });

  it('snaps coordinates to the grid', () => {
    const pos = autoLayoutPositions(['a', 'b'].map(n), [
      { sourceId: 'a', targetId: 'b' },
    ]);
    for (const p of pos.values()) {
      expect(p.x % 16).toBe(0);
      expect(p.y % 16).toBe(0);
    }
  });

  it('handles a single node and an empty graph', () => {
    expect(autoLayoutPositions([], []).size).toBe(0);
    const one = autoLayoutPositions([n('solo')], []);
    expect(one.get('solo')).toBeDefined();
  });

  it('tolerates cycles and self-loops without looping forever', () => {
    const nodes = ['a', 'b', 'c'].map(n);
    const links: LayoutLink[] = [
      { sourceId: 'a', targetId: 'b' },
      { sourceId: 'b', targetId: 'c' },
      { sourceId: 'c', targetId: 'a' }, // cycle
      { sourceId: 'a', targetId: 'a' }, // self-loop
    ];
    const pos = autoLayoutPositions(nodes, links);
    expect(pos.size).toBe(3);
  });

  it('ignores links to unknown nodes', () => {
    const pos = autoLayoutPositions([n('a')], [{ sourceId: 'a', targetId: 'ghost' }]);
    expect(pos.size).toBe(1);
  });
});

describe('autoLayoutPositions — read top down', () => {
  const t = (id: string, type: LayoutNode['type']): LayoutNode => ({ id, type, width: 56, height: 40 });
  const l = (pairs: string): LayoutLink[] =>
    pairs.split(' ').map((p) => ({ sourceId: p.split('-')[0]!, targetId: p.split('-')[1]! }));
  /** Ids row by row, left to right. */
  const rows = (nodes: LayoutNode[], links: LayoutLink[]) => {
    const pos = [...autoLayoutPositions(nodes, links)];
    return [...new Set(pos.map(([, p]) => p.y))]
      .sort((a, b) => a - b)
      .map((y) => pos.filter(([, p]) => p.y === y).sort((a, b) => a[1].x - b[1].x).map(([id]) => id));
  };

  it('puts the internet on top and a tier on each row, however it was typed', () => {
    const nodes = [t('pc', 'end-user'), t('a1', 'switch'), t('a2', 'switch'), t('a3', 'switch'), t('c1', 'switch'), t('srv', 'server'), t('c2', 'switch'), t('fw', 'firewall'), t('isp', 'isp')];
    const links = l('isp-fw fw-c1 fw-c2 c1-c2 c1-a1 c2-a1 c1-a2 c2-a2 c1-a3 c2-a3 a1-pc c1-srv');
    const got = rows(nodes, links);
    expect(got.map((r) => [...r].sort())).toEqual([['isp'], ['fw'], ['c1', 'c2'], ['a1', 'a2', 'a3', 'srv'], ['pc']]);
  });

  it('two ISPs and a firewall pair share their rows', () => {
    const nodes = [t('core', 'switch'), t('f1', 'firewall'), t('f2', 'firewall'), t('i1', 'isp'), t('i2', 'isp')];
    expect(rows(nodes, l('i1-f1 i2-f2 f1-f2 f1-core f2-core')).map((r) => r.length)).toEqual([2, 2, 1]);
    const inside = nodes.slice(0, 3);
    expect(rows(inside, l('f1-f2 f1-core f2-core')).map((r) => r.length)).toEqual([2, 1]);
  });

  it('routers outside a firewall pair go on top, pairs on one row, though none share neighbours', () => {
    const rows = (['r-1:router', 'r-2:router', 'fw-1:firewall', 'fw-2:firewall', 'c-1:switch', 'c-2:switch'] as const).map((s) => {
      const [id, type] = s.split(':') as [string, NonNullable<LayoutNode['type']>];
      return { ...n(id), type, name: id };
    });
    const link = (a: string, b: string) => ({ sourceId: a, targetId: b });
    const pos = autoLayoutPositions(rows, [link('r-1', 'fw-1'), link('r-2', 'fw-2'), link('fw-1', 'c-1'), link('fw-2', 'c-2'), link('c-1', 'c-2')]);
    const y = (id: string) => pos.get(id)!.y;
    expect([y('r-2'), y('fw-2'), y('c-2')]).toEqual([y('r-1'), y('fw-1'), y('c-1')]);
    expect(y('r-1') < y('fw-1') && y('fw-1') < y('c-1')).toBe(true);
    // Without the routers the firewall pair leads.
    const inner = autoLayoutPositions(rows.slice(2), [link('fw-1', 'c-1'), link('fw-2', 'c-2'), link('c-1', 'c-2')]);
    expect(inner.get('fw-1')!.y).toBe(inner.get('fw-2')!.y);
  });

  it('keeps a hub above its branch routers when no internet is drawn', () => {
    const nodes = ['b1', 'b2', 'hq', 'b3'].map((id) => t(id, 'router'));
    expect(rows(nodes, l('hq-b1 hq-b2 hq-b3'))[0]).toEqual(['hq']);
  });

  it('orders rows to uncross links and stands linked neighbours side by side', () => {
    const nodes = [t('r', 'router'), t('a', 'switch'), t('b', 'switch'), t('pb', 'end-user'), t('pa', 'end-user')];
    expect(rows(nodes, l('r-a r-b a-pa b-pb')).slice(1)).toEqual([['a', 'b'], ['pa', 'pb']]);
    const ring = [t('r', 'router'), t('a', 'switch'), t('b', 'switch'), t('c', 'switch')];
    const row = rows(ring, l('r-a r-b r-c a-c c-b'))[1]!;
    expect(row.indexOf('c')).toBe(1);
  });

  it('stays quick with a big flat network', () => {
    const nodes = [t('r', 'router'), ...Array.from({ length: 600 }, (_, i) => t(`n${i}`, 'switch'))];
    const links = nodes.slice(1).flatMap((n, i) => [{ sourceId: 'r', targetId: n.id }, { sourceId: n.id, targetId: `n${(i * 7 + 1) % 600}` }]);
    const start = performance.now();
    expect(autoLayoutPositions(nodes, links).size).toBe(601);
    expect(performance.now() - start).toBeLessThan(5000);
  });
});
