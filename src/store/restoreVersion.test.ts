import { beforeEach, describe, expect, it } from 'vitest';
import type { NexMapDocument } from '@/model/types';
import { useProjectStore } from './projectStore';

const NOW = '2026-01-01T00:00:00.000Z';
const s = () => useProjectStore.getState();
const names = () => s().devicesAll().map((d) => d.name);
const json = () => JSON.stringify(s().getDocument());
const copy = () => JSON.parse(json()) as NexMapDocument;

beforeEach(() => {
  s().setReadOnly(false);
  s().newProject(NOW);
});

describe('restoreVersion', () => {
  it('is one undoable edit of the same project, exact in both directions', () => {
    const a = s().addDeviceAt('router', 0, 0);
    const old = { ...copy(), futureThing: ['kept'] } as unknown as NexMapDocument;
    s().addDeviceAt('switch', 200, 0);
    s().connect(a, s().devicesAll()[1]!.id);
    s().toggleInvariant('every-device-named');
    s().renameProject(s().projectName, 'Later');
    s().endEdit();
    s().markSaved();
    const before = json();
    const identity = s().docIdentity;

    s().restoreVersion(old);
    expect(names()).toHaveLength(1);
    expect(s().projectName).toBe(old.project.name);
    expect(s().invariantsEnabled.size).toBe(0);
    expect(s().getDocument()).toMatchObject({ futureThing: ['kept'] });
    expect(s().dirty).toBe(true); // the file is only written by a save
    expect(s().docIdentity).toBe(identity); // so the file binding stays
    const after = json();

    s().addDeviceAt('firewall', 0, 300);
    s().undo();
    s().undo();
    expect(json()).toBe(before);
    s().redo();
    expect(json()).toBe(after);
    // Edits from before the restore still undo.
    s().undo();
    while (s().canUndo) s().undo();
    expect(names()).toEqual([]);
    while (s().canRedo) s().redo();
    expect(names()).toHaveLength(2); // the restore, then the firewall
  });

  it('keeps this project’s id', () => {
    s().addDeviceAt('router', 0, 0);
    const id = s().getDocument().project.id;
    const other = copy();
    other.project.id = 'someone-else';
    s().restoreVersion(other);
    expect(s().getDocument().project.id).toBe(id);
  });

  it('an enforced rule the version breaks does not take the restore back', () => {
    s().addDeviceAt('router', 0, 0);
    s().addCustomRule('count', 'core', '', 1);
    const rule = s().customRules[0]!;
    const old = { ...copy(), enforcedRules: [rule.id] };
    const id = s().devicesAll()[0]!.id;
    s().updateDevice(id, { role: undefined }, { role: 'core' });
    s().endEdit();
    s().runValidation();
    s().toggleEnforced(rule.id);
    s().restoreVersion(old);
    s().runValidation();
    expect(s().devicesAll()[0]!.role).toBeUndefined();
    expect(s().invariantViolations).toHaveLength(1);
  });

  it('does nothing in a view-only tab', () => {
    const blank = copy();
    s().addDeviceAt('router', 0, 0);
    s().setReadOnly(true);
    s().restoreVersion(blank);
    expect(names()).toHaveLength(1);
  });
});
