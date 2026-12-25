import type { DeviceType } from './types';
import { carriesPower, linkMisfit, misfit, type PortAt } from './portFit';

const port = (name: string, kind?: string, type: DeviceType = 'server', speed?: string): PortAt => ({
  device: { type, name: 'box' },
  iface: { name, kind, speed },
});
const fits = (a: PortAt, b: PortAt) => {
  // The order in which someone picks the two ends never matters.
  expect(misfit(a, b) === null).toBe(misfit(b, a) === null);
  return misfit(a, b) === null;
};
const rj45 = port('Gi1/0/1', 'RJ45', 'switch');

describe('power and data', () => {
  it('never join', () => {
    for (const p of [port('PSU-A'), port('PSU 1'), port('AC in'), port('C13-1', undefined, 'ups'), port('C14'), port('x', 'IEC C13'), port('Outlet 4', undefined, 'ups'), port('7', undefined, 'ups')])
      for (const d of [rj45, port('eth0'), port('nic0'), port('Gi1/0/1', undefined, 'switch'), port('1', undefined, 'patch-panel'), port('SFP1', 'SFP+'), port('LC1', undefined, 'patch-panel')])
        expect(fits(p, d), `${p.iface.name} with ${d.iface.name}`).toBe(false);
  });

  it('say why, and what would work', () => {
    expect(misfit(rj45, port('PSU-A'))).toBe('PSU-A is a power inlet. It takes a power cord, not a network cable.');
    expect(misfit(port('C13-1', undefined, 'ups'), rj45)).toBe('C13-1 is a power outlet. It takes a power cord, not a network cable.');
  });

  it('leaves names alone that only sound like power', () => {
    for (const n of ['Power management', 'power-mgmt-port', 'PSUEDO0', 'psu-monitoring', 'C130', 'Spec C13 row'])
      expect(fits(port(n), rj45), n).toBe(true);
    expect(fits(port('mgmt', 'Power management'), rj45)).toBe(true);
    // Row C, number 13 of a patch panel.
    expect(fits(port('C13', undefined, 'patch-panel'), rj45)).toBe(true);
  });

  it('lets a UPS have a network port', () => {
    expect(fits(port('Network', undefined, 'ups'), rj45)).toBe(true);
    expect(fits(port('Port 1', 'RJ45', 'ups'), rj45)).toBe(true);
    expect(carriesPower(port('eth0', undefined, 'ups'))).toBe(false);
    expect(carriesPower(port('Outlet 1', undefined, 'ups'))).toBe(true);
  });
});

describe('power with power', () => {
  const [c13, c14, c19, c20] = ['C13', 'C14', 'C19', 'C20'].map((k) => port('p', k)) as [PortAt, PortAt, PortAt, PortAt];
  it('is an outlet with an inlet of its size', () => {
    expect([fits(c13, c14), fits(c19, c20)]).toEqual([true, true]);
    expect([fits(c13, c20), fits(c19, c14), fits(c13, c13), fits(c14, c14), fits(c13, c19)]).toEqual([false, false, false, false, false]);
    expect(misfit(c13, c20)).toContain('C13 goes with C14, and C19 with C20');
    expect(misfit(c13, c19)).toContain('from an outlet to an inlet');
    expect(misfit(port('PSU-A'), port('PSU-B'))).toContain('both power inlets');
  });
  it('allows a size that is not known', () => {
    expect(fits(port('C19-2', undefined, 'ups'), port('PSU-A'))).toBe(true);
    expect(fits(port('p', 'Schuko'), c14)).toBe(true);
    expect(fits(port('p', 'C13/C14'), c13)).toBe(true);
  });
});

describe('data with data', () => {
  const [lc, sc, mpo] = ['LC/UPC', 'SC', 'MPO-12'].map((k) => port('p', k)) as [PortAt, PortAt, PortAt];
  const [sfp, qsfp] = ['SFP+', 'QSFP28'].map((k) => port('p', k)) as [PortAt, PortAt];
  it('keeps RJ45 away from fixed fibre and QSFP', () => {
    expect([lc, sc, mpo, qsfp].map((p) => fits(rj45, p))).toEqual([false, false, false, false]);
    expect(misfit(port('7', 'RJ45', 'patch-panel'), port('LC3', undefined, 'patch-panel'))).toBe(
      'Port 7 of box takes an RJ45 plug and LC3 a fibre one (LC). Use two copper ports, two fibre ports, or an SFP port with the right module.',
    );
    expect(fits(rj45, port('Hu1/0/1', undefined, 'switch'))).toBe(false);
    expect(fits(rj45, port('Ethernet1/1', undefined, 'switch', '100G'))).toBe(false);
  });
  it('puts any cable in an SFP cage, and fibre with fibre', () => {
    expect([rj45, lc, sc, mpo, sfp, qsfp].map((p) => fits(sfp, p))).toEqual(Array(6).fill(true));
    expect([fits(lc, sc), fits(qsfp, mpo), fits(lc, lc), fits(rj45, rj45)]).toEqual([true, true, true, true]);
    expect(fits(port('p', 'RJ45/SFP combo'), lc)).toBe(true);
  });
  it('allows what it cannot place', () => {
    for (const u of [port(''), port('uplink'), port('p', 'USB'), port('p', 'fiber'), port('Gi1/0/1', undefined, 'switch')])
      for (const d of [lc, sfp, rj45]) expect(fits(u, d)).toBe(true);
    expect(fits(port('uplink'), port('C13-1', undefined, 'ups'))).toBe(true);
  });
  it('reads 10GBASE-T and RJ-45 as copper', () => {
    for (const k of ['10GBASE-T', 'RJ-45', 'Cat6a']) expect(fits(port('p', k), lc), k).toBe(false);
  });
});

it('reads the ports of a link by id, else by the text on it', () => {
  const device = (id: string, type: DeviceType, name: string) => ({ id, type, name, interfaces: [{ id: `${id}-1`, name: 'PSU-A' }] }) as never;
  const by = (id: string) => (id === 'a' ? device('a', 'server', 'web') : device('b', 'switch', 'sw'));
  const link = { sourceId: 'a', targetId: 'b' };
  expect(linkMisfit(by, link)).toBeNull();
  expect(linkMisfit(by, { ...link, sourceIfaceId: 'a-1', targetInterface: 'Gi1/0/1' })).toContain('PSU-A is a power inlet');
  expect(linkMisfit(by, { ...link, sourceInterface: 'eth0', targetInterface: 'Gi1/0/1' })).toBeNull();
});
