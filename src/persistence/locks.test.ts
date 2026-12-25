/** One editor per project across tabs. Two holds here stand for two tabs. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeLocks, removeFakeLocks, type FakeLocks } from '@/test/fakeLocks';
import { holdProject, projectsInUse } from './locks';

let locks: FakeLocks;
beforeEach(() => {
  locks = installFakeLocks();
});
afterEach(removeFakeLocks);

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('holdProject', () => {
  it('different projects are held side by side; the same one only once', async () => {
    const a = holdProject('a');
    const b = holdProject('b');
    expect(await Promise.all([a.first, b.first])).toEqual([true, true]);
    const again = holdProject('a');
    expect(await again.first).toBe(false);
    expect([a.held, b.held, again.held]).toEqual([true, true, false]);
    expect(await projectsInUse()).toEqual(new Set(['a', 'b']));
  });

  it('exactly one of many tabs asking at the same moment gets it', async () => {
    const tabs = Array.from({ length: 8 }, () => holdProject('a'));
    const got = await Promise.all(tabs.map((t) => t.first));
    expect(got.filter(Boolean)).toHaveLength(1);
    // …and as each closes, exactly one of the rest takes over, never two.
    for (let left = 7; left > 0; left--) {
      await tabs.find((t) => t.held)!.release();
      await settle();
      expect(tabs.filter((t) => t.held)).toHaveLength(1);
    }
  });

  it('promotes the tab that waits, once, and only after the holder let go', async () => {
    const a = holdProject('p');
    await a.first;
    const promoted = vi.fn();
    const b = holdProject('p', promoted);
    expect(await b.first).toBe(false);
    await settle();
    expect(promoted).not.toHaveBeenCalled();
    await a.release();
    await settle();
    expect(promoted).toHaveBeenCalledTimes(1);
    expect([a.held, b.held]).toEqual([false, true]);
  });

  it('a tab that stops waiting is never promoted, and does not hold up the next one', async () => {
    const a = holdProject('p');
    await a.first;
    const promoted = vi.fn();
    const quitter = holdProject('p', promoted);
    const patient = holdProject('p');
    await Promise.all([quitter.first, patient.first]);
    await quitter.release();
    await a.release();
    await settle();
    expect(promoted).not.toHaveBeenCalled();
    expect(patient.held).toBe(true);
  });

  it('letting go and asking again in the same tab does not look like another tab', async () => {
    const a = holdProject('p');
    void a.release(); // before it was even granted, as React's StrictMode does
    const b = holdProject('p');
    void b.release();
    const c = holdProject('p');
    expect(await c.first).toBe(true);
    expect(await a.first).toBe(false);
  });

  it('keeps clear of a tab that still runs the version with one lock for everything', async () => {
    let close!: () => void;
    void locks.request('nexmap-writer', { mode: 'exclusive' }, () => new Promise((r) => (close = r)));
    await settle();
    const mine = holdProject('p');
    expect(await mine.first).toBe(false);
    close();
    await settle();
    expect(mine.held).toBe(true);
    // The other way round, the old version waits for every new tab.
    let old = false;
    void locks.request('nexmap-writer', { mode: 'exclusive' }, async () => void (old = true));
    await settle();
    expect(old).toBe(false);
    await mine.release();
    await settle();
    expect(old).toBe(true);
  });

  it('grants every tab where Web Locks are missing or refuse to work', async () => {
    removeFakeLocks();
    expect(await holdProject('p').first).toBe(true);
    expect(await projectsInUse()).toEqual(new Set());
    installFakeLocks().request = () => Promise.reject(new DOMException('no', 'SecurityError'));
    const h = holdProject('p');
    expect(await h.first).toBe(true);
    await h.release();
  });
});
