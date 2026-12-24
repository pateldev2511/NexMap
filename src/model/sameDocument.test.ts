import { expect, it } from 'vitest';
import { sameDocument } from './sameDocument';
import { createDevice, createEmptyDocument } from './schema';

const doc = () => {
  const d = createEmptyDocument('2026-01-01T00:00:00.000Z');
  d.project.id = 'p';
  d.devices = [{ ...createDevice('router', 0, 0, d.layers[0]!.id), id: 'r', name: 'R1' }];
  return d;
};
const reversed = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).reverse()) as T;

it('ignores key order and the stamps an autosave refreshes', () => {
  const a = doc();
  a.layers[0]!.id = 'L';
  a.devices[0]!.layerId = 'L';
  const b = reversed(structuredClone(a));
  b.devices = b.devices.map(reversed);
  b.project = { ...b.project, updatedAt: '2027-05-05T00:00:00.000Z' };
  b.appVersion = '9.9.9';
  delete a.enforcedRules;
  b.enforcedRules = []; // what saving adds
  expect(sameDocument(a, b)).toBe(true);
});

it('notices a renamed device', () => {
  const a = doc();
  const b = structuredClone(a);
  b.devices[0]!.name = 'R2';
  expect(sameDocument(a, b)).toBe(false);
});
