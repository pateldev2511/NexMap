import { expect, it } from 'vitest';
import { matchesSetting } from './settingsSearch';

it('matches every word, in any order and any field', () => {
  expect(matchesSetting('', 'Theme')).toBe(true);
  expect(matchesSetting('  speed ZOOM', 'Zoom speed', undefined)).toBe(true);
  expect(matchesSetting('dark', 'Theme', 'System follows your computer', 'dark light')).toBe(true);
  expect(matchesSetting('zoom volume', 'Zoom speed')).toBe(false);
});
