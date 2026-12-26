import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LAST_VERSION, newsDue, rememberVersion } from './due';
import { compareVersions, newsSince, partsOf, readBlocks, readNews, readSpans } from './notes';

const LOG = `# Changelog

Words before.

## [Unreleased]

- not yet

## [1.2.0] - 2026-03-02

One line that goes
on here.

### Racks

- **Bold: \`code\`** and more
  on the next line
  - under it

### Fixed

- a
- b

## 1.1.0

### Fixes

- c

## [1.0.0] - 2026-01-01

- first
`;

describe('reading the changelog', () => {
  const all = readNews(LOG);
  it('has every version with a number', () => {
    expect(all.map((n) => [n.version, n.date])).toEqual([['1.2.0', '2026-03-02'], ['1.1.0', ''], ['1.0.0', '2026-01-01']]);
  });
  it('splits what is new from what was fixed', () => {
    const { fresh, fixed } = partsOf(all[0]!);
    expect(fresh.map((b) => b.kind)).toEqual(['paragraph', 'heading', 'item', 'item']);
    expect(fresh[0]!.spans).toEqual([{ text: 'One line that goes on here.' }]);
    expect(fresh[2]!.spans).toEqual([{ text: 'Bold: ', bold: true }, { text: 'code', bold: true, code: true }, { text: ' and more on the next line' }]);
    expect(fixed.map((b) => b.spans[0]!.text)).toEqual(['a', 'b']);
    expect(partsOf(all[1]!).fixed).toHaveLength(1);
  });
  it('takes the versions that were skipped, the newest first, and not newer ones', () => {
    const versions = (before: string | null, now: string) => newsSince(all, before, now).map((n) => n.version);
    expect(versions('1.0.0', '1.2.0')).toEqual(['1.2.0', '1.1.0']);
    expect(versions('0.9.9', '1.1.0')).toEqual(['1.1.0', '1.0.0']);
    expect(versions(null, '1.2.0')).toEqual(['1.2.0']);
    expect(versions('nonsense', '1.2.0')).toEqual(['1.2.0']);
    expect(versions('1.2.0', '1.2.0')).toEqual([]);
    expect([compareVersions('0.10.0', '0.9.9') > 0, compareVersions('1.0.0', 'x')]).toEqual([true, 0]);
  });
  it('markup and foreign links are only words', () => {
    expect(readSpans('<img src=x onerror=alert(1)> [here](javascript:alert) [there](https://example.com) a‮b ** c')).toEqual(
      ['<img src=x onerror=alert(1)> ', 'here', ' ', 'there', ' ab ', '**', ' c'].map((text) => ({ text })),
    );
    const ours = 'https://github.com/NetBlueprints/nexmap-web';
    expect(readSpans(`[a](${ours}/issues/3)`)).toEqual([{ text: 'a', link: `${ours}/issues/3` }]);
    for (const bad of [`${ours}.evil.example/`, `${ours}/../x`, `${ours}/%2e%2E/x`]) expect(readSpans(`[a](${bad})`)).toEqual([{ text: 'a' }]);
    expect(readBlocks('')).toEqual([]);
  });
  it('the real one can be read: this version is in it, and no star or hash is left over', () => {
    const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
    const real = readNews(readFileSync('CHANGELOG.md', 'utf8'));
    expect(real[0]!.version).toBe(version);
    const texts = real.flatMap((n) => n.blocks.flatMap((b) => b.spans.filter((s) => !s.code).map((s) => s.text)));
    expect(texts.filter((t) => /\*\*|^#/.test(t))).toEqual([]);
  });
});

describe('when it is shown', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState(null, '', '/');
    localStorage.clear();
  });
  it('never at a first visit, once after an update, and after that not again', () => {
    expect(newsDue('1.2.0')).toBeNull();
    expect(rememberVersion('1.2.0')).toBe(true);
    expect(newsDue('1.2.0')).toBeNull();
    expect(newsDue('1.3.0')).toEqual({ before: '1.2.0' });
    rememberVersion('1.3.0');
    expect(newsDue('1.3.0')).toBeNull();
    // An old tab, or an old copy from the cache.
    expect(newsDue('1.1.0')).toBeNull();
    rememberVersion('1.1.0');
    expect(localStorage.getItem(LAST_VERSION)).toBe('1.3.0');
  });
  it('for somebody whose version did not write itself down yet', () => {
    localStorage.setItem('nexmap.mode', 'rack');
    expect(newsDue('1.2.0')).toEqual({ before: null });
  });
  it('waits where the address asks for something', () => {
    localStorage.setItem(LAST_VERSION, '1.0.0');
    for (const url of ['/?open=1', '/#x']) {
      window.history.replaceState(null, '', url);
      expect(newsDue('1.2.0')).toBe('later');
    }
    window.history.replaceState(null, '', '/');
    expect(newsDue('1.2.0')).toEqual({ before: '1.0.0' });
  });
  it('a full or blocked storage says so, so that nothing is shown at every start', () => {
    localStorage.setItem(LAST_VERSION, '1.0.0');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(rememberVersion('1.2.0')).toBe(false);
  });
});
