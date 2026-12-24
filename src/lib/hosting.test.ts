// @vitest-environment node
import { readFileSync } from 'node:fs';
import { basePath } from '../../vite.config';

/** What the website at the root of nexmap.xyz takes from this repository (deploy/). */
const read = (path: string) => readFileSync(path, 'utf8');

describe('basePath', () => {
  it.each([
    [undefined, '/'],
    ['', '/'],
    ['/', '/'],
    ['/app/', '/app/'],
    ['app', '/app/'],
    ['/tools/nexmap', '/tools/nexmap/'],
  ])('%s becomes %s', (given, path) => expect(basePath(given)).toBe(path));
  it('refuses an address or anything else that is not a path', () => {
    for (const bad of ['https://nexmap.xyz/app/', '/a b/', '/app/?x']) expect(() => basePath(bad)).toThrow(/NEXMAP_BASE/);
  });
});

describe('deploy/app-headers', () => {
  /** `_headers` as path → its header lines. */
  const rules = (text: string) => {
    const out: Record<string, string[]> = {};
    let path = '';
    for (const line of text.split('\n')) {
      if (!line.trim() || line.startsWith('#')) continue;
      if (/^\s/.test(line)) out[path]!.push(line.trim());
      else out[(path = line)] = [];
    }
    return out;
  };
  it('are the rules of public/_headers, moved to /app/, and one for the website’s /sw.js', () => {
    const { '/sw.js': rootWorker, ...app } = rules(read('deploy/app-headers'));
    const moved = Object.fromEntries(Object.entries(rules(read('public/_headers'))).map(([p, h]) => [`/app${p}`, h]));
    expect(app).toEqual(moved);
    expect(rootWorker).toEqual(['Cache-Control: no-cache']);
  });
});

describe('deploy/root-sw.js', () => {
  it('deletes the old worker’s caches and nothing else, unregisters, and handles no requests', async () => {
    const on: Record<string, (e: { waitUntil(p: Promise<unknown>): void }) => void> = {};
    const names = ['nexmap-v1', 'nexmap-v2', 'nexmap-app-v1', 'someone-elses'];
    const deleted: string[] = [];
    const unregister = vi.fn(async () => true);
    const skipWaiting = vi.fn();
    // Given nothing else to reach: touching IndexedDB or localStorage would throw here.
    new Function('self', 'caches', read('deploy/root-sw.js'))(
      { addEventListener: (t: string, f: (typeof on)[string]) => (on[t] = f), skipWaiting, registration: { unregister } },
      { keys: async () => names, delete: async (n: string) => deleted.push(n) },
    );
    let done: Promise<unknown> = Promise.resolve();
    const event = { waitUntil: (p: Promise<unknown>) => (done = p) };
    on.install!(event);
    on.activate!(event);
    await done;
    expect(skipWaiting).toHaveBeenCalled();
    expect(unregister).toHaveBeenCalled();
    expect(deleted).toEqual(['nexmap-v1', 'nexmap-v2']);
    expect(Object.keys(on).sort()).toEqual(['activate', 'install']);
  });
});

describe('deploy/root-boot.js', () => {
  function boot({ standalone = false, worker = '' } = {}) {
    const replace = vi.fn();
    const register = vi.fn(async () => undefined);
    new Function('navigator', 'location', 'matchMedia', read('deploy/root-boot.js'))(
      { serviceWorker: { controller: worker ? { scriptURL: worker } : null, register } },
      { replace, search: '', hash: '' },
      () => ({ matches: standalone }),
    );
    return { replace, register };
  }
  it('does nothing for a new visitor, or one some other worker serves', () => {
    for (const worker of ['', 'https://nexmap.xyz/other.js']) {
      const { replace, register } = boot({ worker });
      expect(replace).not.toHaveBeenCalled();
      expect(register).not.toHaveBeenCalled();
    }
  });
  it('sends an installed app on to /app/', () => {
    expect(boot({ standalone: true }).replace).toHaveBeenCalledWith('/app/');
  });
  it('carries offline use over for someone the old worker served', () => {
    expect(boot({ worker: 'https://nexmap.xyz/sw.js' }).register).toHaveBeenCalledWith('/app/sw.js', { scope: '/app/' });
  });
});
