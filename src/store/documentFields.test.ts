/**
 * toDocument spreads the base document and overrides only the Map-backed
 * collections. This proves every store-owned field reaches the saved document
 * after being changed through store actions (not left as the stale base copy).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from './projectStore';

const NOW = '2026-01-01T00:00:00.000Z';
const s = () => useProjectStore.getState();

beforeEach(() => s().newProject(NOW));

describe('getDocument reflects store state', () => {
  it('every collection and setting changed through actions is in the saved document', () => {
    const base = s().getDocument();
    expect(base.devices).toHaveLength(0);

    const a = s().addDeviceAt('router', 0, 0);
    const b = s().addDeviceAt('switch', 200, 0);
    const linkId = s().connect(a, b);
    const textId = s().addText(10, 10);
    const shapeId = s().addShape(0, 100, 80, 40);
    const subnetId = s().addSubnet('10.9.0.0/24');
    const vlanId = s().addVlan(42, 'Voice');
    const layerId = s().addLayer();
    const rackId = s().addRack('Rack Z');
    const viewId = s().addView('Overview');
    s().toggleInvariant('every-device-named');
    s().addCustomRule('connectivity', 'router', 'switch', 1);
    s().renameProject('', 'Renamed project');

    const doc = s().getDocument();
    expect(doc.devices.map((d) => d.id).sort()).toEqual([a, b].sort());
    expect(doc.links.map((l) => l.id)).toEqual([linkId]);
    expect(doc.objects.map((o) => o.id).sort()).toEqual([textId, shapeId].sort());
    expect(doc.subnets.map((x) => x.id)).toContain(subnetId);
    expect(doc.vlans.map((x) => x.id)).toContain(vlanId);
    expect(doc.layers.map((x) => x.id)).toContain(layerId);
    expect(doc.racks.map((x) => x.id)).toContain(rackId);
    expect(doc.views.map((x) => x.id)).toContain(viewId);
    expect(doc.invariants).toContain('every-device-named');
    expect(doc.customRules).toHaveLength(1);
    expect(doc.project.name).toBe('Renamed project');

    // Edits to existing items and deletions must also show up, not just additions.
    s().updateVlan(vlanId, { name: 'Voice' }, { name: 'Voice2' });
    s().updateSubnet(subnetId, {}, { name: 'Lab' });
    s().deleteRack(rackId);
    const doc2 = s().getDocument();
    expect(doc2.vlans.find((v) => v.id === vlanId)?.name).toBe('Voice2');
    expect(doc2.subnets.find((x) => x.id === subnetId)?.name).toBe('Lab');
    expect(doc2.racks.find((x) => x.id === rackId)).toBeUndefined();

    // Round trip: a fresh project loaded from the doc matches it.
    s().loadDoc(doc2);
    const doc3 = s().getDocument();
    expect(doc3.devices).toHaveLength(2);
    expect(doc3.project.name).toBe('Renamed project');
  });
});
