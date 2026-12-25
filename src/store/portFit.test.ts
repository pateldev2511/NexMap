/** Every way to join two ports refuses a pair whose plugs don't fit; imports and old projects keep theirs. */
import { beforeEach, describe, expect, it } from 'vitest';
import { createDevice, createInterface, createLink } from '@/model/schema';
import type { DeviceType } from '@/model/types';
import { useProjectStore } from './projectStore';

const s = () => useProjectStore.getState();
beforeEach(() => s().newProject('2026-01-01T00:00:00.000Z'));

function gear(type: DeviceType, name: string, ports: [string, string?][]) {
  const d = createDevice(type, 0, 0, s().defaultLayerId());
  d.name = name;
  d.interfaces = ports.map(([n, kind]) => ({ ...createInterface(n), ...(kind ? { kind } : {}) }));
  return d;
}
/** A switch, a server and a PDU, and an end of a cable by device and port number. */
function setup() {
  const sw = gear('switch', 'core-1', [['Gi1/0/1', 'RJ45'], ['Gi1/0/2', 'RJ45'], ['PSU-A']]);
  const srv = gear('server', 'web-01', [['PSU-A'], ['eth0', 'RJ45'], ['eth1', 'RJ45']]);
  const pdu = gear('ups', 'pdu-a', [['C13-1'], ['C13-2']]);
  s().importObjects([sw, srv, pdu], []);
  const end = (d: typeof sw, i: number) => ({ deviceId: d.id, ifaceId: d.interfaces![i]!.id });
  return { sw, srv, pdu, end };
}
const misfits = () => {
  s().runValidation();
  return s().issues.filter((i) => i.code === 'port-misfit');
};

describe('cables', () => {
  it('are refused where the plug does not fit, one or many', () => {
    const { sw, srv, pdu, end } = setup();
    expect(s().connectRackCable(end(srv, 0), end(sw, 0), '#fff')).toBeNull();
    expect(s().connectRackCable(end(pdu, 0), end(sw, 0), '#fff')).toBeNull();
    expect(s().connectRackCable(end(pdu, 0), end(srv, 0), '#fff')).toBeTruthy();
    expect(
      s().connectRackCables([
        { aEnd: end(pdu, 1), bEnd: end(sw, 1), color: '#fff' },
        { aEnd: end(srv, 1), bEnd: end(sw, 1), color: '#fff' },
      ]),
    ).toBe(1);
  });

  it('keep their plug where it is when moved to a port it does not fit', () => {
    const { sw, srv, end } = setup();
    const id = s().connectRackCable(end(srv, 1), end(sw, 0), '#fff')!;
    expect(s().moveRackCableEnd(id, 'b', end(sw, 2))).toBe(false);
    expect(s().rackCablesAll()[0]!.bEnd).toEqual(end(sw, 0));
    expect(s().moveRackCableEnd(id, 'b', end(sw, 1))).toBe(true);
  });

  it('that no longer fit after an edit, or came in an older project, stay and are reported', () => {
    const { sw, srv, end } = setup();
    s().connectRackCable(end(srv, 1), end(sw, 0), '#fff');
    expect(misfits()).toEqual([]);
    s().updateInterface(sw.id, sw.interfaces![0]!.id, { kind: 'QSFP28' });
    const doc = s().getDocument();
    s().newProject('2026-01-01T00:00:00.000Z');
    s().loadDoc(doc);
    expect(s().rackCablesAll()).toHaveLength(1);
    expect(misfits()).toHaveLength(1);
    expect(misfits()[0]).toMatchObject({ severity: 'warn', objectIds: [srv.id, sw.id] });
    expect(misfits()[0]!.message).toContain('The cable web-01 eth0 to core-1 Gi1/0/1');
  });
});

describe('links', () => {
  it('refuse a port that does not fit the one at the other end, and say why', () => {
    const { sw, srv, end } = setup();
    const link = createLink(srv.id, sw.id, s().defaultLayerId());
    s().importObjects([], [{ ...link, sourceIfaceId: end(srv, 0).ifaceId, sourceInterface: 'PSU-A' }]);
    const l = () => s().linksAll()[0]!;
    s().updateLink(l().id, {}, { targetIfaceId: end(sw, 0).ifaceId, targetInterface: 'Gi1/0/1' });
    expect(l().targetIfaceId).toBeUndefined();
    expect(s().flash).toBe('PSU-A is a power inlet. It takes a power cord, not a network cable.');
  });

  it('come in from an import all the same, and are reported', () => {
    const { sw, srv } = setup();
    const link = { ...createLink(srv.id, sw.id, s().defaultLayerId()), sourceInterface: 'PSU-A', targetInterface: 'Gi1/0/1' };
    const told = s().importObjects([], [link]);
    expect(told).toHaveLength(1);
    expect(told[0]).toContain('web-01 to core-1');
    expect(s().linksAll()).toHaveLength(1);
    expect(misfits()[0]).toMatchObject({ objectIds: [link.id] });
  });
});
