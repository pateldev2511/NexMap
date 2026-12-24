/**
 * Rack designer store actions (schema v3): placement validation + undoable physical
 * cabling, plus the two CRITICAL cascades (delete-device, prune-on-interface-change).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from './projectStore';
import type { Slot } from '@/rack/rackModel';

const NOW = '2026-01-01T00:00:00.000Z';
const s = () => useProjectStore.getState();

const slot = (over: Partial<Slot> = {}): Slot => ({
  ru: 40,
  ruSpan: 1,
  mount: 'rack',
  side: 'front',
  bay: 'full',
  depth: 'full',
  ...over,
});

beforeEach(() => s().newProject(NOW));

describe('placeInRack', () => {
  it('places a device and writes its slot fields', () => {
    const r = s().addRack('MDF');
    const d = s().addDeviceAt('switch', 0, 0);
    const fit = s().placeInRack(d, r, slot({ ru: 40, ruSpan: 1 }));
    expect(fit).toEqual({ ok: true });
    const dev = s().getDevice(d)!;
    expect(dev).toMatchObject({ rackId: r, ru: 40, ruSpan: 1, mount: 'rack', side: 'front', bay: 'full' });
  });

  it('rejects an occupied U without mutating', () => {
    const r = s().addRack('MDF');
    const a = s().addDeviceAt('switch', 0, 0);
    const b = s().addDeviceAt('server', 0, 0);
    s().placeInRack(a, r, slot({ ru: 40 }));
    const fit = s().placeInRack(b, r, slot({ ru: 40 }));
    expect(fit).toEqual({ ok: false, reason: 'occupied' });
    expect(s().getDevice(b)!.rackId).toBeUndefined();
  });

  it('rejects out-of-bounds', () => {
    const r = s().addRack('MDF'); // default 42U
    const d = s().addDeviceAt('server', 0, 0);
    expect(s().placeInRack(d, r, slot({ ru: 42, ruSpan: 2 }))).toEqual({ ok: false, reason: 'out-of-bounds' });
  });

  it('lets a device move within its rack (ignores itself)', () => {
    const r = s().addRack('MDF');
    const d = s().addDeviceAt('switch', 0, 0);
    s().placeInRack(d, r, slot({ ru: 40 }));
    expect(s().placeInRack(d, r, slot({ ru: 40 }))).toEqual({ ok: true }); // same spot, no self-collision
    expect(s().placeInRack(d, r, slot({ ru: 10 }))).toEqual({ ok: true });
    expect(s().getDevice(d)!.ru).toBe(10);
  });

  it('a full-depth chassis on the rear blocks the same U on the front', () => {
    const r = s().addRack('MDF');
    const back = s().addDeviceAt('switch', 0, 0); // full-depth
    const front = s().addDeviceAt('switch', 0, 0); // full-depth
    expect(s().placeInRack(back, r, slot({ ru: 20, side: 'rear' }))).toEqual({ ok: true });
    // front device at the same U collides with the rear chassis (occupies both faces)
    expect(s().placeInRack(front, r, slot({ ru: 20, side: 'front' }))).toEqual({ ok: false, reason: 'occupied' });
    // but a different U on the front is fine
    expect(s().placeInRack(front, r, slot({ ru: 10, side: 'front' }))).toEqual({ ok: true });
  });

  it('shallow gear (patch panel) on opposite faces can share one U', () => {
    const r = s().addRack('MDF');
    const rear = s().addDeviceAt('patch-panel', 0, 0); // shallow
    const front = s().addDeviceAt('patch-panel', 0, 0); // shallow
    expect(s().placeInRack(rear, r, slot({ ru: 20, side: 'rear' }))).toEqual({ ok: true });
    expect(s().placeInRack(front, r, slot({ ru: 20, side: 'front' }))).toEqual({ ok: true });
  });

  it('unmountFromRack clears placement', () => {
    const r = s().addRack('MDF');
    const d = s().addDeviceAt('switch', 0, 0);
    s().placeInRack(d, r, slot());
    s().unmountFromRack(d);
    expect(s().getDevice(d)!.rackId).toBeUndefined();
    expect(s().getDevice(d)!.ru).toBeUndefined();
  });
});

describe('mountNewDevice', () => {
  const slot = { ru: 5, ruSpan: 1, mount: 'rack', side: 'front', bay: 'full', depth: 'full' } as const;
  it('creates and mounts in ONE undo — never leaving an orphan behind', () => {
    const r = s().addRack('MDF');
    const before = s().devicesAll().length;
    const id = s().mountNewDevice('switch', { name: 'sw-1' }, r, slot)!;
    expect(s().getDevice(id)).toMatchObject({ name: 'sw-1', rackId: r, ru: 5 });
    s().undo();
    expect(s().devicesAll()).toHaveLength(before);
  });
  it('creates nothing when the slot is taken', () => {
    const r = s().addRack('MDF');
    s().mountNewDevice('switch', {}, r, slot);
    const before = s().devicesAll().length;
    expect(s().mountNewDevice('server', {}, r, slot)).toBeNull();
    expect(s().devicesAll()).toHaveLength(before);
  });
});

describe('rack cabling', () => {
  const setup = () => {
    const a = s().addDeviceAt('switch', 0, 0);
    const b = s().addDeviceAt('server', 0, 0);
    const pa = s().addInterface(a, 'Gi1/0/1')!;
    const pa2 = s().addInterface(a, 'Gi1/0/2')!;
    const pb = s().addInterface(b, 'vmnic0')!;
    const pb2 = s().addInterface(b, 'vmnic1')!;
    return { a, b, pa, pa2, pb, pb2 };
  };

  it('connects two ports and lists the cable', () => {
    const { a, b, pa, pb } = setup();
    const id = s().connectRackCable({ deviceId: a, ifaceId: pa }, { deviceId: b, ifaceId: pb }, '#22d3ee', 'uplink', 12);
    expect(id).toBeTruthy();
    const all = s().rackCablesAll();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ color: '#22d3ee', label: 'uplink', lengthFt: 12 });
    s().undo();
    expect(s().rackCablesAll()).toHaveLength(0);
  });

  it('runs a batch as one undo, skipping what cannot be cabled', () => {
    const { a, b } = setup();
    const ports = (id: string) => s().devicesAll().find((d) => d.id === id)!.interfaces!;
    const run = (i: number, j: number) => ({
      aEnd: { deviceId: a, ifaceId: ports(a)[i]!.id },
      bEnd: { deviceId: b, ifaceId: ports(b)[j]!.id },
      color: '#fff',
    });
    // The second run reuses a port the FIRST one just took.
    expect(s().connectRackCables([run(0, 0), run(0, 1), run(1, 1)])).toBe(2);
    expect(s().rackCablesAll()).toHaveLength(2);
    s().undo();
    expect(s().rackCablesAll()).toHaveLength(0);
  });

  it('moves one plug to a free port, refuses a taken one, and undoes in one step', () => {
    const { a, b } = setup();
    const ports = (id: string) => s().devicesAll().find((d) => d.id === id)!.interfaces!;
    const at = (id: string, i: number) => ({ deviceId: id, ifaceId: ports(id)[i]!.id });
    const one = s().connectRackCable(at(a, 0), at(b, 0), '#fff')!;
    s().connectRackCable(at(a, 1), at(b, 1), '#fff');
    const other = s().rackCablesAll().length;
    expect(s().moveRackCableEnd(one, 'b', at(b, 1))).toBe(false); // taken
    expect(s().moveRackCableEnd(one, 'b', at(a, 0))).toBe(false); // its own other end
    s().undo(); // frees b[1]
    expect(s().moveRackCableEnd(one, 'b', at(b, 1))).toBe(true);
    expect(s().getRackCable(one)!.bEnd).toEqual(at(b, 1));
    s().undo();
    expect(s().getRackCable(one)!.bEnd).toEqual(at(b, 0));
    expect(other).toBe(2);
  });

  it('refuses a port that is already cabled, and a self-cable', () => {
    const { a, b, pa, pb, pb2 } = setup();
    s().connectRackCable({ deviceId: a, ifaceId: pa }, { deviceId: b, ifaceId: pb }, '#fff');
    expect(s().connectRackCable({ deviceId: a, ifaceId: pa }, { deviceId: b, ifaceId: pb2 }, '#fff')).toBeNull();
    expect(s().connectRackCable({ deviceId: a, ifaceId: pa }, { deviceId: a, ifaceId: pa }, '#fff')).toBeNull();
  });

  it('rejects endpoints that do not resolve to real interfaces', () => {
    const { a, b, pa } = setup();
    expect(s().connectRackCable({ deviceId: a, ifaceId: pa }, { deviceId: b, ifaceId: 'missing' }, '#fff')).toBeNull();
    expect(s().rackCablesAll()).toHaveLength(0);
  });

  it('disconnect removes the cable and is undoable', () => {
    const { a, b, pa, pb } = setup();
    const id = s().connectRackCable({ deviceId: a, ifaceId: pa }, { deviceId: b, ifaceId: pb }, '#fff')!;
    s().disconnectRackCable(id);
    expect(s().rackCablesAll()).toHaveLength(0);
    s().undo();
    expect(s().rackCablesAll()).toHaveLength(1);
  });
});

describe('CRITICAL cascade — delete device removes its cables, undo restores', () => {
  it('cascade-prunes on device delete and restores on undo', () => {
    const a = s().addDeviceAt('switch', 0, 0);
    const b = s().addDeviceAt('server', 0, 0);
    const pa = s().addInterface(a, 'Gi1/0/1')!;
    const pb = s().addInterface(b, 'vmnic0')!;
    s().connectRackCable({ deviceId: a, ifaceId: pa }, { deviceId: b, ifaceId: pb }, '#fff');
    expect(s().rackCablesAll()).toHaveLength(1);

    s().select([a]);
    s().deleteSelection();
    expect(s().getDevice(a)).toBeUndefined();
    expect(s().rackCablesAll()).toHaveLength(0); // cable cascaded out

    s().undo();
    expect(s().getDevice(a)).toBeTruthy();
    expect(s().rackCablesAll()).toHaveLength(1); // and came back together
  });
});

describe('CRITICAL cascade — prune on interface re-population (E5)', () => {
  it('drops cables whose port no longer exists after regenerating a device port set', () => {
    const a = s().addDeviceAt('switch', 0, 0);
    const b = s().addDeviceAt('server', 0, 0);
    const pa = s().addInterface(a, 'Gi1/0/1')!;
    const pb = s().addInterface(b, 'vmnic0')!;
    s().connectRackCable({ deviceId: a, ifaceId: pa }, { deviceId: b, ifaceId: pb }, '#fff');
    // Regenerate switch ports: p1 is gone, only p2/p3 remain.
    s().pruneInterfaceCables(a, ['p2', 'p3']);
    expect(s().rackCablesAll()).toHaveLength(0);
    // The whole prune is one undo.
    s().undo();
    expect(s().rackCablesAll()).toHaveLength(1);
  });

  it('keeps cables whose ports still exist', () => {
    const a = s().addDeviceAt('switch', 0, 0);
    const b = s().addDeviceAt('server', 0, 0);
    const pa = s().addInterface(a, 'Gi1/0/1')!;
    const pb = s().addInterface(b, 'vmnic0')!;
    s().connectRackCable({ deviceId: a, ifaceId: pa }, { deviceId: b, ifaceId: pb }, '#fff');
    s().pruneInterfaceCables(a, [pa, 'p2']);
    expect(s().rackCablesAll()).toHaveLength(1);
  });
});

// Regression: deleting a single interface via the Inspector path (deleteInterface) must
// cascade to rack cables in the SAME undoable transaction. Without the wiring the cable
// orphaned — stale ifaceId surviving save/load and leaking into the CSV export. Uses real
// interface ids (addInterface) so deleteInterface actually removes a port.
describe('CRITICAL cascade — deleteInterface removes the port AND its cable, atomically', () => {
  const hasIface = (id: string, ifaceId: string) =>
    (s().getDevice(id)?.interfaces ?? []).some((i) => i.id === ifaceId);

  it('drops a cable when its port is deleted, and undo restores both together', () => {
    const a = s().addDeviceAt('switch', 0, 0);
    const b = s().addDeviceAt('server', 0, 0);
    const pa = s().addInterface(a, 'Gi1/0/1')!;
    const pb = s().addInterface(b, 'vmnic0')!;
    s().connectRackCable({ deviceId: a, ifaceId: pa }, { deviceId: b, ifaceId: pb }, '#fff');
    expect(s().rackCablesAll()).toHaveLength(1);

    s().deleteInterface(a, pa);
    expect(hasIface(a, pa)).toBe(false);
    expect(s().rackCablesAll()).toHaveLength(0); // cable cascaded out, not orphaned

    s().undo();
    expect(hasIface(a, pa)).toBe(true);
    expect(s().rackCablesAll()).toHaveLength(1); // port + cable came back in one undo
  });

  it('leaves cables on other ports untouched', () => {
    const a = s().addDeviceAt('switch', 0, 0);
    const b = s().addDeviceAt('server', 0, 0);
    const pa1 = s().addInterface(a, 'Gi1/0/1')!;
    const pa2 = s().addInterface(a, 'Gi1/0/2')!;
    const pb = s().addInterface(b, 'vmnic0')!;
    s().connectRackCable({ deviceId: a, ifaceId: pa2 }, { deviceId: b, ifaceId: pb }, '#fff');
    s().deleteInterface(a, pa1); // delete a DIFFERENT, uncabled port
    expect(s().rackCablesAll()).toHaveLength(1);
  });
});

describe('cloneRack', () => {
  it('duplicates the rack, its gear, and intra-rack cables with fresh ids; undo restores', () => {
    const r = s().addRack('MDF');
    const a = s().addDeviceAt('switch', 0, 0);
    const b = s().addDeviceAt('server', 0, 0);
    const pa = s().addInterface(a, 'Gi1/0/1')!;
    const pb = s().addInterface(b, 'vmnic0')!;
    s().placeInRack(a, r, slot({ ru: 40 }));
    s().placeInRack(b, r, slot({ ru: 36, ruSpan: 2 }));
    s().connectRackCable({ deviceId: a, ifaceId: pa }, { deviceId: b, ifaceId: pb }, '#fff');

    const newId = s().cloneRack(r)!;
    expect(newId).toBeTruthy();
    expect(newId).not.toBe(r);
    expect(s().racksAll()).toHaveLength(2);
    const clonedDevices = s().devicesAll().filter((d) => d.rackId === newId);
    expect(clonedDevices).toHaveLength(2); // gear duplicated
    // cable duplicated and rewired to the cloned devices (2 cables total now)
    const cables = s().rackCablesAll();
    expect(cables).toHaveLength(2);
    const clonedIds = new Set(clonedDevices.map((d) => d.id));
    expect(cables.some((c) => clonedIds.has(c.aEnd.deviceId) && clonedIds.has(c.bEnd.deviceId))).toBe(true);

    s().undo();
    expect(s().racksAll()).toHaveLength(1);
    expect(s().rackCablesAll()).toHaveLength(1);
  });

  it('drops the source rack order so the clone lands at the end of the row', () => {
    const r = s().addRack('MDF');
    s().updateRack(r, { order: undefined }, { order: 5 }); // user reordered this rack
    const cloneId = s().cloneRack(r)!;
    expect(s().racksAll().find((x) => x.id === cloneId)!.order).toBeUndefined();
  });

  it('drops cross-rack cables when cloning', () => {
    const r1 = s().addRack('A');
    const r2 = s().addRack('B');
    const a = s().addDeviceAt('switch', 0, 0);
    const b = s().addDeviceAt('switch', 0, 0);
    const pa = s().addInterface(a, 'p1')!;
    const pb = s().addInterface(b, 'p1')!;
    s().placeInRack(a, r1, slot({ ru: 40 }));
    s().placeInRack(b, r2, slot({ ru: 40 }));
    s().connectRackCable({ deviceId: a, ifaceId: pa }, { deviceId: b, ifaceId: pb }, '#fff'); // cross-rack
    s().cloneRack(r1);
    // the clone of r1 has device a' but its only cable was cross-rack → not copied
    expect(s().rackCablesAll()).toHaveLength(1);
  });
});

describe('bulkUpdateDevices', () => {
  it('stamps allowlisted fields on many devices in one undoable transaction', () => {
    const a = s().addDeviceAt('switch', 0, 0);
    const b = s().addDeviceAt('server', 0, 0);
    const c = s().addDeviceAt('server', 0, 0);
    const n = s().bulkUpdateDevices([a, b, c], { owner: 'Priya', status: 'maintenance' });
    expect(n).toBe(3);
    for (const id of [a, b, c]) {
      expect(s().getDevice(id)).toMatchObject({ owner: 'Priya', status: 'maintenance' });
    }
    // one undo reverts ALL of them
    s().undo();
    for (const id of [a, b, c]) {
      const d = s().getDevice(id)!;
      expect(d.owner).toBeUndefined();
      expect(d.status).toBeUndefined();
    }
  });

  it('ignores non-allowlisted (geometry/identity) fields', () => {
    const a = s().addDeviceAt('switch', 5, 7);
    const before = s().getDevice(a)!;
    const n = s().bulkUpdateDevices([a], { ru: 99, type: 'server', owner: 'Sam' } as never);
    expect(n).toBe(1); // owner changed
    const after = s().getDevice(a)!;
    expect(after.owner).toBe('Sam');
    expect(after.type).toBe(before.type); // type untouched
    expect(after.ru).toBe(before.ru); // geometry untouched
  });

  it('skips unknown ids and returns 0 when nothing changes', () => {
    const a = s().addDeviceAt('switch', 0, 0);
    s().bulkUpdateDevices([a], { owner: 'Lee' });
    // re-applying the same value changes nothing → no-op, count 0, no new undo entry
    expect(s().bulkUpdateDevices([a, 'ghost-id'], { owner: 'Lee' })).toBe(0);
  });

  it('returns 0 for an empty selection or empty patch', () => {
    const a = s().addDeviceAt('switch', 0, 0);
    expect(s().bulkUpdateDevices([], { owner: 'X' })).toBe(0);
    expect(s().bulkUpdateDevices([a], {})).toBe(0);
  });

  it('assigns sequential asset tags in one undoable transaction', () => {
    const a = s().addDeviceAt('switch', 0, 0);
    const b = s().addDeviceAt('server', 0, 0);
    const n = s().bulkPrefixAssetTags([a, b], 'DC1-R01');
    expect(n).toBe(2);
    expect(s().getDevice(a)!.assetTag).toBe('DC1-R01-001');
    expect(s().getDevice(b)!.assetTag).toBe('DC1-R01-002');

    s().undo();
    expect(s().getDevice(a)!.assetTag).toBeUndefined();
    expect(s().getDevice(b)!.assetTag).toBeUndefined();
  });
});

describe('setDevicePhoto', () => {
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';
  it('stores a raster photo data-URI on extra and clears it, both undoable', () => {
    const a = s().addDeviceAt('server', 0, 0);
    s().setDevicePhoto(a, PNG);
    expect(s().getDevice(a)!.extra?.rackPhotoDataUri).toBe(PNG);
    s().undo();
    expect(s().getDevice(a)!.extra?.rackPhotoDataUri).toBeUndefined();

    s().setDevicePhoto(a, PNG);
    s().setDevicePhoto(a, null); // remove
    expect(s().getDevice(a)!.extra?.rackPhotoDataUri).toBeUndefined();
    s().undo(); // undo the remove → photo back
    expect(s().getDevice(a)!.extra?.rackPhotoDataUri).toBe(PNG);
  });

  it('does nothing for an unknown device id', () => {
    expect(() => s().setDevicePhoto('ghost', PNG)).not.toThrow();
  });
});

describe('annotateRack (W3e)', () => {
  const mountTwo = () => {
    const r = s().addRack('MDF');
    const a = s().addDeviceAt('switch', 0, 0);
    const b = s().addDeviceAt('server', 0, 0);
    s().placeInRack(a, r, slot({ ru: 40 }));
    s().placeInRack(b, r, slot({ ru: 20, ruSpan: 2 }));
    return { r, a, b };
  };

  it('creates one rack-scoped callout per mounted device, anchored to it', () => {
    const { r, a, b } = mountTwo();
    const n = s().annotateRack(r);
    expect(n).toBe(2);
    const callouts = s().objectsAll().filter((o) => o.kind === 'text' && o.rackScope === r);
    expect(callouts).toHaveLength(2);
    const anchoredIds = callouts
      .map((o) => (o.kind === 'text' && o.anchor?.type === 'device' ? o.anchor.id : null))
      .sort();
    expect(anchoredIds).toEqual([a, b].sort());
    // heading = device name
    const names = callouts
      .map((o) => (o.kind === 'text' ? o.blocks[0] : null))
      .map((blk) => (blk && blk.kind === 'heading' ? blk.spans[0]!.text : ''));
    expect(names.sort()).toEqual([s().getDevice(a)!.name, s().getDevice(b)!.name].sort());
  });

  it('is idempotent — a second run adds nothing', () => {
    const { r } = mountTwo();
    expect(s().annotateRack(r)).toBe(2);
    expect(s().annotateRack(r)).toBe(0);
    expect(s().objectsAll().filter((o) => o.kind === 'text' && o.rackScope === r)).toHaveLength(2);
  });

  it('is ONE undo entry', () => {
    const { r } = mountTwo();
    s().annotateRack(r);
    s().undo();
    expect(s().objectsAll().filter((o) => o.kind === 'text' && o.rackScope === r)).toHaveLength(0);
  });

  it('deleting the rack cascades its callouts in one undo', () => {
    const { r } = mountTwo();
    s().annotateRack(r);
    expect(s().objectsAll().filter((o) => o.kind === 'text' && o.rackScope === r)).toHaveLength(2);
    s().deleteRack(r);
    expect(s().objectsAll().filter((o) => o.kind === 'text' && o.rackScope === r)).toHaveLength(0);
    s().undo(); // restores rack AND its callouts together
    expect(s().objectsAll().filter((o) => o.kind === 'text' && o.rackScope === r)).toHaveLength(2);
    expect(s().racksAll().some((rk) => rk.id === r)).toBe(true);
  });
});

describe('title block + legend (W3f)', () => {
  it('addTitleBlock makes a rack-scoped title-block callout with the project + rack name', () => {
    const r = s().addRack('MDF');
    const id = s().addTitleBlock(r);
    const o = s().getObject(id)!;
    expect(o.kind).toBe('text');
    if (o.kind === 'text') {
      expect(o.role).toBe('title-block');
      expect(o.rackScope).toBe(r);
      expect(o.blocks[0]).toMatchObject({ kind: 'heading' });
      // heading text = project name
      const h = o.blocks[0];
      if (h && h.kind === 'heading') expect(h.spans[0]!.text).toBe(s().projectName ?? 'Untitled NexMap Project');
    }
  });

  it('addLegend lists the rack cable colors; regenerate refreshes after a new cable', () => {
    const r = s().addRack('MDF');
    const a = s().addDeviceAt('switch', 0, 0);
    const b = s().addDeviceAt('server', 0, 0);
    s().placeInRack(a, r, slot({ ru: 40 }));
    s().placeInRack(b, r, slot({ ru: 20, ruSpan: 2 }));
    const ifA = s().addInterface(a, 'p1')!;
    const ifB = s().addInterface(b, 'nic0')!;
    const cid = s().connectRackCable(
      { deviceId: a, ifaceId: ifA },
      { deviceId: b, ifaceId: ifB },
      '#112233',
      'uplink',
    );
    expect(cid).toBeTruthy();

    const id = s().addLegend(r);
    const o = s().getObject(id)!;
    if (o.kind === 'text') {
      expect(o.role).toBe('legend');
      expect(JSON.stringify(o.blocks)).toContain('#112233');
    }
    // Regenerate is a no-op-safe refresh (content stays consistent).
    expect(() => s().regenerateDocBlock(id)).not.toThrow();
  });

  it('a title block is ONE undo entry', () => {
    const r = s().addRack('MDF');
    const before = s().objectsAll().length;
    s().addTitleBlock(r);
    expect(s().objectsAll().length).toBe(before + 1);
    s().undo();
    expect(s().objectsAll().length).toBe(before);
  });
});

describe('gear leaving a rack', () => {
  it('unmount keeps the unit’s own height and mount, for several units in one undo', () => {
    const r = s().addRack('MDF');
    const pdu = s().mountNewDevice('ups', { name: 'pdu' }, r, slot({ ru: 1, ruSpan: 42, mount: 'rail' }))!;
    const srv = s().mountNewDevice('server', { name: 'srv' }, r, slot({ ru: 1, ruSpan: 2 }))!;
    s().unmountFromRack([pdu, srv]);
    expect(s().getDevice(pdu)).toMatchObject({ rackId: undefined, ru: undefined, ruSpan: 42, mount: 'rail' });
    expect(s().getDevice(srv)!.ruSpan).toBe(2);
    s().undo();
    expect([pdu, srv].map((id) => s().getDevice(id)!.rackId)).toEqual([r, r]);
  });

  it('deleting a rack unmounts its gear, and one undo puts both back', () => {
    const r = s().addRack('MDF');
    const d = s().mountNewDevice('switch', { name: 'sw' }, r, slot({ ru: 7 }))!;
    s().deleteRack(r);
    expect(s().getDevice(d)!.rackId).toBeUndefined();
    s().undo();
    expect(s().getDevice(d)).toMatchObject({ rackId: r, ru: 7 });
    expect(s().racksAll()).toHaveLength(1);
  });
});

it('a title block on a project never saved carries today’s date, not 1970', () => {
  s().newProject('1970-01-01T00:00:00.000Z');
  const o = s().getObject(s().addTitleBlock(s().addRack('MDF')))!;
  const text = JSON.stringify(o);
  expect(text).not.toContain('1970');
  expect(text).toContain(new Date().toISOString().slice(0, 10));
});
