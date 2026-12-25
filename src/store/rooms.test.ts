/** Looking after rooms, as three people would: two rooms, a building of floors, halls of racks. */
import { beforeEach, describe, expect, it } from 'vitest';
import { useProjectStore } from './projectStore';
import { migrateDocument } from '@/model/migrate';
import { rackAreas } from '@/rack/areas';
import { roomMarks } from '@/rack/roomMarks';
import { emptyRooms, nameSequence, roomContents } from '@/rack/rooms';
import { templateById } from '@/rack/rackTemplates';
import { buildRackRowFacesSvg } from '@/rack/buildRackSvg';
import { diffDocuments } from '@/model/designDiff';

const s = () => useProjectStore.getState();
const slot = (ru: number) => ({ ru, ruSpan: 1, mount: 'rack', side: 'front', bay: 'full', depth: 'shallow' }) as const;
const index = () => rackAreas(s().racksAll(), s().locationsAll(), s().emptyRooms());
const shape = () => index().areas.map((a) => `${a.name}: ${a.racks.map((r) => r.name).join(' ')}`.trim());
const id = (room: string) => index().areas.find((a) => a.name === room)!.id!;
const rack = (name: string) => s().racksAll().find((r) => r.name === name)!.id;
const place = (name: string) => s().locationsAll().find((l) => l.name === name)!;
const content = () => {
  const doc = { ...s().getDocument(), project: null };
  // Racks and places have an order; for gear and cables only what they are counts.
  const byId = <T extends { id: string }>(list: T[]) => [...list].sort((a, b) => a.id.localeCompare(b.id));
  return JSON.stringify({ ...doc, devices: byId(doc.devices), rackCables: byId(doc.rackCables), links: byId(doc.links) });
};
/** One step: undo gives exactly what was, redo exactly what became, and so does a file. */
function oneStep(edit: () => void) {
  const before = content();
  const depth = s().canUndo;
  edit();
  const after = content();
  expect(after).not.toBe(before);
  s().undo();
  expect(content()).toBe(before);
  expect(s().canUndo).toBe(depth);
  s().redo();
  expect(content()).toBe(after);
  const shown = shape();
  const read = migrateDocument(JSON.parse(JSON.stringify(s().getDocument())));
  if (!read.ok) throw new Error('the file does not open');
  s().loadDoc(read.doc);
  expect(shape()).toEqual(shown);
}

beforeEach(() => s().newProject('2026-01-01T00:00:00.000Z'));

/** Server room: A B C; Reception: D; Store is empty. */
function rooms() {
  s().addRacks({ name: 'A', count: 1, fields: { ruHeight: 12 } }, { name: 'Server room' });
  for (const n of ['B', 'C']) s().addRacks({ name: n, count: 1, fields: { ruHeight: 12 } }, { id: id('Server room') });
  s().addRacks({ name: 'D', count: 1, fields: { ruHeight: 6, postType: 'wall' } }, { name: 'Reception' });
  s().addArea('Store');
}
const mount = (name: string, inRack: string) =>
  s().mountNewDevice('switch', { name, managementIp: '192.0.2.9', serial: 'S-1', interfaces: [{ id: `${name}-1`, name: 'Gi1' }, { id: `${name}-2`, name: 'Gi2' }] }, rack(inRack), slot(3))!;

describe('racks in a room', () => {
  it('several at once, named one after the other, in a room there is, a new one or none', () => {
    oneStep(() => s().addRacks({ name: 'Rack 01', count: 3, fields: { ruHeight: 42 } }, { name: 'Hall' }));
    expect(shape()).toEqual(['Hall: Rack 01 Rack 02 Rack 03']);
    oneStep(() => s().addRacks({ name: 'Rack 04', count: 30, fields: { ruHeight: 42 } }, { id: id('Hall') }));
    expect(index().areas[0]!.racks.at(-1)!.name).toBe('Rack 33');
    expect(nameSequence('42U', 3, [{ name: '42U 2' }])).toEqual(['42U', '42U 3', '42U 4']);
  });

  it('a ready-made rack goes in the room, as often as asked, with its gear', () => {
    s().addArea('Hall');
    const t = templateById('home-lab-6u')!;
    oneStep(() => s().addRacks({ name: 'Lab', count: 2, fields: {}, template: t }, { id: id('Hall') }));
    expect(shape()).toEqual(['Hall: Lab Lab 2']);
    expect(new Set(s().devicesAll().map((d) => d.name)).size).toBe(t.racks[0]!.devices.length * 2);
    oneStep(() => s().applyRackTemplate(t, id('Hall')));
    expect(index().areas[0]!.racks).toHaveLength(3);
  });

  it('move together, and keep their order', () => {
    rooms();
    oneStep(() => s().placeRacks([rack('C'), rack('A')], id('Reception'), rack('D')));
    expect(shape()).toEqual(['Server room: B', 'Reception: A C D', 'Store:']);
    oneStep(() => s().placeRacks([rack('A'), rack('C')], null));
    expect(shape()).toEqual(['Server room: B', 'Reception: D', 'Store:', 'No room yet: A C']);
  });

  it('one that changes its room in its details does not move the rooms about', () => {
    rooms();
    s().setRackLocation(rack('A'), id('Reception'));
    expect(shape()).toEqual(['Server room: B C', 'Reception: D A', 'Store:']);
  });

  it('are copied into any room, without what belongs to one box', () => {
    rooms();
    const [x, y] = [mount('x', 'A'), mount('y', 'B')];
    s().connectRackCable({ deviceId: x, ifaceId: 'x-1' }, { deviceId: y, ifaceId: 'y-1' }, '#2563eb');
    const clip = s().clipRacks([rack('A'), rack('B')]);
    s().deleteRacks([rack('A')]); // a later change is not in the copy
    oneStep(() => s().pasteRacks(clip, id('Store')));
    expect(shape()).toEqual(['Server room: B C', 'Reception: D', 'Store: A B 2']);
    const copies = s().devicesAll().filter((d) => d.rackId === rack('A') || d.rackId === rack('B 2'));
    expect(copies.map((d) => d.name)).toEqual(['x', 'y']);
    expect(copies.every((d) => !d.managementIp && !d.serial && d.x < -9000)).toBe(true);
    const between = s().rackCablesAll().filter((c) => c.aEnd.deviceId === copies[0]!.id);
    expect(between).toHaveLength(1);
    expect(copies[1]!.interfaces!.some((i) => i.id === between[0]!.bEnd.ifaceId)).toBe(true);
  });

  it('a copied panel keeps its front and rear ports joined', () => {
    s().applyRackTemplate(templateById('site-company')!);
    const copy = s().cloneRack(rack('Reception'))!;
    const panel = s().devicesAll().find((d) => d.rackId === copy && d.type === 'patch-panel')!;
    const ids = new Set(panel.interfaces!.map((i) => i.id));
    expect(panel.interfaces!.some((i) => i.throughTo)).toBe(true);
    expect(panel.interfaces!.every((i) => !i.throughTo || ids.has(i.throughTo))).toBe(true);
    expect(index().areaOf(copy)!.name).toBe('Reception');
  });
});

describe('an empty room', () => {
  it('stays where it was when its last rack goes, in the file too', () => {
    rooms();
    s().placeRacks([rack('A'), rack('B'), rack('C')], id('Reception'));
    expect(shape()).toEqual(['Server room:', 'Reception: D A B C', 'Store:']);
    oneStep(() => s().deleteRacks(s().racksAll().map((r) => r.id)));
    expect(shape()).toEqual(['Server room:', 'Reception:', 'Store:']);
    oneStep(() => s().addRacks({ name: 'E', count: 1, fields: {} }, { id: id('Reception') }));
    expect(shape()).toEqual(['Server room:', 'Reception: E', 'Store:']);
  });

  it('is moved along the row like any other', () => {
    rooms();
    oneStep(() => s().moveArea(id('Store'), 0));
    expect(shape()).toEqual(['Store:', 'Server room: A B C', 'Reception: D']);
    oneStep(() => s().moveArea(id('Reception'), 1));
    expect(shape()).toEqual(['Store:', 'Reception: D', 'Server room: A B C']);
    s().placeRacks([rack('A')], id('Store'));
    expect(shape()).toEqual(['Store: A', 'Reception: D', 'Server room: B C']);
  });

  it('shows unless it is only for the network diagram, or is divided into rooms', () => {
    const lab = s().addLocation('Lab', 'room');
    const site = s().addLocation('Head office', 'site');
    const hall = s().addLocation('Hall', 'room', site);
    s().addLocation('Cage', 'room', hall);
    expect(shape()).toEqual(['Lab:', 'Cage:']);
    s().setDeviceLocation(s().addDeviceAt('switch', 0, 0), lab);
    expect(shape()).toEqual(['Cage:']);
    // Racks have been in it: it is one of the rack design now.
    s().addRacks({ name: 'R', count: 1, fields: {} }, { id: lab });
    s().deleteRack(rack('R'));
    expect(shape()).toEqual(['Cage:', 'Lab:']);
  });

  it('does not trip over places inside each other', () => {
    const loop = [{ id: 'x', name: 'x', kind: 'room', parentId: 'y' }, { id: 'y', name: 'y', kind: 'room', parentId: 'x' }] as const;
    expect(emptyRooms(loop, [], [{ locationId: 'x' } as never])).toEqual([]);
    expect(roomContents({ locations: loop, racks: [], devices: [], rackCables: [], links: [] }, 'x').places).toHaveLength(1);
  });
});

describe('deleting a room', () => {
  /** Server room in Head office, with a row, a cage, a loose device and gear that is cabled out. */
  function full() {
    rooms();
    const office = s().addLocation('Head office', 'building');
    const server = id('Server room');
    s().reparentLocation(server, office);
    const row = s().addLocation('Row 1', 'row', server);
    s().addLocation('Cage', 'room', server);
    s().setRackLocation(rack('C'), row);
    const [x, y] = [mount('x', 'A'), mount('y', 'D')];
    s().connectRackCable({ deviceId: x, ifaceId: 'x-1' }, { deviceId: y, ifaceId: 'y-1' }, '#2563eb', undefined, 80);
    s().setDeviceLocation(s().addDeviceAt('access-point', 0, 0), server);
    return { office, server, row };
  }
  const loose = () => s().devicesAll().find((d) => d.type === 'access-point')!.locationId;

  it('keeps the racks without one; the rest moves to the place round it', () => {
    const { office, server } = full();
    oneStep(() => s().deleteRoom(server, 'keep'));
    expect(shape()).toEqual(['Reception: D', 'Store:', 'Cage:', 'No room yet: A B C']);
    expect(place('Cage').parentId).toBe(office);
    expect(loose()).toBe(office);
    expect(s().locationsAll().some((l) => l.name === 'Row 1')).toBe(false);
    expect(s().rackCablesAll()).toHaveLength(1);
  });

  it('moves everything to another room, rows and all', () => {
    const { server, row } = full();
    oneStep(() => s().deleteRoom(server, { to: id('Reception') }));
    expect(shape()[0]).toBe('Reception: D A B C');
    expect(place('Row 1').parentId).toBe(id('Reception'));
    expect(s().racksAll().find((r) => r.name === 'C')!.locationId).toBe(row);
    expect(loose()).toBe(id('Reception'));
  });

  it('deletes the racks with their gear and cables, but not what is locked', () => {
    const { server } = full();
    s().select([mount('z', 'B')]);
    s().toggleLockSelection();
    const has = roomContents({ ...s().getDocument() }, server);
    expect([has.racks.length, has.gear.length, has.cables, has.rows.length, has.places.length, has.devices.length]).toEqual([3, 2, 1, 1, 1, 1]);
    oneStep(() => s().deleteRoom(server, 'delete'));
    expect(s().racksAll().map((r) => r.name)).toEqual(['D']);
    expect(s().devicesAll().map((d) => d.name)).toEqual(expect.arrayContaining(['y', 'z']));
    expect(s().devicesAll().some((d) => d.name === 'x')).toBe(false);
    expect(s().devicesAll().find((d) => d.name === 'z')!.rackId).toBeUndefined();
    expect(s().rackCablesAll()).toHaveLength(0);
  });

  it('refuses to move a room into itself or into one inside it', () => {
    const { server } = full();
    const before = content();
    s().deleteRoom(server, { to: server });
    s().deleteRoom(server, { to: place('Cage').id });
    s().deleteRoom('gone', 'delete');
    expect(content()).toBe(before);
  });
});

describe('a room as a whole', () => {
  it('two become one, with both notes', () => {
    rooms();
    for (const [n, notes] of [['Server room', 'Key at reception.'], ['Reception', 'Open all day.']] as const) s().updateLocation(id(n), { notes: undefined }, { notes });
    s().endEdit();
    oneStep(() => s().mergeRooms(id('Reception'), id('Server room')));
    expect(shape()).toEqual(['Server room: A B C D', 'Store:']);
    expect(place('Server room').notes).toBe('Key at reception.\nOpen all day.');
  });

  it('is split: the new one stands beside it', () => {
    rooms();
    oneStep(() => s().addArea('Cold room', { rackIds: [rack('B'), rack('C')] }));
    expect(shape()).toEqual(['Server room: A', 'Cold room: B C', 'Reception: D', 'Store:']);
  });

  it('is made in a new building in the same step', () => {
    oneStep(() => s().addArea('Hall', { parentName: 'North site' }));
    expect(index().areas[0]!.within).toBe('North site');
  });

  it('is copied with its rows, racks and colour: twelve floors from one', () => {
    s().applyRackTemplate(templateById('site-tower')!);
    s().setRoomColor(id('First floor cupboard'), '#16a34a');
    const n = s().racksAll().length;
    oneStep(() => s().cloneRoom(id('First floor cupboard')));
    expect(shape()[2]).toBe('First floor cupboard 2: Desks 5 Building 5');
    expect(s().racksAll()).toHaveLength(n + 2);
    expect(index().areas[2]!.color).toBe('#16a34a');
    s().applyRackTemplate(templateById('site-halls')!);
    s().cloneRoom(id('Hall 1'));
    expect(index().areas.find((a) => a.name === 'Hall 3')!.rows.map((r) => [r.name, r.racks.length])).toEqual([['Row A', 2], ['Row B', 2]]);
  });

  it('colours are colours, whatever a file says', () => {
    expect(roomMarks({ extra: { roomColor: 'url(x)', rackRoom: 'yes', rackRoomAt: -1 } })).toEqual({});
    expect(roomMarks({ extra: { roomColor: '#16A34A', rackRoom: true, rackRoomAt: 2 } })).toEqual({ color: '#16A34A', kept: true, at: 2 });
  });
});

it('a deleted rack comes back where it was', () => {
  for (const n of ['A', 'B', 'C']) s().addRack(n);
  s().deleteRack(rack('B'));
  s().undo();
  expect(s().racksInOrder().map((r) => r.name)).toEqual(['A', 'B', 'C']);
});

it('sixty rooms and a hundred and twenty racks: moves stay quick', () => {
  for (let i = 0; i < 60; i++) s().addRacks({ name: `R${i}a`, count: 2, fields: { ruHeight: 42 } }, { name: `Room ${i}` });
  const t = performance.now();
  for (let i = 0; i < 20; i++) s().placeRacks([s().racksAll()[i]!.id], id('Room 59'));
  expect((performance.now() - t) / 20).toBeLessThan(150);
});

describe('what follows from rooms', () => {
  it('drawings show the rows and the colour, and leave empty rooms out', () => {
    s().applyRackTemplate(templateById('site-halls')!);
    s().setRoomColor(id('Hall 1'), '#dc2626');
    s().addArea('Store');
    const all = rackAreas(s().racksAll(), s().locationsAll());
    const svg = buildRackRowFacesSvg(all.racks, s().devicesAll(), s().rackCablesAll(), { showRear: true, index: all, areas: all.areas });
    expect(svg).toContain('>Row A<');
    expect(svg).toContain('fill="#dc2626"');
    expect(svg).not.toContain('Store');
  });

  it('comparing two versions names a room that is new, renamed or gone', () => {
    rooms();
    const before = structuredClone(s().getDocument());
    s().updateLocation(id('Reception'), { name: 'Reception' }, { name: 'Front desk' });
    s().deleteRoom(id('Store'), 'keep');
    s().addArea('Lab');
    const places = diffDocuments(before, s().getDocument()).entries.filter((e) => e.kind === 'place');
    expect(places.map((e) => `${e.change} ${e.name}`).sort()).toEqual(['added Lab', 'changed Front desk', 'removed Store']);
  });

  it('gear that is said to be in the room goes along with its rack', () => {
    rooms();
    const x = mount('x', 'A');
    s().setDeviceLocation(x, id('Server room'));
    oneStep(() => s().placeRacks([rack('A')], id('Reception')));
    expect(s().getDevice(x)!.locationId).toBe(id('Reception'));
  });
});
