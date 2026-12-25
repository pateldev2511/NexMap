import { beforeEach, describe, expect, it } from 'vitest';
import { tenSites } from '@/model/__fixtures__/tenSites';
import { loadDocument } from '@/model/migrate';
import { isParked } from '@/model/parked';
import { frameOf, siteCards, sitesOf, usefulLevel } from '@/model/sites';
import { belongs, chosen, worksOutAs } from '@/model/topologyRole';
import type { Device } from '@/model/types';
import { useProjectStore } from './projectStore';

const s = () => useProjectStore.getState();
const named = (n: string) => s().devicesAll().find((d) => d.name === n)!;
const covers = (d: Device) => ({ x: d.x - 20, y: d.y - 40, width: 96, height: 86 });
const tidy = (more = {}) => s().tidyBySite({ level: 'site', redo: false, frames: true, ...more }, covers);
const everything = () => JSON.stringify([s().devicesAll(), s().linksAll(), s().objectsAll()]);
const seen = () => s().visibleDevices({ x: -1e5, y: -1e5, width: 2e5, height: 2e5 }).filter((d) => !isParked(d));

beforeEach(() => s().loadDoc(tenSites()));

describe('sites', () => {
  it('groups by where devices, their racks or their free text say, at the level asked for', () => {
    const doc = tenSites();
    expect(sitesOf(doc, 'site').sites.map((x) => [x.name, x.devices.length, x.racked.length])).toEqual([
      ['Alder branch', 6, 0], ['Birch branch', 6, 0], ['Cedar branch', 6, 0], ['Elm branch', 6, 0], ['Hazel branch', 6, 0],
      ['Head office', 28, 15], ['Larch branch', 6, 0], ['Maple branch', 6, 0], ['Recovery site', 12, 15], ['Rowan branch', 6, 0], ['No site', 2, 0],
    ]);
    // By room: a device whose place has no room counts under the place it has.
    const rooms = sitesOf(doc, 'room').sites.map((x) => x.name);
    expect(rooms).toContain('Server room');
    expect(rooms).toContain('Main building');
    expect(rooms).toContain('Elm branch');
    expect(usefulLevel(doc)).toBe('site');
    const typed = { ...doc, locations: [], racks: [], devices: doc.devices.slice(0, 2).map((d, i) => ({ ...d, locationId: undefined, location: ['Hull', 'hull'][i]! })) };
    expect(sitesOf(typed, 'site').sites.map((x) => [x.name, x.devices.length])).toEqual([['Hull', 2]]);
  });

  it('two places with one name say where they are, or get a number', () => {
    const place = (id: string, name: string, kind: 'site' | 'floor', parentId?: string) => ({ id, name, kind, ...(parentId ? { parentId } : {}) });
    const doc = tenSites();
    const locations = [place('a', 'North', 'site'), place('b', 'South', 'site'), place('a1', 'Floor 1', 'floor', 'a'), place('b1', 'Floor 1', 'floor', 'b'), place('x', 'Shed', 'site'), place('y', 'Shed', 'site')];
    const devices = ['a1', 'b1', 'x', 'y'].map((locationId, i) => ({ ...doc.devices[i]!, locationId }));
    expect(sitesOf({ locations, devices, racks: [] }, 'floor').sites.map((x) => x.name)).toEqual(['North, Floor 1', 'Shed', 'Shed (2)', 'South, Floor 1']);
  });

  it('a card has the worst finding about its devices and links, and what it is linked to', () => {
    s().runValidation();
    const doc = s().getDocument();
    const cards = siteCards(sitesOf(doc, 'site'), doc.links, s().issues);
    const cedar = cards.find((c) => c.name === 'Cedar branch')!;
    expect(cedar.worst).toMatchObject({ severity: 'error' });
    expect(cedar.links.map((l) => [l.name, l.count])).toEqual([['No site', 2], ['Head office', 1]]);
    expect(cards.find((c) => c.name === 'Elm branch')).toMatchObject({ worst: null, findings: 0 });
  });
});

describe('tidying by site in the project', () => {
  it('is one step, draws a frame round each site, and undo puts everything back', () => {
    const before = everything();
    expect(tidy()).toMatchObject({ sites: 10, straight: 0, locked: 0 });
    expect(s().objectsAll().map((o) => o.kind === 'shape' && o.label).sort()).toContain('Head office');
    expect(s().objectsAll()).toHaveLength(10);
    s().undo();
    expect(everything()).toBe(before);
    expect(s().canUndo).toBe(false);
    s().redo();
    expect(s().objectsAll()).toHaveLength(10);
  });

  it('pressed again it changes nothing, not even the history', () => {
    tidy();
    const [before, rev] = [everything(), s().docRevision];
    expect(tidy()).toMatchObject({ moved: 0 });
    expect(everything()).toBe(before);
    expect(s().docRevision).toBe(rev);
  });

  it('leaves locked devices and locked layers alone, and does not move what is hidden', () => {
    const fw = named('hq-fw-1');
    s().updateDevice(fw.id, {}, { locked: true });
    const layer = named('elm-pc-1').layerId;
    s().setLayerVisible(layer, false);
    const users = s().devicesAll().filter((d) => d.layerId === layer).map((d) => [d.x, d.y]);
    expect(tidy()!.locked).toBe(1);
    expect(s().getDevice(fw.id)).toMatchObject({ x: fw.x, y: fw.y });
    expect(s().devicesAll().filter((d) => d.layerId === layer).map((d) => [d.x, d.y])).toEqual(users);
  });

  it('keeps frames up to date and takes away its own that stand for nothing', () => {
    tidy();
    s().updateLocation('loc-Elm', { name: 'Elm branch' }, { name: 'Elm depot' });
    tidy();
    expect(s().objectsAll().map((o) => o.kind === 'shape' && o.label)).toContain('Elm depot');
    expect(s().objectsAll()).toHaveLength(10);
    tidy({ frames: false });
    expect(s().objectsAll()).toHaveLength(0);
  });

  it('takes notes and zones along', () => {
    const elm = named('elm-sw');
    const zone = s().addShape(elm.x - 30, elm.y - 30, 120, 100);
    const note = s().addText(0, 0);
    s().updateObject(note, {}, { anchor: { type: 'device', id: elm.id } });
    const was = s().getObject(note)!;
    tidy();
    const now = named('elm-sw');
    expect(s().getObject(note)).toMatchObject({ x: was.x + now.x - elm.x, y: was.y + now.y - elm.y });
    const z = s().getObject(zone)!;
    expect(now.x + 28 > z.x && now.x + 28 < z.x + z.width && now.y + 20 > z.y && now.y + 20 < z.y + z.height).toBe(true);
  });

  it('has nothing to do without sites', () => {
    s().newProject('2026-01-01T00:00:00.000Z');
    expect(tidy()).toBeNull();
    s().addDeviceAt('router', 0, 0);
    expect(tidy()).toBeNull();
    expect(s().objectsAll()).toHaveLength(0);
  });

  it('its frames are ordinary zones in the file', () => {
    tidy();
    const back = loadDocument(JSON.stringify(s().getDocument()));
    expect(back.ok && back.doc.objects.filter((o) => frameOf(o) !== null)).toHaveLength(10);
    expect(back.ok && back.doc.schemaVersion).toBe(8);
  });
});

describe('opening one site', () => {
  it('shows its own drawing and changes nothing in the design', () => {
    tidy();
    const [before, rev, dirty] = [everything(), s().docRevision, s().dirty];
    expect(s().openSite('site', 'loc:loc-dr')).toBe(true);
    expect(seen().map((d) => d.name).every((n) => n.startsWith('dr-'))).toBe(true);
    expect(seen()).toHaveLength(12);
    s().selectAll();
    expect([...s().selection].some((id) => id === named('hq-fw-1').id)).toBe(false);
    s().closeSite();
    expect(seen()).toHaveLength(90);
    expect(everything()).toBe(before);
    expect([s().docRevision, s().dirty]).toEqual([rev, dirty]);
  });

  it('comes back to where the camera was in it, and before it', () => {
    s().reportCamera({ tx: 1, ty: 2, scale: 0.5 });
    s().openSite('site', 'loc:loc-dr');
    expect(s().frameTick).toBeGreaterThan(0);
    s().reportCamera({ tx: 30, ty: 40, scale: 2 });
    s().closeSite();
    expect(s().cameraRequest()).toEqual({ tx: 1, ty: 2, scale: 0.5 });
    s().reportCamera({ tx: 1, ty: 2, scale: 0.5 });
    s().openSite('site', 'loc:loc-dr');
    expect(s().cameraRequest()).toEqual({ tx: 30, ty: 40, scale: 2 });
  });

  it('shows what is added while it is open, and leads to a device elsewhere that is asked for', () => {
    s().openSite('site', 'loc:loc-dr');
    const id = s().addDeviceAt('camera', 10, 10);
    expect(s().isShown(id)).toBe(true);
    s().focusObject(named('elm-sw').id);
    expect(s().openedSite).toBeNull();
    expect(s().isShown(named('elm-sw').id)).toBe(true);
  });

  it('refuses a place that has nothing on the diagram, and ends with another project', () => {
    expect(s().openSite('site', 'loc:gone')).toBe(false);
    s().openSite('site', 'loc:loc-dr');
    s().newProject('2026-01-01T00:00:00.000Z');
    expect(s().openedSite).toBeNull();
  });
});

describe('network, rack or both', () => {
  it('works out where gear belongs', () => {
    const at = (n: string) => worksOutAs(named(n));
    expect(['hq-patch-1', 'hq-cm-1', 'hq-blank-1', 'hq-shelf-1', 'hq-pdu-a', 'hq-ups-1'].map(at)).toEqual(Array(6).fill('rack'));
    expect([at('hq-tor-1'), at('hq-host-1'), at('hq-rtr-1')]).toEqual(['both', 'both', 'network']);
    // With an address of its own a UPS is on the network.
    expect(worksOutAs({ ...named('hq-ups-1'), managementIp: '192.0.2.99' })).toBe('both');
  });

  it('is changed for many at once, in one step', () => {
    const ids = ['hq-tor-1', 'hq-tor-2', 'hq-host-1'].map((n) => named(n).id);
    expect(s().bulkUpdateDevices(ids, { topologyRole: 'physical-only' })).toBe(3);
    expect(ids.map((id) => belongs(s().getDevice(id)!))).toEqual(['rack', 'rack', 'rack']);
    s().undo();
    expect(ids.map((id) => chosen(s().getDevice(id)!))).toEqual([null, null, null]);
  });

  it('puts gear on the diagram as the same device, and passive gear is on both from then on', () => {
    const [n, tor, pdu] = [s().devicesAll().length, named('hq-tor-1').id, named('hq-pdu-a').id];
    expect(s().addToDiagram([tor, pdu])).toBe(2);
    expect(s().devicesAll()).toHaveLength(n);
    expect([isParked(s().getDevice(tor)!), isParked(s().getDevice(pdu)!)]).toEqual([false, false]);
    expect(s().getDevice(pdu)).toMatchObject({ rackId: 'rack-hq', topologyRole: 'both' });
    expect(chosen(s().getDevice(tor)!)).toBeNull();
    s().undo();
    expect(isParked(s().getDevice(pdu)!) && chosen(s().getDevice(pdu)!) === null).toBe(true);
  });

  it('takes gear off again, but not what has links', () => {
    const [tor, pdu] = [named('hq-tor-1').id, named('hq-pdu-a').id];
    s().addToDiagram([tor, pdu]);
    s().connect(tor, named('hq-core-1').id);
    expect(s().takeOffDiagram([tor, pdu])).toBe(1);
    expect([isParked(s().getDevice(tor)!), isParked(s().getDevice(pdu)!)]).toEqual([false, true]);
    expect(s().flash).toMatch(/1 device has links here and stays/);
    expect(s().getDevice(pdu)!.rackId).toBe('rack-hq');
  });

  it('hiding rack-only gear is a view: nothing is deleted, and a saved view keeps it', () => {
    const pdu = named('hq-pdu-a').id;
    s().addToDiagram([pdu]);
    s().bulkUpdateDevices([pdu], { topologyRole: 'physical-only' });
    const before = everything();
    s().select([pdu]);
    s().setHideRackOnly(true);
    expect([s().isShown(pdu), s().selection.size]).toEqual([false, 0]);
    expect(everything()).toBe(before);
    const id = s().addView('Network only');
    s().setHideRackOnly(false);
    s().applyView(id);
    expect(s().hideRackOnly).toBe(true);
    s().focusObject(pdu);
    expect(s().hideRackOnly).toBe(false);
  });

  it('findings say what is missing, and passive gear is none', () => {
    s().runValidation();
    const about = () => s().issues.filter((i) => ['cabled-not-drawn', 'cabled-no-logical-link', 'orphaned-device', 'passive-assets'].includes(i.code)).map((i) => i.message);
    expect(about()).toEqual(['hq-tor-1, hq-host-1, hq-host-2 and 7 more are cabled in their racks but not on the network diagram.']);
    s().addToDiagram([named('hq-tor-1').id, named('hq-tor-2').id]);
    expect(about()).toContain('hq-tor-1 is cabled in its rack but has no link on the network diagram.');
    expect(about()).toContain('hq-tor-2 has no link on the network diagram and no cable in its rack.');
  });
});
