import { beforeEach, expect, it } from 'vitest';
import { lastDesigner, MAX_REMEMBERED, rememberDesigner } from './lastDesigner';

beforeEach(() => localStorage.clear());

it('remembers the last designer of each project', () => {
  expect(lastDesigner('a')).toBeNull();
  rememberDesigner('a', 'rack');
  rememberDesigner('b', 'network');
  expect([lastDesigner('a'), lastDesigner('b')]).toEqual(['rack', 'network']);
  rememberDesigner('a', 'network');
  expect(lastDesigner('a')).toBe('network');
});

it('forgets the oldest, and shrugs off a damaged value', () => {
  for (let i = 0; i <= MAX_REMEMBERED; i++) rememberDesigner(`p${i}`, 'rack');
  expect(lastDesigner('p0')).toBeNull();
  expect(lastDesigner('p1')).toBe('rack');
  for (const bad of ['{', '{}', '[["x","kitchen"],[1,"rack"],null]']) {
    localStorage.setItem('nexmap.lastDesigners', bad);
    expect(lastDesigner('x')).toBeNull();
    rememberDesigner('x', 'rack');
    expect(lastDesigner('x')).toBe('rack');
  }
});
