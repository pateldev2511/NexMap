import { expect, it } from 'vitest';
import { createDevice } from '@/model/schema';
import { onBeforeBigEdit, useProjectStore } from './projectStore';

it('merged and Visio imports keep a version first, like every other import', () => {
  const s = () => useProjectStore.getState();
  s().newProject('2026-01-01T00:00:00.000Z');
  const seen: { reason: string; devices: number }[] = [];
  const off = onBeforeBigEdit((reason) => seen.push({ reason, devices: s().devicesAll().length }));
  s().applyMerge({
    devices: [createDevice('router', 0, 0, s().defaultLayerId())],
    links: [], vlans: [], devicePatches: [], linkPatches: [], vlanPatches: [],
  });
  off();
  expect(seen).toEqual([{ reason: 'before-import', devices: 0 }]);
});
