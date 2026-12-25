/**
 * Document lifecycle (#17, #18, #19, #24, #53): the file binding belongs to one
 * document identity, a save marks clean only the revision it wrote, a replace is
 * confirmed after the file validates, a pending autosave is flushed before a
 * swap or unload, and a read-only tab neither writes nor deletes drafts.
 *
 * jsdom has no IndexedDB, so the draft store's IO is mocked (its pure parts are
 * real); the File System Access picker and handles are faked in memory.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { DraftRecord } from './draft';

const h = vi.hoisted(() => {
  const state = {
    picker: (async () => {
      throw new Error('no picker set');
    }) as (opts?: unknown) => Promise<unknown>,
  };
  // Present before fsaccess loads, so canWriteBack is true (a Chromium-like browser).
  (globalThis as unknown as { showSaveFilePicker: unknown }).showSaveFilePicker = (o: unknown) =>
    state.picker(o);
  return state;
});

vi.mock('./draft', async (importOriginal) => {
  const real = await importOriginal<typeof import('./draft')>();
  return {
    ...real,
    putDraft: vi.fn(async () => ({ ok: true as const })),
    readDrafts: vi.fn(async () => ({ ok: true as const, value: [] as DraftRecord[] })),
    readDraft: vi.fn(async () => ({ ok: true as const, value: null })),
    deleteDraft: vi.fn(async () => true),
    absorbStashedDrafts: vi.fn(async () => {}),
    stashDraftSync: vi.fn(() => true),
  };
});

import * as draft from './draft';
import { usePersistence } from './usePersistence';
import { useProjectStore } from '@/store/projectStore';
import { createEmptyDocument, SCHEMA_VERSION } from '@/model/schema';
import { installFakeLocks, removeFakeLocks } from '@/test/fakeLocks';
import { holdProject, projectsInUse, type ProjectHold } from './locks';

const NOW = '2026-01-01T00:00:00.000Z';
const s = () => useProjectStore.getState();
const putDraft = vi.mocked(draft.putDraft);

/** In-memory disk: file name → bytes, written on close (like a real writable). */
const disk = new Map<string, string>();
function fakeHandle(name: string, gate?: Promise<void>) {
  return {
    name,
    async createWritable() {
      let buf = '';
      return {
        async write(d: string) {
          buf = d;
        },
        async close() {
          if (gate) await gate;
          disk.set(name, buf);
        },
      };
    },
    async getFile() {
      return new File([disk.get(name) ?? ''], name);
    },
  };
}

function rename(to: string) {
  act(() => s().renameProject(s().projectName, to));
}

function render() {
  return renderHook(() => usePersistence());
}

/** What the database holds, for the hook to find. */
function stored(...drafts: DraftRecord[]) {
  vi.mocked(draft.readDrafts).mockResolvedValue({ ok: true, value: drafts });
  vi.mocked(draft.readDraft).mockImplementation(async (id) => ({
    ok: true,
    value: drafts.find((d) => d.projectId === id) ?? null,
  }));
}

/** Another tab that has a project open. */
async function otherTab(projectId: string): Promise<ProjectHold> {
  const hold = holdProject(projectId);
  await hold.first;
  return hold;
}
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

const openId = () => s().getDocument().project.id;

function docText(name: string): string {
  const doc = createEmptyDocument(NOW);
  doc.project = { ...doc.project, name };
  return JSON.stringify(doc);
}

beforeEach(() => {
  disk.clear();
  vi.clearAllMocks();
  stored();
  installFakeLocks();
  act(() => {
    s().newProject(NOW);
    s().setReadOnly(false);
  });
});
afterEach(() => {
  cleanup();
  removeFakeLocks();
  vi.useRealTimers();
});

describe('file identity (#17)', () => {
  it('Save A → New → Save asks for a new file and leaves A byte-for-byte', async () => {
    const { result } = render();
    rename('Branch office');
    h.picker = vi.fn(async () => fakeHandle('A.nexmap'));
    await act(() => result.current.save());
    const a = disk.get('A.nexmap')!;
    expect(a).toContain('"name": "Branch office"');
    expect(result.current.fileName).toBe('A.nexmap');

    act(() => s().newProject(NOW));
    expect(result.current.fileName).toBeNull(); // the binding left with project A

    // Cancelling the new picker writes nothing anywhere.
    h.picker = vi.fn(async () => {
      throw new DOMException('cancelled', 'AbortError');
    });
    await act(() => result.current.save());
    expect(h.picker).toHaveBeenCalledTimes(1);
    expect(disk.get('A.nexmap')).toBe(a);

    h.picker = vi.fn(async () => fakeHandle('B.nexmap'));
    await act(() => result.current.save());
    expect(disk.get('A.nexmap')).toBe(a);
    expect(disk.get('B.nexmap')).toContain('"name": "Untitled NexMap Project"');
  });

  it('repeated Save within A writes back to A without a picker', async () => {
    const { result } = render();
    h.picker = vi.fn(async () => fakeHandle('A.nexmap'));
    await act(() => result.current.save());
    rename('Second save');
    await act(() => result.current.save());
    expect(h.picker).toHaveBeenCalledTimes(1);
    expect(disk.get('A.nexmap')).toContain('"name": "Second save"');
    expect(s().dirty).toBe(false);
  });

  it('opening a file from the picker binds it; a template or recovery load drops it', async () => {
    const { result } = render();
    await act(async () => {
      await result.current.openFile({ text: docText('Opened'), handle: fakeHandle('O.nexmap') as never, fileName: 'O.nexmap' });
    });
    expect(result.current.fileName).toBe('O.nexmap');
    act(() => s().loadDoc(createEmptyDocument(NOW))); // e.g. a template pick
    expect(result.current.fileName).toBeNull();
  });
});

describe('save completion is tied to identity + revision (#18)', () => {
  it('an edit made while the write is pending stays unsaved', async () => {
    const { result } = render();
    rename('Branch office');
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    h.picker = vi.fn(async () => fakeHandle('A.nexmap', gate));
    let saving!: Promise<boolean>;
    act(() => {
      saving = result.current.save();
    });
    await waitFor(() => expect(h.picker).toHaveBeenCalled());
    rename('Edited during save');
    release();
    let saved = true;
    await act(async () => {
      saved = await saving;
    });
    expect(saved).toBe(false);
    expect(disk.get('A.nexmap')).toContain('"name": "Branch office"');
    expect(s().projectName).toBe('Edited during save');
    expect(s().dirty).toBe(true);
    // The next save writes the later edit and only then is it clean.
    await act(() => result.current.save());
    expect(disk.get('A.nexmap')).toContain('"name": "Edited during save"');
    expect(s().dirty).toBe(false);
  });

  it('overlapping saves run in order, so the newest content lands last', async () => {
    const { result } = render();
    h.picker = vi.fn(async () => fakeHandle('A.nexmap'));
    await act(() => result.current.save());
    rename('one');
    let p1!: Promise<boolean>, p2!: Promise<boolean>;
    act(() => {
      p1 = result.current.save();
    });
    rename('two');
    act(() => {
      p2 = result.current.save();
    });
    await act(async () => {
      await Promise.all([p1, p2]);
    });
    expect(disk.get('A.nexmap')).toContain('"name": "two"');
    expect(s().dirty).toBe(false);
  });

  it('switching projects while the picker is open does not bind the old save to the new project', async () => {
    const { result } = render();
    rename('Project A');
    let pick!: (h: unknown) => void;
    h.picker = vi.fn(() => new Promise((r) => (pick = r)));
    let saving!: Promise<boolean>;
    act(() => {
      saving = result.current.save();
    });
    await waitFor(() => expect(h.picker).toHaveBeenCalled());
    act(() => s().newProject(NOW)); // project B
    rename('Project B');
    pick(fakeHandle('A.nexmap'));
    await act(async () => {
      expect(await saving).toBe(false);
    });
    expect(disk.get('A.nexmap')).toContain('"name": "Project A"'); // what was open when Save began
    expect(result.current.fileName).toBeNull();
    expect(s().dirty).toBe(true); // B is still unsaved
    // B's own save asks for its own file rather than reusing A's.
    h.picker = vi.fn(async () => fakeHandle('B.nexmap'));
    await act(() => result.current.save());
    expect(h.picker).toHaveBeenCalledTimes(1);
    expect(disk.get('A.nexmap')).toContain('"name": "Project A"');
  });
});

describe('replacing a dirty project (#19, #26)', () => {
  it('a cancelled replace keeps the project, its history and its file', async () => {
    const { result } = render();
    h.picker = vi.fn(async () => fakeHandle('A.nexmap'));
    await act(() => result.current.save());
    rename('Mine');
    const confirm = vi.fn(async () => false);
    let ok = true;
    await act(async () => {
      ok = await result.current.openText(docText('Replacement'), confirm);
    });
    expect(ok).toBe(false);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(s().projectName).toBe('Mine');
    expect(s().canUndo).toBe(true);
    expect(s().dirty).toBe(true);
    expect(result.current.fileName).toBe('A.nexmap');
  });

  it('an invalid file is refused before anything is asked or replaced', async () => {
    const { result } = render();
    rename('Mine');
    const confirm = vi.fn(async () => true);
    const bad = JSON.stringify({ schemaVersion: SCHEMA_VERSION, project: {}, devices: [], links: [] });
    await act(async () => {
      expect(await result.current.openText(bad, confirm)).toBe(false);
    });
    expect(confirm).not.toHaveBeenCalled();
    expect(result.current.error).toMatch(/project\.id/);
    expect(s().projectName).toBe('Mine');
    expect(s().canUndo).toBe(true);
    await act(async () => {
      expect(await result.current.openText('{ nope', confirm)).toBe(false);
    });
    await act(async () => {
      expect(
        await result.current.openText(
          JSON.stringify({ ...createEmptyDocument(NOW), schemaVersion: SCHEMA_VERSION + 1 }),
          confirm,
        ),
      ).toBe(false);
    });
    expect(confirm).not.toHaveBeenCalled();
    expect(s().projectName).toBe('Mine');
  });

  it('inside the debounce window, a cancelled replace keeps the edit and it still autosaves', async () => {
    vi.useFakeTimers();
    const { result } = render();
    rename('Typed just now');
    await act(async () => {
      await result.current.openText(docText('Replacement'), async () => false);
    });
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(putDraft).toHaveBeenCalledTimes(1);
    expect(putDraft.mock.calls[0]![0].name).toBe('Typed just now');
  });

  it('Discard drops the pending autosave instead of flushing it', async () => {
    vi.useFakeTimers();
    const { result } = render();
    rename('Discard me');
    await act(async () => {
      await result.current.openText(docText('Replacement'), async () => {
        result.current.dropPendingAutosave();
        return true;
      });
    });
    expect(s().projectName).toBe('Replacement');
    expect(putDraft.mock.calls.map((c) => c[0].name)).not.toContain('Discard me');
  });
});

describe('pending autosave (#53)', () => {
  it('a document swap flushes the outgoing edit, not the incoming project', async () => {
    vi.useFakeTimers();
    render();
    rename('Last edit');
    const projectId = s().getDocument().project.id;
    await act(async () => s().loadDoc(createEmptyDocument(NOW)));
    expect(putDraft).toHaveBeenCalledTimes(1);
    expect(putDraft.mock.calls[0]![0]).toMatchObject({ projectId, name: 'Last edit' });
  });

  it('hiding the page flushes; unload also stashes synchronously', async () => {
    vi.useFakeTimers();
    render();
    rename('Hidden');
    const vis = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    vis.mockRestore();
    expect(putDraft).toHaveBeenCalledTimes(1);
    expect(putDraft.mock.calls[0]![0].name).toBe('Hidden');

    rename('Reloaded');
    putDraft.mockImplementationOnce(() => new Promise(() => {})); // torn down mid-write
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(vi.mocked(draft.stashDraftSync)).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Reloaded' }),
    );
  });

  it.each([['before', 1], ['after', 2]])('still puts it aside when the browser stops the page %s the write has begun', (_, cut) => {
    vi.useFakeTimers();
    render();
    rename('Cut off');
    putDraft.mockImplementation(() => new Promise(() => {}));
    // Firefox ends whatever script runs as it leaves; an error that ends a listener is the same here.
    const quiet = (e: Event) => e.preventDefault();
    window.addEventListener('error', quiet);
    const stop = () => {
      throw new Error('stopped');
    };
    const real = s().getDocument;
    if (cut === 1) {
      let stopped = false;
      useProjectStore.setState({
        getDocument: () => {
          if (stopped) return real();
          stopped = true;
          return stop();
        },
      });
    } else vi.mocked(draft.stashDraftSync).mockImplementationOnce(stop);
    act(() => void window.dispatchEvent(new Event('pagehide')));
    useProjectStore.setState({ getDocument: real });
    window.removeEventListener('error', quiet);
    putDraft.mockResolvedValue({ ok: true });
    expect(vi.mocked(draft.stashDraftSync)).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'Cut off' }));
  });

  it('beforeunload warns only when the pending edit cannot be stashed', async () => {
    vi.useFakeTimers();
    render();
    rename('Unsaved');
    const ok = new Event('beforeunload', { cancelable: true });
    await act(async () => {
      window.dispatchEvent(ok);
    });
    expect(ok.defaultPrevented).toBe(false);

    rename('Still unsaved');
    putDraft.mockImplementationOnce(() => new Promise(() => {})); // never commits
    vi.mocked(draft.stashDraftSync).mockReturnValueOnce(false);
    const warn = new Event('beforeunload', { cancelable: true });
    act(() => {
      window.dispatchEvent(warn);
    });
    expect(warn.defaultPrevented).toBe(true);
  });

  it('a failed write is reported and still stashed on unload', async () => {
    vi.useFakeTimers();
    const { result } = render();
    putDraft.mockResolvedValueOnce({ ok: false, reason: 'error', message: 'disk said no' });
    rename('Will fail');
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    expect(result.current.status).toBe('error');
    expect(result.current.error).toBe('disk said no');
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(vi.mocked(draft.stashDraftSync)).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Will fail' }),
    );
  });
});

function draftOf(name: string, projectId: string, updatedAt: string): DraftRecord {
  const doc = createEmptyDocument(NOW);
  doc.project = { ...doc.project, id: projectId, name };
  doc.racks.push({ id: 'r', name: 'MDF', ruHeight: 42 });
  return draft.makeDraft(doc, 1, updatedAt);
}

describe('the same project in a second tab (#24)', () => {
  it('is view-only: no autosave, no discarding; then it takes over with the newer draft', async () => {
    const other = await otherTab('p1');
    stored(draftOf('From tab one', 'p1', '2026-01-01T00:00:00.000Z'));
    const { result } = render();
    await waitFor(() => expect(result.current.recoverable).toHaveLength(1));
    expect(result.current.recoverable[0]!.inUse).toBe(true);
    expect(result.current.readOnly).toBe(false); // its own, empty project is free to edit

    await act(() => result.current.discardDraft('p1'));
    expect(draft.deleteDraft).not.toHaveBeenCalled();
    expect(result.current.recoverable).toHaveLength(1);

    putDraft.mockClear();
    await act(async () => expect(await result.current.recover('p1')).toBe(true));
    expect(s().projectName).toBe('From tab one');
    expect(result.current.readOnly).toBe(true);
    expect(result.current.status).toBe('readonly');
    expect(s().dirty).toBe(false);
    vi.useFakeTimers();
    await act(() => vi.advanceTimersByTimeAsync(2000));
    vi.useRealTimers();
    expect(putDraft.mock.calls.map((c) => c[0].projectId)).not.toContain('p1');

    // Tab one kept working after this tab opened; then it closed.
    stored(draftOf('Edited later in tab one', 'p1', '2026-01-02T00:00:00.000Z'));
    await act(() => other.release());
    await waitFor(() => expect(result.current.readOnly).toBe(false));
    expect(s().projectName).toBe('Edited later in tab one');
    expect(result.current.status).not.toBe('readonly');
    expect(result.current.notice).toMatch(/latest autosave/);
  });

  it('stays view-only until the other tab\'s work has arrived, and for good if it cannot be read', async () => {
    const other = await otherTab('p1');
    stored(draftOf('Mine', 'p1', NOW));
    const { result } = render();
    await waitFor(() => expect(result.current.recoverable).toHaveLength(1));
    await act(() => result.current.recover('p1'));
    let answer!: (r: { ok: false; message: string }) => void;
    vi.mocked(draft.readDraft).mockReturnValueOnce(new Promise((r) => (answer = r)));
    await act(() => other.release());
    await settle();
    expect(result.current.readOnly).toBe(true); // promoted, but not up to date yet
    await act(async () => answer({ ok: false, message: 'boom' }));
    expect(result.current.readOnly).toBe(true);
    expect(result.current.notice).toMatch(/stays view-only so that nothing is overwritten/);
  });

  it('an old file of that project opened here takes the other tab\'s autosave when that tab closes', async () => {
    const other = await otherTab('p1');
    const { result } = render();
    await settle();
    const file = { ...draftOf('Old file', 'p1', NOW).doc };
    await act(async () => expect(await result.current.openText(JSON.stringify(file))).toBe(true));
    expect(result.current.readOnly).toBe(true);
    // Autosaved long before the file was opened here, and still work that is nowhere else.
    stored(draftOf('Unsaved in tab one', 'p1', '2020-01-01T00:00:00.000Z'));
    await act(() => other.release());
    await waitFor(() => expect(result.current.readOnly).toBe(false));
    expect(s().projectName).toBe('Unsaved in tab one');
  });

  it('once it has taken over, a file of the project opens as usual, and stays editable', async () => {
    const other = await otherTab('p1');
    stored(draftOf('Theirs', 'p1', NOW));
    const { result } = render();
    await waitFor(() => expect(result.current.recoverable).toHaveLength(1));
    await act(() => result.current.recover('p1'));
    await act(() => other.release());
    await waitFor(() => expect(result.current.readOnly).toBe(false));
    const file = draftOf('Opened on purpose', 'p1', NOW).doc;
    await act(async () => expect(await result.current.openText(JSON.stringify(file))).toBe(true));
    await settle();
    expect(result.current.readOnly).toBe(false);
    expect(s().projectName).toBe('Opened on purpose');
  });

  it('a double click on Recover does not lock the tab out of its own project', async () => {
    stored(draftOf('Mine', 'p1', NOW));
    const { result } = render();
    await waitFor(() => expect(result.current.recoverable).toHaveLength(1));
    await act(async () => void (await Promise.all([result.current.recover('p1'), result.current.recover('p1')])));
    await settle();
    expect(s().projectName).toBe('Mine');
    expect(result.current.readOnly).toBe(false);
  });

  it('does not take over after it has moved on to another project', async () => {
    const other = await otherTab('p1');
    stored(draftOf('Theirs', 'p1', NOW));
    const { result } = render();
    await waitFor(() => expect(result.current.recoverable).toHaveLength(1));
    await act(() => result.current.recover('p1'));
    expect(result.current.readOnly).toBe(true);
    act(() => s().newProject(NOW));
    expect(result.current.readOnly).toBe(false); // a project of its own
    rename('Something else');
    await act(() => other.release());
    await settle();
    expect(s().projectName).toBe('Something else');
    expect(await projectsInUse()).toEqual(new Set([openId()]));
  });
});

describe('different projects in different tabs', () => {
  it('both are edited and autosaved', async () => {
    await otherTab('theirs');
    vi.useFakeTimers();
    const { result } = render();
    rename('Mine');
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(result.current.readOnly).toBe(false);
    expect(putDraft.mock.calls.at(-1)![0].name).toBe('Mine');
    expect(await projectsInUse()).toEqual(new Set(['theirs', openId()]));
  });

  it('a project is let go only after its last autosave has landed', async () => {
    const { result } = render();
    await settle();
    const first = openId();
    rename('Last words');
    let landed!: () => void;
    putDraft.mockImplementationOnce(() => new Promise((r) => (landed = () => r({ ok: true }))));
    act(() => s().newProject(NOW));
    await settle();
    expect(putDraft.mock.calls[0]![0]).toMatchObject({ projectId: first, name: 'Last words' });
    const waiting = holdProject(first);
    expect(await waiting.first).toBe(false); // still being written: nobody else may have it
    landed();
    await waitFor(() => expect(waiting.held).toBe(true));
    expect(result.current.readOnly).toBe(false);
  });

  it('a last autosave that fails is put aside rather than dropped', async () => {
    render();
    await settle();
    const first = openId();
    rename('Last words');
    putDraft.mockResolvedValueOnce({ ok: false, reason: 'error', message: 'disk said no' });
    act(() => s().newProject(NOW));
    await waitFor(() =>
      expect(vi.mocked(draft.stashDraftSync)).toHaveBeenCalledWith(expect.objectContaining({ projectId: first })),
    );
  });

  it('leaving puts aside the unconfirmed work of every project', async () => {
    render();
    await settle();
    putDraft.mockImplementation(() => new Promise(() => {})); // torn down mid-write
    rename('One');
    act(() => s().newProject(NOW));
    rename('Two');
    act(() => void window.dispatchEvent(new Event('pagehide')));
    putDraft.mockResolvedValue({ ok: true });
    expect(vi.mocked(draft.stashDraftSync).mock.calls.map((c) => c[0].name).sort()).toEqual(['One', 'Two']);
  });

  it('only one of two tabs that recover the same project at once may edit it', async () => {
    stored(draftOf('Wanted by both', 'p1', NOW));
    const { result } = render();
    await waitFor(() => expect(result.current.recoverable).toHaveLength(1));
    let rival!: ProjectHold;
    await act(async () => {
      const mine = result.current.recover('p1');
      rival = holdProject('p1');
      await Promise.all([mine, rival.first]);
    });
    expect(s().projectName).toBe('Wanted by both');
    expect(rival.held).toBe(result.current.readOnly); // never both, never neither
  });
});

describe('recovery', () => {
  it('a draft from an older schema is migrated on recover', async () => {
    const old = {
      ...createEmptyDocument(NOW),
      schemaVersion: 5,
      racks: [{ id: 'r', name: 'R', ruHeight: 42 }],
    } as unknown as DraftRecord['doc'];
    delete (old as unknown as Record<string, unknown>).invariants;
    delete (old as unknown as Record<string, unknown>).customRules;
    stored(draft.makeDraft(old, 1, NOW));
    const { result } = render();
    await waitFor(() => expect(result.current.recoverable).toHaveLength(1));
    await act(async () => expect(await result.current.recover(old.project.id)).toBe(true));
    expect(s().getDocument().schemaVersion).toBe(SCHEMA_VERSION);
    expect(s().racksAll()).toHaveLength(1);
    // No file holds it, so New and Open must ask before replacing it.
    expect(s().dirty).toBe(true);
  });

  it('offers every project; recovering or discarding one leaves the others stored', async () => {
    const all = ['a', 'b', 'c'].map((id, i) => draftOf(id.toUpperCase(), id, `2026-01-0${3 - i}T00:00:00.000Z`));
    stored(...all);
    const { result } = render();
    await waitFor(() => expect(result.current.recoverable.map((x) => x.draft.name)).toEqual(['A', 'B', 'C']));
    await act(() => result.current.discardDraft('b'));
    expect(vi.mocked(draft.deleteDraft).mock.calls).toEqual([['b']]);
    expect(result.current.recoverable.map((x) => x.draft.name)).toEqual(['A', 'C']);
    await act(async () => expect(await result.current.recover('c')).toBe(true));
    expect(s().projectName).toBe('C');
    expect(result.current.recoverable).toEqual([]);
    expect(draft.deleteDraft).toHaveBeenCalledTimes(1);
    // Asked for again, without the one that is open.
    await act(() => result.current.refreshRecoverable());
    expect(result.current.recoverable.map((x) => x.draft.name)).toEqual(['A', 'B']);
  });

  it('a copy discarded in another tab meanwhile is not brought back', async () => {
    stored(draftOf('Gone', 'p1', NOW));
    const { result } = render();
    await waitFor(() => expect(result.current.recoverable).toHaveLength(1));
    stored();
    await act(async () => expect(await result.current.recover('p1')).toBe(false));
    expect(s().projectName).not.toBe('Gone');
    expect(result.current.notice).toMatch(/no longer here/);
    expect(await projectsInUse()).toEqual(new Set([openId()]));
  });

  it('an autosave says which file holds the same, until the next edit', async () => {
    vi.useFakeTimers();
    const { result } = render();
    h.picker = vi.fn(async () => fakeHandle('A.nexmap'));
    rename('Saved');
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(putDraft.mock.calls.at(-1)![0].inFile).toBeUndefined();
    await act(() => result.current.save());
    expect(putDraft.mock.calls.at(-1)![0]).toMatchObject({ name: 'Saved', inFile: 'A.nexmap' });
    rename('Edited');
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(putDraft.mock.calls.at(-1)![0].inFile).toBeUndefined();
  });
});

describe('a file of a project that has an autosave from another session', () => {
  it('is reported when it differs from the draft, and only then', async () => {
    const mine = createEmptyDocument(NOW);
    mine.project = { ...mine.project, id: 'p-same', name: 'Edited last night' };
    mine.vlans.push({ id: 'v', vlanId: 10, name: 'Voice' });
    stored(draft.makeDraft(mine, 1, NOW), draftOf('Unrelated', 'other', NOW));
    const { result } = render();
    await waitFor(() => expect(result.current.recoverable).toHaveLength(2));
    // Even after the question at launch was put aside: the draft is still there.
    act(() => result.current.leaveRecoverable());
    const file = (doc: unknown) => ({ text: JSON.stringify(doc), handle: null, fileName: null });
    const replaces = async (f: Parameters<typeof result.current.replacesDraft>[0]) => {
      let answer!: boolean;
      await act(async () => void (answer = await result.current.replacesDraft(f)));
      return answer;
    };
    expect(await replaces(file(mine))).toBe(false); // saved before closing: nothing to lose
    expect(await replaces(file(createEmptyDocument(NOW)))).toBe(false); // another project
    expect(await replaces({ text: 'not json', handle: null, fileName: null })).toBe(false);
    expect(result.current.recoverable).toEqual([]);
    expect(await replaces(file({ ...mine, vlans: [] }))).toBe(true);
    expect(result.current.recoverable.map((x) => x.draft.projectId)).toEqual(['p-same']);
    // Once it has been open here, its autosave is this session's own work.
    await act(() => result.current.recover('p-same'));
    act(() => s().newProject(NOW));
    expect(await replaces(file({ ...mine, vlans: [] }))).toBe(false);
  });
});

describe('draft read failures (#76)', () => {
  it('launch: a failed read shows a notice instead of silently starting fresh', async () => {
    vi.mocked(draft.readDrafts).mockResolvedValueOnce({ ok: false, message: 'boom' });
    const { result } = renderHook(() => usePersistence());
    await waitFor(() => expect(result.current.notice).toMatch(/Couldn't read autosaved drafts/));
    expect(result.current.recoverable).toEqual([]);
  });
});

describe('a load that had to repair the file says so (never silently)', () => {
  /** A document needing two kinds of repair: an image at an outside address, an over-tall rack. */
  function damaged(name: string, projectId = 'p-damaged'): DraftRecord['doc'] {
    const doc = createEmptyDocument(NOW);
    doc.project = { ...doc.project, id: projectId, name };
    doc.racks.push({ id: 'r', name: 'MDF', ruHeight: 5000 });
    doc.objects.push({
      id: 'img', kind: 'image', x: 0, y: 0, width: 10, height: 10, layerId: doc.layers[0]!.id,
      href: 'https://tracker.example/p.png',
    });
    return doc;
  }
  const SUMMARY =
    /with 2 repairs: 1 image linked to an outside address was removed; 1 rack height was limited to 1000U\./;

  it('open: the notice lists the repairs in plain words', async () => {
    const { result } = render();
    await act(async () => {
      expect(await result.current.openText(JSON.stringify(damaged('Opened')))).toBe(true);
    });
    expect(s().projectName).toBe('Opened');
    expect(s().racksAll()[0]!.ruHeight).toBe(1000);
    expect(s().objectsAll()).toHaveLength(0);
    expect(result.current.notice).toMatch(SUMMARY);
    expect(result.current.notice).toMatch(/^Opened with/);
    expect(result.current.notice).not.toMatch(/href|schema|sanitiz/i);
  });

  it('open: an upgraded AND repaired file reports both', async () => {
    const old = { ...damaged('Old'), schemaVersion: 6 } as unknown as Record<string, unknown>;
    delete old.customRules;
    const { result } = render();
    await act(async () => {
      expect(await result.current.openText(JSON.stringify(old))).toBe(true);
    });
    expect(result.current.notice).toMatch(SUMMARY);
    expect(result.current.notice).toMatch(/Upgraded this file from schema v6/);
  });

  it('open: a clean file raises no repair notice', async () => {
    const { result } = render();
    await act(async () => {
      expect(await result.current.openText(docText('Clean'))).toBe(true);
    });
    expect(result.current.notice).toBeNull();
  });

  it('recover: the notice lists the repairs', async () => {
    stored(draft.makeDraft(damaged('Draft'), 1, NOW));
    const { result } = render();
    await waitFor(() => expect(result.current.recoverable).toHaveLength(1));
    await act(async () => expect(await result.current.recover('p-damaged')).toBe(true));
    expect(s().racksAll()[0]!.ruHeight).toBe(1000);
    expect(result.current.notice).toMatch(SUMMARY);
    expect(result.current.notice).toMatch(/^Recovered with/);
  });

  it('taking over from another tab: the notice lists the repairs', async () => {
    const other = await otherTab('p1');
    stored(draftOf('Seen here', 'p1', NOW));
    const { result } = render();
    await waitFor(() => expect(result.current.recoverable).toHaveLength(1));
    await act(() => result.current.recover('p1'));
    stored(draft.makeDraft(damaged('From the other tab', 'p1'), 1, '2099-01-01T00:00:00.000Z'));
    await act(() => other.release());
    await waitFor(() => expect(s().projectName).toBe('From the other tab'));
    expect(s().racksAll()[0]!.ruHeight).toBe(1000);
    expect(result.current.notice).toMatch(SUMMARY);
    expect(result.current.notice).toMatch(/latest autosave/);
  });
});

describe('files from the desktop app', () => {
  it('are refused without asking about, or touching, the open project', async () => {
    const { result } = renderHook(() => usePersistence());
    const before = s().docIdentity;
    const confirm = vi.fn(async () => true);
    const text = JSON.stringify({ ...createEmptyDocument(NOW), madeWith: 'nexmap-desktop' });
    await act(async () => expect(await result.current.openText(text, confirm)).toBe(false));
    expect(confirm).not.toHaveBeenCalled();
    expect(s().docIdentity).toBe(before);
    expect(s().flash).toMatch(/desktop app/);
    expect(result.current.error).toBeNull();
  });
});
