import { describe, expect, it } from 'vitest';
import { createDevice, createEmptyDocument, createLink, createRack } from '@/model/schema';
import {
  cleanName,
  fingerprint,
  groupByDay,
  miniature,
  oldestHalf,
  planPrune,
  versionTitle,
  type SnapshotMeta,
} from './snapshotModel';

const NOW = Date.parse('2026-06-15T12:00:00.000Z');
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

function meta(id: string, ago: number, p: Partial<SnapshotMeta> = {}): SnapshotMeta {
  return {
    id,
    projectId: 'p',
    createdAt: new Date(NOW - ago).toISOString(),
    reason: 'auto',
    holds: '',
    size: 10,
    hash: id,
    mini: { view: [0, 0, 1, 1], frames: [], lines: [], nodes: [] },
    ...p,
  };
}
const limits = { maxAutomatic: 5, maxBytes: 1000, keepNewest: 2 };

describe('planPrune', () => {
  it('keeps everything while under the limits', () => {
    expect(planPrune([meta('a', 0), meta('b', MIN)], 'p', NOW, limits)).toEqual([]);
  });

  it('caps automatic versions per project, oldest first, and never a named one', () => {
    const all = Array.from({ length: 7 }, (_, i) => meta(`a${i}`, i * MIN));
    all.push(meta('n', 3 * HOUR, { name: 'Keep' }), meta('other', 5 * HOUR, { projectId: 'q' }));
    expect(planPrune(all, 'p', NOW, limits).sort()).toEqual(['a5', 'a6']);
  });

  it('thins old automatic versions to one an hour, then one a day', () => {
    const all = [
      meta('h1', 2 * DAY),
      meta('h2', 2 * DAY + 5 * MIN), // the hour before
      meta('h3', 2 * DAY - 5 * MIN), // same hour as h1
      meta('d1', 10 * DAY),
      meta('d2', 10 * DAY + 2 * HOUR), // same day as d1
      meta('d2n', 10 * DAY + 3 * HOUR, { name: 'Kept' }),
    ];
    const drop = planPrune(all, 'p', NOW, { ...limits, maxAutomatic: 50 });
    expect(drop).toEqual(['h1', 'd2']);
  });

  it('drops the oldest automatic versions of any project when over the total size', () => {
    const all = [
      meta('new', 0, { size: 400 }),
      meta('mid', HOUR, { size: 400, projectId: 'q' }),
      meta('old', 2 * HOUR, { size: 400, projectId: 'q' }),
    ];
    expect(planPrune(all, 'p', NOW, limits)).toEqual(['old']);
  });

  it('keeps the open project’s newest few and named ones even when they are over the size cap', () => {
    const all = [
      meta('a', 0, { size: 900 }),
      meta('b', HOUR, { size: 900 }),
      meta('c', 2 * HOUR, { size: 900 }),
      meta('n', 3 * HOUR, { size: 900, name: 'Big' }),
    ];
    expect(planPrune(all, 'p', NOW, limits)).toEqual(['c']);
  });
});

it('oldestHalf gives up older automatic versions only', () => {
  const all = [meta('a', 0), meta('b', 1), meta('c', 2), meta('n', 3, { name: 'x' })];
  expect(oldestHalf(all)).toEqual(['b', 'c']);
  expect(oldestHalf([])).toEqual([]);
});

it('cleanName gives one bounded line', () => {
  expect(cleanName('  before\n\tthe   move ')).toBe('before the move');
  expect(cleanName('x'.repeat(500))).toHaveLength(80);
});

it('titles a version by its name, else why it was taken', () => {
  expect(versionTitle(meta('a', 0, { reason: 'before-import' }))).toBe('Before an import');
  expect(versionTitle(meta('a', 0, { reason: 'before-import', name: 'v1' }))).toBe('v1');
});

it('fingerprint tells contents apart', () => {
  const b = (...n: number[]) => new Uint8Array(n);
  expect(fingerprint(b(1, 2))).toBe(fingerprint(b(1, 2)));
  expect(fingerprint(b(1, 2))).not.toBe(fingerprint(b(2, 1)));
});

it('groups by local day with friendly headings', () => {
  const now = new Date(2026, 5, 15, 12);
  const at = (d: number, h: number) => new Date(2026, 5, d, h).toISOString();
  const g = groupByDay(
    [at(15, 11), at(15, 1), at(14, 23), at(3, 9)].map((createdAt, i) => meta(`${i}`, 0, { createdAt })),
    now,
  );
  expect(g.map((x) => x.items.length)).toEqual([2, 1, 1]);
  expect(g.slice(0, 2).map((x) => x.label)).toEqual(['Today', 'Yesterday']);
});

describe('miniature', () => {
  it('draws the canvas: devices, links and a view around them', () => {
    const doc = createEmptyDocument('2026-01-01T00:00:00.000Z');
    const a = createDevice('router', 0, 0, 'L');
    const b = createDevice('switch', 400, 200, 'L');
    doc.devices.push(a, b);
    doc.links.push(createLink(a.id, b.id, 'L'));
    const m = miniature(doc);
    expect(m.nodes).toHaveLength(2);
    expect(m.lines).toHaveLength(1);
    expect(m.view[0]).toBeLessThan(0);
    expect(m.view[2]).toBeGreaterThan(400);
  });

  it('draws racks when the design is all racks, and bounds a huge design', () => {
    const doc = createEmptyDocument('2026-01-01T00:00:00.000Z');
    const rack = createRack('MDF');
    doc.racks.push(rack);
    doc.devices.push({ ...createDevice('switch', 0, 0, 'L'), rackId: rack.id, ru: 1, ruSpan: 1 });
    expect(miniature(doc)).toMatchObject({ frames: [[0, 0, 190, rack.ruHeight * 10]] });
    expect(miniature(doc).nodes).toHaveLength(1);

    const big = createEmptyDocument('2026-01-01T00:00:00.000Z');
    for (let i = 0; i < 2000; i++) big.devices.push(createDevice('router', i, i, 'L'));
    expect(miniature(big).nodes.length).toBeLessThanOrEqual(300);
    expect(miniature(big).view[2]).toBeGreaterThan(1900); // the whole extent, not a corner
  });

  it('has a sane view for an empty design', () => {
    expect(miniature(createEmptyDocument('2026-01-01T00:00:00.000Z')).view).toEqual([0, 0, 100, 66]);
  });
});
