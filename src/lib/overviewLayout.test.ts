import { describe, expect, it } from 'vitest';
import { tenSites } from '@/model/__fixtures__/tenSites';
import { siteCards, sitesOf } from '@/model/sites';
import { CARD_H, CARD_W, neighbour, overviewLayout, type OverviewCard } from './overviewLayout';

const doc = tenSites();
const ten = siteCards(sitesOf(doc, 'site'), doc.links, []);
const clear = (cards: readonly OverviewCard[]) => {
  const { at } = overviewLayout(cards);
  const all = [...at.values()];
  expect(at.size).toBe(cards.length);
  all.forEach((a, i) => all.slice(i + 1).forEach((b) => expect(Math.abs(a.x - b.x) >= CARD_W || Math.abs(a.y - b.y) >= CARD_H).toBe(true)));
};

describe('the overview of sites', () => {
  it('has what most hang on in the middle, and every link between two once', () => {
    const plan = overviewLayout(ten);
    const x = (k: string) => plan.at.get(k)!.x;
    expect(x('loc:loc-hq')).toBe(x('')); // the head office and the providers
    const others = ten.filter((c) => c.key !== '' && c.key !== 'loc:loc-hq').map((c) => x(c.key));
    expect(others.some((v) => v < x('')) && others.some((v) => v > x(''))).toBe(true);
    expect(plan.edges.reduce((n, e) => n + e.count, 0)).toBe(25);
    expect(new Set(plan.edges.map((e) => [e.a, e.b].sort().join('|'))).size).toBe(plan.edges.length);
  });

  it('never lays cards on one another, linked or not, few or many', () => {
    clear(ten);
    clear([]);
    clear([{ key: 'a', links: [] }]);
    clear(Array.from({ length: 7 }, (_, i) => ({ key: `k${i}`, links: [] })));
    const many = Array.from({ length: 120 }, (_, i): OverviewCard => ({ key: `s${i}`, links: i === 0 ? Array.from({ length: 119 }, (_, k) => ({ key: `s${k + 1}`, count: 1 })) : [{ key: 's0', count: 1 }] }));
    clear(many);
    expect(overviewLayout(many).edges).toHaveLength(119);
    // Each linked to each: more hubs than fit in the middle.
    clear(Array.from({ length: 20 }, (_, i) => ({ key: `m${i}`, links: Array.from({ length: 20 }, (_, k) => ({ key: `m${k}`, count: 1 })).filter((l) => l.key !== `m${i}`) })));
  });

  it('arrow keys reach every card', () => {
    const { at } = overviewLayout(ten);
    const seen = new Set(['']);
    const queue = [''];
    for (const k of queue)
      for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) {
        const to = neighbour(at, k, key);
        if (to !== null && !seen.has(to)) {
          seen.add(to);
          queue.push(to);
        }
      }
    expect(seen.size).toBe(ten.length);
    expect(neighbour(at, '', 'Enter')).toBeNull();
  });
});
