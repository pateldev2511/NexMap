import { afterEach, describe, expect, it, vi } from 'vitest';
import { isNewerBuild } from './newerBuild';

const page = '/app/';
const running = 'https://nexmap.example/app/assets/index-Aa1.js';
const stored = (script: string) => ({ match: vi.fn(async () => new Response(`<script type="module" crossorigin src="${script}"></script>`)) });

describe('isNewerBuild', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is no when the stored page loads the script that is running', async () => {
    const caches = stored('/app/assets/index-Aa1.js');
    vi.stubGlobal('caches', caches);
    expect(await isNewerBuild(page, running)).toBe(false);
    expect(caches.match).toHaveBeenCalledWith(page);
  });

  it('is yes when it loads another one, also one whose name only begins or ends alike', async () => {
    for (const other of ['/app/assets/index-Bb2.js', '/app/assets/index-Aa1.js.map', '/x/app/assets/index-Aa1.js']) {
      vi.stubGlobal('caches', stored(other));
      expect(await isNewerBuild(page, running)).toBe(true);
    }
  });

  it('is yes when it cannot be told', async () => {
    vi.stubGlobal('caches', { match: async () => undefined });
    expect(await isNewerBuild(page, running)).toBe(true);
    vi.stubGlobal('caches', { match: () => Promise.reject(new DOMException('blocked', 'SecurityError')) });
    expect(await isNewerBuild(page, running)).toBe(true);
    vi.stubGlobal('caches', undefined);
    expect(await isNewerBuild(page, running)).toBe(true);
  });
});
