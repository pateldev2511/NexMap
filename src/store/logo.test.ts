import { beforeEach, describe, expect, it } from 'vitest';
import { hasMeaningfulWork, makeDraft, readStashedDraft, stashDraftSync } from '@/persistence/draft';
import { LIMITS } from '@/pictures/limits';
import { createEmptyDocument } from '@/model/schema';
import { heavyPicture, picture } from '@/test/logos';
import { useProjectStore } from './projectStore';

const s = () => useProjectStore.getState();
beforeEach(() => s().newProject('2026-01-01T00:00:00.000Z'));

describe('the logo of the open project', () => {
  it('each change is one step to undo, and a rename in between stays', () => {
    const [a, b] = [picture(), picture()];
    expect(s().setLogo({ light: a }, 'Add')).toBe(true);
    expect(s().setLogo({ light: b }, 'Replace')).toBe(true);
    s().renameProject(s().projectName, 'Office');
    s().undo();
    s().undo();
    expect(s().brand()!.light).toEqual(a);
    expect(s().getDocument().assets).toHaveLength(1);
    s().undo();
    expect(s().brand()).toBeNull();
    expect(s().canUndo).toBe(false);
    s().redo();
    s().redo();
    expect(s().brand()!.light).toEqual(b);
  });

  it('nothing changed is no step, and a view-only project refuses', () => {
    expect(s().setLogo({ light: null, organisation: '' }, 'x')).toBe(false);
    expect(s().canUndo).toBe(false);
    s().setReadOnly(true);
    expect(s().setLogo({ organisation: 'x' }, 'x')).toBe(false);
    s().setReadOnly(false);
  });

  it('gives the same object until it changes', () => {
    s().setLogo({ light: picture() }, 'Add');
    const was = s().brand();
    s().addDeviceAt('router', 0, 0);
    expect(s().brand()).toBe(was);
  });

  it('a new project starts with the kept one, untouched; an edited one is left alone', () => {
    const kept = { light: picture(), organisation: 'Quillhaven' };
    s().seedLogo(kept);
    expect(s().brand()).toMatchObject({ organisation: 'Quillhaven' });
    expect([s().dirty, s().canUndo, s().docRevision]).toEqual([false, false, 0]);
    expect(hasMeaningfulWork(s().getDocument())).toBe(false);
    s().newProject('2026-01-01T00:00:00.000Z');
    s().addDeviceAt('router', 0, 0);
    s().seedLogo(kept);
    expect(s().brand()).toBeNull();
  });

  it('keeps a picture that something a newer version put there still names, and has a limit in all', () => {
    const p = picture();
    s().setLogo({ light: p }, 'Add');
    const id = s().addDeviceAt('router', 0, 0);
    s().updateDevice(id, {}, { extra: { service: { picture: p.id } } });
    s().setLogo({ light: null }, 'Remove');
    expect(s().getDocument().assets).toEqual([p]);
    const doc = createEmptyDocument('2026-01-01T00:00:00.000Z');
    doc.assets = Array.from({ length: 40 }, (_, i) => heavyPicture(LIMITS.storedBytes, i + 1));
    s().loadDoc(doc);
    expect(s().setLogo({ light: heavyPicture(LIMITS.storedBytes, 99) }, 'Add')).toBe(false);
    expect(s().flash).toMatch(/20 MB together/);
    expect(s().setLogo({ light: doc.assets[3] as never }, 'Add')).toBe(true); // there already
  });

  it('assets of a file that are not a list are left as they are', () => {
    s().loadDoc({ ...createEmptyDocument('2026-01-01T00:00:00.000Z'), assets: { odd: 1 } as never });
    expect(s().getDocument().assets).toEqual({ odd: 1 });
  });

  it('two pictures of the largest size: steps hold references, and the unload copy has room', () => {
    const [a, b] = [heavyPicture(LIMITS.storedBytes, 1), heavyPicture(LIMITS.storedBytes, 2)];
    s().setLogo({ light: a, dark: b }, 'Add');
    const t = performance.now();
    for (let i = 0; i < 200; i++) s().addDeviceAt('router', i, 0);
    for (let i = 0; i < 200; i++) s().undo();
    // Copying 1.4 million characters 400 times would take seconds.
    expect(performance.now() - t).toBeLessThan(5000);
    const assets = s().getDocument().assets as unknown[];
    expect(assets[0]).toBe(a);
    expect(assets[1]).toBe(b);
    const draft = makeDraft(s().getDocument(), 1, '2026-01-01T00:00:00.000Z');
    expect(stashDraftSync(draft)).toBe(true);
    expect(readStashedDraft(draft.projectId)!.doc.assets).toHaveLength(2);
    localStorage.clear();
  });
});
