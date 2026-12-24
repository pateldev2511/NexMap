import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NexMapDocument } from '@/model/types';

vi.mock('./snapshots', () => ({
  saveSnapshot: vi.fn(async () => ({ ok: true, value: 'x' })),
  freeAutomaticSnapshots: vi.fn(async () => 0),
}));

import { createDevice, createEmptyDocument } from '@/model/schema';
import { useProjectStore } from '@/store/projectStore';
import { AUTO_INTERVAL_MS, startAutoSnapshots } from './autoSnapshot';
import { saveSnapshot } from './snapshots';

const NOW = '2026-01-01T00:00:00.000Z';
const s = () => useProjectStore.getState();
const saved = vi.mocked(saveSnapshot);
const reasons = () => saved.mock.calls.map((c) => c[1].reason);
const docWith = (n: number): NexMapDocument => {
  const d = createEmptyDocument(NOW);
  for (let i = 0; i < n; i++) d.devices.push(createDevice('router', i * 90, 0, 'L'));
  return d;
};
let stop: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  s().setReadOnly(false);
  s().newProject(NOW);
  saved.mockClear();
  stop = startAutoSnapshots();
});
afterEach(() => {
  stop();
  vi.useRealTimers();
});

describe('automatic versions', () => {
  it('keeps a project as opened, but not a blank one', () => {
    s().newProject(NOW);
    vi.advanceTimersByTime(3000);
    expect(reasons()).toEqual([]);
    s().loadDoc(docWith(1));
    vi.advanceTimersByTime(3000);
    expect(reasons()).toEqual(['opened']);
  });

  it('takes at most one per interval of editing, and none while nothing changes', () => {
    for (let i = 0; i < 5; i++) {
      s().addDeviceAt('router', i * 90, 0);
      vi.advanceTimersByTime(60_000);
    }
    expect(reasons()).toEqual([]);
    vi.advanceTimersByTime(AUTO_INTERVAL_MS);
    expect(reasons()).toEqual(['auto']);
    expect(saved.mock.calls[0]![0].devices).toHaveLength(5);
    vi.advanceTimersByTime(AUTO_INTERVAL_MS * 5);
    expect(reasons()).toEqual(['auto']);
  });

  it('keeps the design from before an import or template', () => {
    s().addDeviceAt('router', 0, 0);
    s().importObjects([createDevice('switch', 200, 0, 'L')], []);
    s().insertTemplate('home-lab');
    expect(reasons()[0]).toBe('before-import');
    expect(saved.mock.calls[0]![0].devices).toHaveLength(1);
  });

  it('writes nothing from a view-only tab', () => {
    s().addDeviceAt('router', 0, 0);
    s().setReadOnly(true);
    s().loadDoc(docWith(2));
    vi.advanceTimersByTime(AUTO_INTERVAL_MS * 2);
    expect(reasons()).toEqual([]);
  });
});
