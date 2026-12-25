/** #76: IndexedDB read failures are reported, not swallowed as "no draft". */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createEmptyDocument, createRack } from '@/model/schema';
import { memoryIndexedDb } from '@/test/memoryIdb';

const NOW = '2026-01-01T00:00:00.000Z';

type Req = { result?: unknown; error?: unknown; onsuccess?: () => void; onerror?: () => void; onupgradeneeded?: () => void };

/** A fake indexedDB whose open and reads can be told to fail. */
function stubIdb(opts: { openFails?: () => boolean; readFails?: boolean; records?: unknown[] }) {
  const puts: unknown[] = [];
  const db = {
    objectStoreNames: { contains: () => true },
    transaction: () => {
      const tx: { oncomplete?: () => void; onabort?: () => void; error?: unknown; objectStore: () => unknown } = {
        objectStore: () => ({
          getAll: () => settle({ result: opts.records ?? [] }),
          get: () => settle({ result: undefined }),
          put: (d: unknown) => {
            puts.push(d);
            setTimeout(() => tx.oncomplete?.(), 0);
          },
        }),
      };
      return tx;
    },
  };
  function settle(r: Req): Req {
    setTimeout(() => {
      if (opts.readFails) {
        r.error = new Error('read blew up');
        r.onerror?.();
      } else r.onsuccess?.();
    }, 0);
    return r;
  }
  const open = vi.fn(() => {
    const req: Req = {};
    setTimeout(() => {
      if (opts.openFails?.()) {
        req.error = new Error('open blew up');
        req.onerror?.();
      } else {
        req.result = db;
        req.onsuccess?.();
      }
    }, 0);
    return req;
  });
  vi.stubGlobal('indexedDB', { open });
  return { open, puts };
}

beforeEach(() => {
  vi.resetModules(); // fresh module-level db promise per test
  localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

describe('draft reads', () => {
  it('a getAll error is ok:false, not an empty list', async () => {
    stubIdb({ readFails: true });
    const d = await import('./draft');
    const r = await d.readDrafts();
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/read blew up/);
  });

  it('a healthy empty store is ok:true with nothing', async () => {
    stubIdb({});
    const d = await import('./draft');
    expect(await d.readDrafts()).toEqual({ ok: true, value: [] });
    expect(await d.readDraft('p')).toEqual({ ok: true, value: null });
  });

  it('a failed open is not cached: the next read retries and succeeds', async () => {
    let fail = true;
    const { open } = stubIdb({ openFails: () => fail });
    const d = await import('./draft');
    expect((await d.readDrafts()).ok).toBe(false);
    fail = false;
    expect(await d.readDrafts()).toEqual({ ok: true, value: [] });
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('a database that cannot be read still offers what an unload left behind', async () => {
    stubIdb({ readFails: true });
    const d = await import('./draft');
    const doc = createEmptyDocument(NOW);
    doc.racks.push(createRack('R'));
    const draft = d.makeDraft(doc, 1, NOW);
    expect(d.stashDraftSync(draft)).toBe(true);
    await d.absorbStashedDrafts();
    expect(d.readStashedDraft(draft.projectId)).toEqual(draft);
    expect(await d.readDrafts()).toEqual({ ok: true, value: [draft] });
  });
});

describe('two tabs, one database', () => {
  const at = (n: number) => `2026-01-01T00:00:0${n}.000Z`;
  async function setup() {
    const idb = memoryIndexedDb('projectId');
    vi.stubGlobal('indexedDB', idb.indexedDB);
    const one = await import('./draft');
    vi.resetModules();
    const two = await import('./draft');
    const doc = createEmptyDocument(NOW);
    doc.racks.push(createRack('R'));
    return { ...idb, one, two, doc, id: doc.project.id };
  }

  it('an old leftover never replaces a newer autosave, whichever comes first', async () => {
    const { records, one, two, doc, id } = await setup();
    const older = one.makeDraft(doc, 1, at(1));
    const newer = one.makeDraft(doc, 2, at(2));
    await Promise.all([one.putDraftIfNewer(older), two.putDraft(newer)]);
    expect(records.get(id)).toEqual(newer);
    await Promise.all([two.putDraft(newer), one.putDraftIfNewer(older)]);
    expect(records.get(id)).toEqual(newer);
    await one.putDraftIfNewer(one.makeDraft(doc, 3, at(3)));
    expect(records.get(id)).toMatchObject({ generation: 3 });
  });

  it('two tabs starting together fold the same leftovers in once, and lose none', async () => {
    const { records, one, two, doc, id } = await setup();
    const other = createEmptyDocument(NOW);
    one.stashDraftSync(one.makeDraft(doc, 1, at(1)));
    one.stashDraftSync(one.makeDraft(other, 1, at(1)));
    await Promise.all([one.absorbStashedDrafts(), two.absorbStashedDrafts()]);
    expect([...records.keys()].sort()).toEqual([id, other.project.id].sort());
    expect(one.readStashedDrafts()).toEqual([]);
  });

  it('one that is left behind while the old one is being written stays', async () => {
    const { one, two, doc, id } = await setup();
    one.stashDraftSync(one.makeDraft(doc, 1, at(1)));
    const absorbing = one.absorbStashedDrafts();
    two.stashDraftSync(two.makeDraft(doc, 2, at(2)));
    await absorbing;
    expect(one.readStashedDraft(id)).toMatchObject({ generation: 2 });
    expect(await one.readDraft(id)).toMatchObject({ ok: true, value: { generation: 2 } });
  });

  it('discarding takes the leftover with it', async () => {
    const { records, one, doc, id } = await setup();
    await one.putDraft(one.makeDraft(doc, 1, at(1)));
    one.stashDraftSync(one.makeDraft(doc, 2, at(2)));
    expect(await one.deleteDraft(id)).toBe(true);
    expect(records.size).toBe(0);
    expect(await one.readDrafts()).toEqual({ ok: true, value: [] });
  });
});
