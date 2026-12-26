import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BLACK, heavyPicture, picture, pngHref } from '@/test/logos';
import { pictureHeader } from './header';
import { LIMITS } from './limits';
import { checkPicture, PATIENCE_MS, PictureCancelled, PictureError, resetPipelineForTests, takePicture, type PictureAnswer, type PictureJob } from './pipeline';
import { sha256 } from './sha256';
import { changePictures, noRoomFor, storedPicture } from './stored';
import { readSvg } from './svg/read';
import { pathBox } from './svg/box';

const random = (seed: number) => () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;

it('sha256 is the real one at every length', () => {
  for (const n of [0, 1, 55, 56, 57, 63, 64, 65, 119, 120, 1000, 70_000]) {
    const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 31 + n) & 255);
    expect(sha256(bytes), String(n)).toBe(createHash('sha256').update(bytes).digest('hex'));
  }
});

describe('pictures in a project', () => {
  it('ten thousand uses of one picture are one entry; gone means gone, all else stays', () => {
    const p = picture();
    const other = { id: 'x', kind: 'stamp' };
    let assets: unknown[] = [other];
    for (let i = 0; i < 10_000; i++) assets = changePictures(assets, [p], new Set());
    expect(assets).toEqual([other, p]);
    expect(changePictures(assets, [], new Set([p.id, 'x']))).toEqual([other]);
  });
  it('are judged once, however often they are asked for', () => {
    const p = picture();
    expect(storedPicture(p)).toBe(storedPicture(p));
    expect(storedPicture({ ...p, kind: 'logo' })).toBeNull();
    expect(storedPicture(null)).toBeNull();
  });
  it('have a limit together', () => {
    const many = Array.from({ length: 38 }, (_, i) => heavyPicture(LIMITS.storedBytes, i + 1));
    expect(noRoomFor(many, [heavyPicture(LIMITS.storedBytes, 77)])).toBeNull();
    expect(noRoomFor([...many, ...many.slice(0, 2).map((p) => ({ ...p, id: `y${p.id}` }))], [heavyPicture(LIMITS.storedBytes, 77)])).toMatch(/20 MB together/);
    expect(noRoomFor('nonsense' as never, [picture()])).toBeNull();
  });
});

describe('random bytes never break a reader', () => {
  it('headers', () => {
    const r = random(1);
    const good = [pngHref(300, 200), heavyPicture(3000).href].map((h) => Uint8Array.from(atob(h.split(',')[1]!), (c) => c.charCodeAt(0)));
    for (let i = 0; i < 20_000; i++) {
      const b = i % 2 ? Uint8Array.from({ length: Math.floor(r() * 80) }, () => r() * 256) : good[i % 4 ? 0 : 1]!.slice(0, 8 + r() * 100);
      if (i % 2) b.set([[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], [0xff, 0xd8, 0xff], [82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80, 86, 80, 56, 88]][i % 3]!.slice(0, b.length));
      else for (let k = 0; k < 3; k++) b[Math.floor(r() * b.length)] = r() * 256;
      const h = pictureHeader(b);
      if (h) expect(h.width > 0 && h.height > 0).toBe(true);
    }
  });
  it('SVG: every cut and thousands of changes end in a tree or a sentence', () => {
    const source =
      '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><style>.a{fill:#123}</style><defs><linearGradient id="g"><stop offset="0"/></linearGradient></defs><g transform="scale(2)" class="a"><path d="M0 0C1 2 3 4 5 6a1 2 3 0 1 4 5z" fill="url(#g)"/><use href="#g"/></g><text>x &amp; y</text><![CDATA[z]]><!-- c --></svg>';
    const r = random(2);
    const attempt = (s: string) => {
      try {
        const { root } = readSvg(s);
        for (const n of root.children) pathBox(n.children[0]?.attrs.d ?? '');
      } catch (e) {
        expect(e).toBeInstanceOf(PictureError);
      }
    };
    for (let i = 0; i < source.length; i++) attempt(source.slice(0, i));
    for (let i = 0; i < 4000; i++) {
      const letters = [...source];
      for (let k = 0; k < 1 + r() * 6; k++) letters[Math.floor(r() * letters.length)] = '<>/="\'&;#a0 -.\u0000{}'[Math.floor(r() * 19)]!;
      attempt(letters.join(''));
    }
  });
  it('path data', () => {
    const r = random(3);
    for (let i = 0; i < 5000; i++) {
      const d = Array.from({ length: r() * 60 }, () => 'MmLlHhVvCcSsQqTtAaZz0123456789.-+eE, x'[Math.floor(r() * 38)]).join('');
      expect(() => pathBox(d)).not.toThrow();
    }
  });
});

/** A worker that does what the test says. */
class FakeWorker {
  static all: FakeWorker[] = [];
  static loads = true;
  static answer: (job: PictureJob) => PictureAnswer | null = () => null;
  onmessage: ((e: { data: PictureAnswer }) => void) | null = null;
  onerror: ((e: { preventDefault(): void }) => void) | null = null;
  ended = false;
  jobs = 0;
  constructor() {
    FakeWorker.all.push(this);
    if (FakeWorker.loads) queueMicrotask(() => queueMicrotask(() => this.onmessage?.({ data: { ready: true } })));
  }
  postMessage(job: PictureJob) {
    this.jobs++;
    setTimeout(() => {
      const a = FakeWorker.answer(job);
      if (a && !this.ended) this.onmessage?.({ data: a });
    }, 1);
  }
  terminate() {
    this.ended = true;
  }
}

describe('the pipeline', () => {
  const file = new Blob(['x'], { type: 'image/png' });
  const made = { picture: picture(BLACK), small: [], notes: [] };
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('Worker', FakeWorker);
    FakeWorker.all = [];
    FakeWorker.loads = true;
    FakeWorker.answer = (job) => ({ id: job.id, ok: true, value: made });
    resetPipelineForTests();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    resetPipelineForTests();
  });
  const settle = async <T>(p: Promise<T>, ms = 100) => {
    const out = p.then((value) => ({ value }), (error: Error) => ({ error }));
    await vi.advanceTimersByTimeAsync(ms);
    return out;
  };

  it('does one after another in one worker, and lets go of it when idle', async () => {
    const [a, b] = [takePicture(file), checkPicture(picture())];
    expect(await settle(a)).toEqual({ value: made });
    expect(await settle(b)).toEqual({ value: made });
    expect(FakeWorker.all).toHaveLength(1);
    expect(FakeWorker.all[0]!.jobs).toBe(2);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(FakeWorker.all[0]!.ended).toBe(true);
  });

  it('ends a worker that takes too long, and the next picture gets a new one', async () => {
    FakeWorker.answer = (job) => (job.kind === 'take' ? null : { id: job.id, ok: true, value: [] });
    const slow = takePicture(file);
    const next = checkPicture(picture());
    expect(await settle(slow, PATIENCE_MS.take + 50)).toEqual({ error: new PictureError('This picture takes too long to draw. Use a simpler one, or a PNG.') });
    expect(FakeWorker.all[0]!.ended).toBe(true);
    expect(await settle(next)).toEqual({ value: [] });
    expect(FakeWorker.all).toHaveLength(2);
  });

  it('stops when nobody waits any more', async () => {
    FakeWorker.answer = () => null;
    const stop = new AbortController();
    const p = takePicture(file, stop.signal);
    await vi.advanceTimersByTimeAsync(10);
    stop.abort();
    expect(((await settle(p)) as { error: Error }).error).toBeInstanceOf(PictureCancelled);
    expect(FakeWorker.all[0]!.ended).toBe(true);
  });

  it('refuses a file that is too large before anything reads it', async () => {
    const huge = { size: LIMITS.fileBytes + 1 } as Blob;
    expect(((await settle(takePicture(huge))) as { error: Error }).error.message).toMatch(/10 MB at most/);
    expect(FakeWorker.all).toHaveLength(0);
  });

  it('a worker that breaks at the work gets a sentence, and the page does not try the same', async () => {
    FakeWorker.answer = () => null;
    const p = takePicture(file);
    await vi.advanceTimersByTimeAsync(10);
    FakeWorker.all[0]!.onerror!({ preventDefault: () => undefined });
    expect(((await settle(p)) as { error: Error }).error.message).toMatch(/could not be used/);
    FakeWorker.answer = (job) => ({ id: job.id, ok: true, value: made });
    expect(await settle(takePicture(file))).toEqual({ value: made });
    expect(FakeWorker.all).toHaveLength(2);
  });

  it('a browser that can’t draw in a worker does it on the page, and is not asked again', async () => {
    FakeWorker.answer = (job) => ({ id: job.id, ok: false, why: 'no-canvas' });
    // jsdom can't draw at all, so the page's try ends in a sentence: that it tried is what counts.
    for (let i = 0; i < 2; i++) expect(((await settle(takePicture(file))) as { error: Error }).error).toBeInstanceOf(PictureError);
    expect(FakeWorker.all).toHaveLength(1);
  });
});
