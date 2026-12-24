import { describe, expect, it } from 'vitest';
import { keys } from './platform';

describe('keys', () => {
  it('spells Mac symbols out everywhere else', () => {
    expect(keys('⌘C', false)).toBe('Ctrl+C');
    expect(keys('⌘⇧Z', false)).toBe('Ctrl+Shift+Z');
    expect(keys('⌫', false)).toBe('Delete');
  });
  it('leaves them alone on a Mac', () => {
    expect(keys('⌘⇧Z', true)).toBe('⌘⇧Z');
  });
});
