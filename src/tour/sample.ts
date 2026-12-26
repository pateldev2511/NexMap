/** The small designs the tours work on when they are taken from the menu. Thrown away afterwards. */
import { buildStart } from '@/ui/firstrun/projectStart';
import { connector } from '@/model/portFit';
import { question, type JoinScene } from '@/rack/joining';
import { deviceLayout, freshLayout } from '@/rack/deviceLayouts';
import { feedOfSupplies } from '@/model/parts';
import { createEmptyDocument } from '@/model/schema';
import type { Device, Interface, NexMapDocument, RackCableEnd } from '@/model/types';
import { useProjectStore } from '@/store/projectStore';
import type { TourKey } from './tour';

const store = useProjectStore.getState;
const SAMPLE = 'A sample to try';

function named(doc: NexMapDocument): NexMapDocument {
  return { ...doc, project: { ...doc.project, name: SAMPLE } };
}

/** Open the sample of a tour. What was open waits behind it. False when it can't. */
export function openSampleOf(key: TourKey): boolean {
  const now = new Date().toISOString();
  if (key === 'diagram') return store().openSample(named(buildStart({ what: 'network', template: 'home-wifi' }, now).doc));
  if (key === 'racks') return store().openSample(named(buildStart({ what: 'rack', template: 'office-idf-12u' }, now).doc));
  if (!store().openSample(named(createEmptyDocument(now)))) return false;
  fillCables();
  // Once more, so that Undo doesn't take the sample apart.
  return store().openSample(store().getDocument());
}

/** A rack with cables of several kinds, and ports that do not go together by themselves. */
function fillCables(): void {
  const rack = store().addRack('Sample rack');
  store().updateRack(rack, {}, { ruHeight: 9 });
  for (const [key, name, ru] of [['panel-24-rear', 'patch-01', 9], ['switch-48-stack', 'sw-01', 8], ['switch-48-stack', 'sw-02', 7], ['firewall-2psu', 'fw-01', 6], ['server-2u-2', 'web-01', 3]] as const) {
    const layout = deviceLayout(key)!;
    const { parts, interfaces, redundancy } = freshLayout(layout);
    store().mountNewDevice(
      layout.type,
      { name, interfaces, parts, redundancy, watts: layout.watts, weightKg: layout.weightKg, powerFeed: feedOfSupplies({ parts }) },
      rack,
      { ru, ruSpan: layout.span, mount: 'rack', side: 'front', bay: 'full', depth: 'full' },
    );
  }
  const end = (name: string, port: string): RackCableEnd | null => {
    const d = store().devicesAll().find((x) => x.name === name);
    const i = d?.interfaces?.find((x) => x.name === port);
    return d && i ? { deviceId: d.id, ifaceId: i.id } : null;
  };
  const join = (a: RackCableEnd | null, b: RackCableEnd | null, way?: string) => {
    if (!a || !b) return;
    const found = way ? question(scene(), a, b) : null;
    const chosen = found?.ways.find((w) => w.key === way);
    store().connectRackCable(a, b, null, undefined, 3, chosen && { way: chosen });
  };
  for (let i = 1; i <= 4; i++) join(end('patch-01', String(i)), end('sw-01', `Gi1/0/${i}`));
  join(end('sw-01', 'Te1/1/1'), end('fw-01', 'x1'), 'dac');
  join(end('sw-02', 'Te1/1/1'), end('fw-01', 'x2'), 'optics-multi');
  join(end('sw-01', 'MGMT'), end('web-01', 'MGMT'));
  join(end('sw-01', 'Stack 1'), end('sw-02', 'Stack 2'));
  join(end('sw-01', 'Stack 2'), end('sw-02', 'Stack 1'));
  store().endEdit();
  store().select([]);
}

const scene = (): JoinScene => ({
  deviceOf: (id) => store().getDevice(id),
  devices: () => store().devicesAll(),
  racks: () => store().racksAll(),
  cables: store().rackCablesAll(),
});

/** The free ports on the front of the gear in the racks. */
function freePorts(): { device: Device; port: Interface; end: RackCableEnd }[] {
  const used = new Set(store().rackCablesAll().flatMap((c) => [c.aEnd, c.bEnd].map((e) => e.ifaceId)));
  return store()
    .devicesAll()
    .filter((d) => d.ru != null && d.type !== 'ups')
    .flatMap((device) =>
      (device.interfaces ?? [])
        .filter((p) => p.side !== 'rear' && !used.has(p.id))
        .map((port) => ({ device, port, end: { deviceId: device.id, ifaceId: port.id } })),
    );
}

/** Two free ports on different devices: that need something in between, or that don't. */
export function pairOfPorts(unlike: boolean): [RackCableEnd, RackCableEnd] | null {
  const free = freePorts();
  const is = (x: (typeof free)[number]): string => connector({ device: x.device, iface: x.port }).is;
  // One of a kind for each device is enough to find a pair.
  const some = free.filter((x, i) => free.findIndex((y) => y.device === x.device && is(y) === is(x)) === i);
  const plain = some.filter((x) => is(x) === 'rj45' || is(x) === 'network');
  for (const a of unlike ? some.filter((x) => is(x) === 'cage') : plain)
    for (const b of plain) {
      if (a.device === b.device) continue;
      const found = question(scene(), a.end, b.end);
      if (unlike ? found?.needed && found.ways.length > 0 : !found?.needed) return [a.end, b.end];
    }
  return null;
}
