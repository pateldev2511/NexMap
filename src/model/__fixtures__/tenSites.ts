/**
 * The network the site features are measured on: a head office, a recovery site and eight
 * branches on two providers. 90 devices and 130 links on the diagram, and 30 more devices in two
 * racks. Invented names; addresses from the documentation ranges only.
 */
import { autoLayoutPositions } from '@/lib/layout';
import { PARKED } from '@/model/parked';
import {
  createDevice, createEmptyDocument, createInterface, createLayer, createLink, createLocation, createRack, createRackCable,
  createSubnet, createView, createVlan,
} from '@/model/schema';
import type { Device, DeviceType, Link, NexMapDocument } from '@/model/types';

export const BRANCHES = ['Alder', 'Birch', 'Cedar', 'Elm', 'Hazel', 'Larch', 'Maple', 'Rowan'];

/** The same shape with more branches, to measure larger designs with. */
export function tenSites(branches: readonly string[] = BRANCHES): NexMapDocument {
  const doc = createEmptyDocument('2026-01-01T00:00:00.000Z');
  doc.project = { ...doc.project, id: 'ten-sites', name: 'Harbour group network' };
  const L = doc.layers[0]!.id;
  const users = createLayer('Users', 1, { id: 'layer-users' });
  doc.layers.push(users);
  const place = (id: string, name: string, kind: 'site' | 'building' | 'room', parentId?: string) => {
    doc.locations.push(createLocation(name, kind, { id, ...(parentId ? { parentId } : {}) }));
    return id;
  };

  const devices: Device[] = [];
  const links: Link[] = [];
  const add = (type: DeviceType, name: string, at?: string, ip?: string) => {
    const onUsers = ['end-user', 'printer', 'access-point', 'ip-phone', 'laptop'].includes(type);
    devices.push(createDevice(type, 0, 0, onUsers ? users.id : L, { id: `d-${name}`, name, locationId: at, managementIp: ip }));
    return `d-${name}`;
  };
  const link = (a: string, b: string, more: Partial<Link> = {}) =>
    void links.push(createLink(a, b, L, { id: `l-${links.length + 1}`, ...more }));
  const wan = (a: string, b: string, name: string, bandwidth: string) => link(a, b, { name, bandwidth });
  const trunk = { vlan: '10,20,30', mode: 'trunk' as const };

  const ispA = add('isp', 'Provider North');
  const ispB = add('isp', 'Provider South');

  // Head office: 28 devices.
  const hq = place('loc-hq', 'Head office', 'site');
  const main = place('loc-hq-main', 'Main building', 'building', hq);
  const serverRoom = place('loc-hq-room', 'Server room', 'room', main);
  const hqIp = (n: number) => `192.0.2.${n}`;
  const hqRtr = [1, 2].map((i) => add('router', `hq-rtr-${i}`, serverRoom, hqIp(i + 1)));
  const hqFw = [1, 2].map((i) => add('firewall', `hq-fw-${i}`, serverRoom, hqIp(i + 3)));
  const hqCore = [1, 2].map((i) => add('switch', `hq-core-${i}`, serverRoom, hqIp(i + 5)));
  const hqAcc = [1, 2, 3, 4, 5, 6].map((i) => add('switch', `hq-acc-${i}`, main, hqIp(i + 10)));
  const hqSrv = [1, 2, 3, 4].map((i) => add('server', `hq-srv-${i}`, serverRoom, hqIp(i + 20)));
  const hqNas = add('nas', 'hq-nas-1', serverRoom, hqIp(30));
  const hqWlc = add('wireless-controller', 'hq-wlc-1', serverRoom, hqIp(31));
  const hqAp = [1, 2, 3, 4].map((i) => add('access-point', `hq-ap-${i}`, main, hqIp(i + 40)));
  const hqPc = [1, 2, 3, 4].map((i) => add('end-user', `hq-pc-${i}`, main, hqIp(i + 60)));
  const hqPrn = [1, 2].map((i) => add('printer', `hq-prn-${i}`, main, hqIp(i + 80)));

  // Recovery site: 12 devices.
  const dr = place('loc-dr', 'Recovery site', 'site');
  const drRoom = place('loc-dr-room', 'Hall 1', 'room', dr);
  const drIp = (n: number) => `192.0.2.${128 + n}`;
  const drRtr = [1, 2].map((i) => add('router', `dr-rtr-${i}`, drRoom, drIp(i + 1)));
  const drFw = [1, 2].map((i) => add('firewall', `dr-fw-${i}`, drRoom, drIp(i + 3)));
  const drCore = [1, 2].map((i) => add('switch', `dr-core-${i}`, drRoom, drIp(i + 5)));
  const drSrv = [1, 2, 3, 4].map((i) => add('server', `dr-srv-${i}`, drRoom, drIp(i + 20)));
  const drNas = [1, 2].map((i) => add('nas', `dr-nas-${i}`, drRoom, drIp(i + 30)));

  const pair = (a: string[], b: string[], more?: Partial<Link>) => a.forEach((x) => b.forEach((y) => link(x, y, more)));
  wan(ispA, hqRtr[0]!, 'Internet, north', '1G');
  wan(ispB, hqRtr[1]!, 'Internet, south', '1G');
  pair(hqRtr, hqFw, { bandwidth: '10G' });
  link(hqFw[0]!, hqFw[1]!, { name: 'Failover', style: 'dashed' });
  pair(hqFw, hqCore, { bandwidth: '10G' });
  link(hqCore[0]!, hqCore[1]!, { bandwidth: '40G' });
  pair(hqCore, hqAcc);
  pair(hqCore, hqSrv);
  pair(hqCore, [hqNas]);
  link(hqCore[0]!, hqWlc, { vlan: '20' });
  hqAp.forEach((id, i) => link(hqAcc[i]!, id, { vlan: '20' }));
  hqPc.forEach((id, i) => link(hqAcc[i]!, id, { vlan: '10' }));
  hqPrn.forEach((id, i) => link(hqAcc[4 + i]!, id, { vlan: '10' }));

  wan(ispA, drRtr[0]!, 'Internet, north', '1G');
  wan(ispB, drRtr[1]!, 'Internet, south', '1G');
  pair(drRtr, drFw, { bandwidth: '10G' });
  link(drFw[0]!, drFw[1]!, { name: 'Failover', style: 'dashed' });
  pair(drFw, drCore, { bandwidth: '10G' });
  link(drCore[0]!, drCore[1]!, { bandwidth: '40G' });
  pair(drCore, drSrv);
  pair(drCore, drNas);
  hqCore.forEach((id, i) => wan(id, drCore[i]!, `Dark fibre ${i + 1}`, '10G'));

  // Branches: 6 devices each, on the first provider and a tunnel to the head office. The first
  // three have a second provider too.
  branches.forEach((town, i) => {
    const at = place(`loc-${town}`, `${town} branch`, 'site');
    const n = town.toLowerCase();
    const ip = (k: number) => `198.51.100.${(i % 8) * 32 + k}`;
    const rtr = add('router', `${n}-rtr`, at, ip(1));
    const sw = add('switch', `${n}-sw`, at, ip(2));
    const ap = add('access-point', `${n}-ap`, at, ip(3));
    const pcs = [1, 2].map((k) => add('end-user', `${n}-pc-${k}`, at, ip(9 + k)));
    const prn = add('printer', `${n}-prn`, at, ip(20));
    wan(ispA, rtr, 'Internet, north', '200M');
    wan(hqRtr[i % 2]!, rtr, `Tunnel ${town}`, '200M');
    if (i < 3) wan(ispB, rtr, 'Internet, south', '100M');
    link(rtr, sw, { bandwidth: '1G', ...trunk });
    link(sw, ap, { vlan: '20' });
    for (const pc of pcs) link(sw, pc, { vlan: '10' });
    link(sw, prn, { vlan: '10' });
  });
  // One mistake to find: two devices in the Cedar branch have one address.
  const twin = devices.find((d) => d.id === 'd-cedar-prn');
  if (twin) twin.managementIp = '198.51.100.74';

  // As an import leaves it: arranged by what is connected to what, the sites mixed.
  const at = autoLayoutPositions(devices, links);
  for (const d of devices) Object.assign(d, at.get(d.id));

  const racked = (rackId: string, site: string, room: string) => {
    const name = (s: string) => `${site}-${s}`;
    let ru = 42;
    const put = (type: DeviceType, n: string, span: number, more: Partial<Device> = {}) => {
      ru -= span;
      devices.push(createDevice(type, PARKED, PARKED, L, { id: `d-${name(n)}`, name: name(n), rackId, ru: ru + 1, ruSpan: span, ...more }));
      return `d-${name(n)}`;
    };
    const ports = (n: string, k: number) => Array.from({ length: k }, (_, i) => createInterface(`${i + 1}`, { id: `${name(n)}:${i + 1}`, kind: 'rj45' }));
    doc.racks.push(createRack(`${site.toUpperCase()} rack 1`, 42, { id: rackId, locationId: room, depthMm: 900 }));
    put('patch-panel', 'patch-1', 1, { interfaces: ports('patch-1', 24) });
    put('generic', 'cm-1', 1, { rackAccessory: 'cable-manager' });
    const tor = [1, 2].map((i) => put('switch', `tor-${i}`, 1, { interfaces: ports(`tor-${i}`, 24) }));
    put('generic', 'cm-2', 1, { rackAccessory: 'cable-manager' });
    put('patch-panel', 'patch-2', 1, { interfaces: ports('patch-2', 24) });
    const hosts = [1, 2, 3, 4].map((i) => put('server', `host-${i}`, 2, { interfaces: ports(`host-${i}`, 2) }));
    put('generic', 'blank-1', 1);
    put('generic', 'shelf-1', 1);
    put('ups', 'pdu-a', 1);
    put('ups', 'pdu-b', 1);
    put('ups', 'ups-1', 2);
    const n = (id: string) => id.slice(2);
    hosts.forEach((h, i) =>
      doc.rackCables.push(createRackCable({ deviceId: h, ifaceId: `${n(h)}:1` }, { deviceId: tor[0]!, ifaceId: `${n(tor[0]!)}:${i + 1}` }, '#2563eb', { id: `c-${site}-${i}` })),
    );
  };
  racked('rack-hq', 'hq', serverRoom);
  racked('rack-dr', 'dr', drRoom);

  doc.devices = devices;
  doc.links = links;
  doc.vlans = [createVlan(10, 'Staff'), createVlan(20, 'Wireless'), createVlan(30, 'Servers')];
  doc.subnets = [
    createSubnet('192.0.2.0/25', { name: 'Head office', gateway: hqIp(1) }),
    createSubnet('192.0.2.128/25', { name: 'Recovery site', gateway: drIp(1) }),
    ...branches.slice(0, 8).map((t, i) => createSubnet(`198.51.100.${i * 32}/27`, { name: `${t} branch`, gateway: `198.51.100.${i * 32 + 1}` })),
  ];
  doc.views = [
    createView('Backbone', { id: 'view-backbone', hiddenLayers: [users.id] }),
    createView('Everyone', { id: 'view-all' }),
  ];
  return doc;
}
