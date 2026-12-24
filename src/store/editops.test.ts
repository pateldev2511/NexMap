/**
 * Phase 1 edit-operation tests: clipboard, lock, nudge. Drives the store directly
 * (it's a singleton) and resets via newProject between cases.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { createSubnet } from '@/model/schema';
import { useProjectStore } from './projectStore';

const NOW = '2026-01-01T00:00:00.000Z';
const s = () => useProjectStore.getState();

beforeEach(() => s().newProject(NOW));

describe('clipboard', () => {
  it('copy + paste creates offset clones with new IDs', () => {
    const a = s().addDeviceAt('router', 100, 100);
    s().select([a]);
    s().copySelection();
    expect(s().hasClipboard()).toBe(true);
    s().paste();
    const devices = s().devicesAll();
    expect(devices).toHaveLength(2);
    const clone = devices.find((d) => d.id !== a);
    expect(clone).toBeTruthy();
    expect(clone!.id).not.toBe(a);
    expect(clone!.x).toBeGreaterThan(100); // offset
    // pasted clone is selected
    expect([...s().selection]).toEqual([clone!.id]);
  });

  it('paste is a single undo entry', () => {
    const a = s().addDeviceAt('router', 0, 0);
    s().select([a]);
    s().copySelection();
    s().paste();
    s().paste();
    expect(s().devicesAll()).toHaveLength(3);
    s().undo();
    expect(s().devicesAll()).toHaveLength(2);
    s().undo();
    expect(s().devicesAll()).toHaveLength(1);
  });

  it('cut copies then deletes', () => {
    const a = s().addDeviceAt('switch', 0, 0);
    s().select([a]);
    s().cutSelection();
    expect(s().devicesAll()).toHaveLength(0);
    expect(s().hasClipboard()).toBe(true);
    s().paste();
    expect(s().devicesAll()).toHaveLength(1);
  });
});

describe('lock', () => {
  it('locked devices resist delete and move', () => {
    const a = s().addDeviceAt('router', 50, 50);
    s().select([a]);
    s().toggleLockSelection();
    expect(s().getDevice(a)!.locked).toBe(true);

    // Delete is blocked.
    s().select([a]);
    s().deleteSelection();
    expect(s().devicesAll()).toHaveLength(1);

    // Nudge is blocked (locked filtered out).
    s().select([a]);
    s().nudgeSelection(10, 0);
    expect(s().getDevice(a)!.x).toBe(50);

    // Unlock, then delete works.
    s().select([a]);
    s().toggleLockSelection();
    expect(s().getDevice(a)!.locked).toBe(false);
    s().select([a]);
    s().deleteSelection();
    expect(s().devicesAll()).toHaveLength(0);
  });
});

describe('nudge', () => {
  it('moves selected devices and is undoable', () => {
    const a = s().addDeviceAt('server', 0, 0);
    s().select([a]);
    s().nudgeSelection(5, -3);
    expect(s().getDevice(a)!.x).toBe(5);
    expect(s().getDevice(a)!.y).toBe(-3);
    s().undo();
    expect(s().getDevice(a)!.x).toBe(0);
    expect(s().getDevice(a)!.y).toBe(0);
  });
});

describe('grouping', () => {
  it('groups members and resolves the whole group from any member', () => {
    const a = s().addDeviceAt('router', 0, 0);
    const b = s().addDeviceAt('switch', 100, 0);
    s().select([a, b]);
    s().groupSelection();
    const gid = s().getDevice(a)!.groupId;
    expect(gid).toBeTruthy();
    expect(s().getDevice(b)!.groupId).toBe(gid);
    expect(s().groupMembers(a).sort()).toEqual([a, b].sort());
  });

  it('ungroup clears the group; single selection does not group', () => {
    const a = s().addDeviceAt('router', 0, 0);
    s().select([a]);
    s().groupSelection(); // <2 → no-op
    expect(s().getDevice(a)!.groupId).toBeUndefined();
    const b = s().addDeviceAt('switch', 50, 0);
    s().select([a, b]);
    s().groupSelection();
    s().select([a]);
    s().ungroupSelection();
    expect(s().getDevice(a)!.groupId).toBeUndefined();
  });
});

describe('canvas objects (text + shape)', () => {
  it('creates text and shape objects', () => {
    const t = s().addText(10, 20);
    const sh = s().addShape(0, 0, 200, 120);
    expect(s().getObject(t)!.kind).toBe('text');
    expect(s().getObject(sh)!.kind).toBe('shape');
    expect(s().objectsAll()).toHaveLength(2);
  });

  it('moves objects via the shared drag flow and is undoable', () => {
    const sh = s().addShape(0, 0, 100, 60);
    s().select([sh]);
    s().beginDrag();
    s().dragTo(40, 24, true); // suspend snap
    s().endDrag();
    expect(s().getObject(sh)!.x).toBe(40);
    s().undo();
    expect(s().getObject(sh)!.x).toBe(0);
  });

  it('deletes objects, and lock protects them', () => {
    const t = s().addText(0, 0);
    s().select([t]);
    s().toggleLockSelection();
    expect(s().getObject(t)!.locked).toBe(true);
    s().select([t]);
    s().deleteSelection();
    expect(s().objectsAll()).toHaveLength(1); // locked, not deleted
    s().select([t]);
    s().toggleLockSelection();
    s().select([t]);
    s().deleteSelection();
    expect(s().objectsAll()).toHaveLength(0);
  });

  it('objects survive a document round-trip', () => {
    s().addText(5, 5);
    s().addShape(0, 0, 80, 40);
    const doc = s().getDocument();
    expect(doc.objects).toHaveLength(2);
    s().loadDoc(doc);
    expect(s().objectsAll()).toHaveLength(2);
  });

  it('copies, pastes, duplicates, and select-all includes canvas objects', () => {
    const d = s().addDeviceAt('router', 0, 0);
    const t = s().addText(20, 20);
    const sh = s().addShape(40, 40, 80, 40);
    s().select([t, sh]);
    s().copySelection();
    s().paste();
    expect(s().objectsAll()).toHaveLength(4);
    expect([...s().selection].every((id) => !!s().getObject(id))).toBe(true);

    s().select([d, t]);
    s().duplicateSelection();
    expect(s().devicesAll()).toHaveLength(2);
    expect(s().objectsAll()).toHaveLength(5);

    s().selectAll();
    expect(s().selection.has(d)).toBe(true);
    expect(s().selection.has(t)).toBe(true);
    expect(s().selection.has(sh)).toBe(true);
  });

  it('z-order operations work on objects', () => {
    const a = s().addShape(0, 0, 80, 40);
    const b = s().addText(120, 0);
    s().select([a]);
    s().bringToFront();
    expect(s().getObject(a)!.z ?? 0).toBeGreaterThan(s().getObject(b)!.z ?? 0);
    s().undo();
    expect(s().getObject(a)!.z ?? 0).toBe(0);
  });

  it('content bounds include object-only diagrams', () => {
    const sh = s().addShape(320, 240, 100, 80);
    const bounds = s().contentBounds();
    expect(bounds.x).toBe(320);
    expect(bounds.y).toBe(240);
    expect(bounds.width).toBe(100);
    expect(bounds.height).toBe(80);
    expect(s().getObject(sh)).toBeDefined();
  });
});

describe('layers', () => {
  it('adds, sets active, and routes new devices to the active layer', () => {
    const first = s().layersAll()[0]!.id;
    const l2 = s().addLayer();
    expect(s().activeLayerId).toBe(l2); // add activates
    const d = s().addDeviceAt('router', 0, 0);
    expect(s().getDevice(d)!.layerId).toBe(l2);
    s().setActiveLayer(first);
    expect(s().defaultLayerId()).toBe(first);
  });

  it('hides via visibility and reports it', () => {
    const l = s().addLayer();
    s().setLayerVisible(l, false);
    expect(s().isLayerVisible(l)).toBe(false);
    s().setLayerVisible(l, true);
    expect(s().isLayerVisible(l)).toBe(true);
  });

  it('locked layer protects its devices from delete', () => {
    const l = s().addLayer();
    const d = s().addDeviceAt('switch', 0, 0); // on layer l (active)
    s().setLayerLocked(l, true);
    s().select([d]);
    s().deleteSelection();
    expect(s().getDevice(d)).toBeDefined(); // protected
    expect(s().canUndo).toBe(true);
  });

  it('deleting a layer reassigns its devices and keeps at least one layer', () => {
    const first = s().layersAll()[0]!.id;
    const l = s().addLayer();
    const d = s().addDeviceAt('server', 0, 0);
    s().deleteLayer(l);
    expect(s().getDevice(d)!.layerId).toBe(first); // reassigned
    // Can't delete the last remaining layer.
    s().deleteLayer(first);
    expect(s().layersAll().length).toBeGreaterThanOrEqual(1);
  });

  it('layer edits are undoable', () => {
    const first = s().layersAll()[0]!.id;
    const l = s().addLayer();
    s().renameLayer(l, 'Overlay');
    s().endEdit();
    expect(
      s()
        .layersAll()
        .some((layer) => layer.name === 'Overlay'),
    ).toBe(true);
    s().undo();
    expect(
      s()
        .layersAll()
        .some((layer) => layer.name === 'Overlay'),
    ).toBe(false);
    s().undo();
    expect(
      s()
        .layersAll()
        .map((layer) => layer.id),
    ).toEqual([first]);
  });
});

describe('multi-view', () => {
  it('captures layer visibility + camera and restores on apply', () => {
    const base = s().layersAll()[0]!.id;
    const overlay = s().addLayer();
    s().reportCamera({ tx: 100, ty: 50, scale: 2 });
    // View "All" captured with both layers visible.
    const all = s().addView('All');
    // Hide the overlay, capture "Base only".
    s().setLayerVisible(overlay, false);
    s().reportCamera({ tx: -20, ty: 0, scale: 1 });
    const baseOnly = s().addView('Base only');

    // Apply "All" → overlay visible again + its camera requested.
    s().markSaved();
    s().applyView(all);
    expect(s().isLayerVisible(overlay)).toBe(true);
    expect(s().cameraRequest()).toEqual({ tx: 100, ty: 50, scale: 2 });
    expect(s().activeViewId).toBe(all);
    expect(s().dirty).toBe(false);

    // Apply "Base only" → overlay hidden.
    s().applyView(baseOnly);
    expect(s().isLayerVisible(overlay)).toBe(false);
    expect(s().isLayerVisible(base)).toBe(true);
  });

  it('views round-trip through the document', () => {
    s().addLayer();
    s().addView('Snapshot');
    const doc = s().getDocument();
    expect(doc.views).toHaveLength(1);
    s().loadDoc(doc);
    expect(s().viewsAll()).toHaveLength(1);
    expect(s().activeViewId).toBeNull();
  });
});

describe('z-order', () => {
  it('bring to front raises z above all others', () => {
    const a = s().addDeviceAt('router', 0, 0);
    const b = s().addDeviceAt('switch', 50, 0);
    const c = s().addDeviceAt('server', 100, 0);
    s().select([a]);
    s().bringToFront();
    const za = s().getDevice(a)!.z ?? 0;
    expect(za).toBeGreaterThan(s().getDevice(b)!.z ?? 0);
    expect(za).toBeGreaterThan(s().getDevice(c)!.z ?? 0);
  });

  it('send to back lowers z below all others and is undoable', () => {
    const a = s().addDeviceAt('router', 0, 0);
    const b = s().addDeviceAt('switch', 50, 0);
    s().select([b]);
    s().bringToFront(); // b on top
    s().select([a]);
    s().sendToBack();
    expect(s().getDevice(a)!.z ?? 0).toBeLessThan(s().getDevice(b)!.z ?? 0);
    s().undo();
    expect(s().getDevice(a)!.z ?? 0).toBe(0);
  });
});

describe('summon and duplicate-IP feedback', () => {
  it('connects a new device only to the one selected device, and says so', () => {
    const a = s().addDeviceAt('switch', 0, 0);
    s().reportViewCenter({ x: 50, y: 50 });
    s().select([]);
    s().summonDevice('server');
    expect(s().linksAll()).toHaveLength(0);
    s().select([a]);
    s().summonDevice('router', { connect: false });
    expect(s().linksAll()).toHaveLength(0);
    s().select([a]);
    s().summonDevice('firewall');
    expect(s().linksAll()).toHaveLength(1);
    expect(s().flash).toBe(`Added Firewall, connected to ${s().getDevice(a)!.name}.`);
  });

  it('a duplicate IP with no subnet is not reported as no duplicate', () => {
    for (const x of [0, 200]) s().updateDevice(s().addDeviceAt('server', x, 0), {}, { managementIp: '10.0.0.11' });
    expect(s().deduplicateIps()).toBe(0);
    expect(s().flash).toBe(
      'Couldn’t change 10.0.0.11: no subnet in the IP Plan covers it. Add its subnet there, then try again.',
    );
    s().importSemantics([createSubnet('10.0.0.0/24')], []);
    expect(s().deduplicateIps()).toBe(1);
  });
});

describe('what a copied device takes along', () => {
  it('keeps the hardware, not the slot, serial, tag or address', () => {
    s().newProject('2026-01-01T00:00:00.000Z');
    const rack = s().addRack('R1');
    const id = s().addDeviceAt('server', 0, 0);
    s().updateDevice(id, {}, {
      name: 'srv-01', watts: 400, depthMm: 700, descriptionHtml: '<b>db</b>', powerFeed: 'AB', ruSpan: 2, iconScale: 1.5, locked: true,
      rackId: rack, ru: 5, side: 'front', serial: 'SN1', assetTag: 'A1', managementIp: '10.0.0.5',
    });
    s().select([id]);
    s().duplicateSelection();
    const copy = s().devicesAll().find((d) => d.id !== id)!;
    expect(copy).toMatchObject({ name: 'srv-02', watts: 400, depthMm: 700, descriptionHtml: '<b>db</b>', powerFeed: 'AB', ruSpan: 2, iconScale: 1.5 });
    for (const k of ['rackId', 'ru', 'side', 'serial', 'assetTag', 'managementIp', 'locked'] as const) expect(copy[k], k).toBeUndefined();
    expect(s().getDevice(id)!.serial).toBe('SN1');
  });
});
