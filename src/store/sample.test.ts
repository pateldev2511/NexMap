/** A sample for a tour: thrown away, and what was open behind it comes back as it was. */
import { beforeEach, describe, expect, it } from 'vitest';
import { buildTemplate } from '@/model/templates';
import { useProjectStore } from './projectStore';

const s = () => useProjectStore.getState();
const NOW = '2026-01-01T00:00:00.000Z';

beforeEach(() => {
  s().closeSample();
  s().setReadOnly(false);
  s().loadDoc(buildTemplate('small-office', NOW));
});

describe('a sample', () => {
  it('leaves the design behind it alone: document, undo and redo, selection, saved state', () => {
    const id = s().addDeviceAt('router', 40, 40);
    s().endEdit();
    s().addDeviceAt('switch', 400, 40);
    s().undo();
    s().select([id]);
    const before = { doc: s().getDocument(), identity: s().docIdentity, revision: s().docRevision, dirty: s().dirty };

    expect(s().openSample(buildTemplate('home-wifi', NOW))).toBe(true);
    expect(s().sample).toBe(true);
    expect(s().canUndo).toBe(false);
    expect(s().getDevice(id)).toBeUndefined();
    s().addDeviceAt('server', 0, 0);
    s().undo();
    s().undo(); // nothing more to undo here, least of all in the other design
    s().closeSample();

    expect(s().sample).toBe(false);
    expect(s().getDocument()).toEqual(before.doc);
    expect(s()).toMatchObject({ docIdentity: before.identity, docRevision: before.revision, dirty: before.dirty, canUndo: true, canRedo: true });
    expect([...s().selection]).toEqual([id]);
    s().redo();
    expect(s().devicesAll()).toHaveLength(before.doc.devices.length + 1);
    s().undo();
    s().undo();
    expect(s().getDevice(id)).toBeUndefined();
  });

  it('gives way to a document that is opened over it', () => {
    s().openSample(buildTemplate('home-wifi', NOW));
    s().loadDoc(buildTemplate('blank', NOW));
    expect(s().sample).toBe(false);
    expect(s().devicesAll()).toHaveLength(0);
    s().closeSample();
    expect(s().devicesAll()).toHaveLength(0);
  });

  it('is not for a view-only tab, where another one may take over at any moment', () => {
    const n = s().devicesAll().length;
    s().setReadOnly(true);
    expect(s().openSample(buildTemplate('blank', NOW))).toBe(false);
    expect(s().devicesAll()).toHaveLength(n);
  });
});
