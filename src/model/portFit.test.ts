import type { DeviceType } from './types';
import { carriesPower, connector, linkMisfit, misfit, ruleFor, type Connector, type PortAt } from './portFit';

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
    expect([fits(c13, c20), fits(c13, c13), fits(c14, c14), fits(c13, c19)]).toEqual([false, false, false, false]);
    // The inlet draws no more than its own 10 A, and such a cord is sold.
    expect(fits(c19, c14)).toBe(true);
    expect(misfit(c13, c20)).toBe('P is a C20 inlet and may draw 16 A. P is a C13 outlet, made for 10 A. Join p to a C19 outlet.');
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
  it('keeps RJ45 away from QSFP, and leaves fibre to what goes in between', () => {
    expect(fits(rj45, qsfp)).toBe(false);
    expect([lc, sc, mpo].map((p) => ruleFor(connector(rj45), connector(p)))).toEqual(['jack-fibre', 'jack-fibre', 'jack-fibre']);
    expect(fits(rj45, port('Hu1/0/1', undefined, 'switch'))).toBe(false);
    expect(fits(rj45, port('Ethernet1/1', undefined, 'switch', '100G'))).toBe(false);
  });
  it('puts any cable in an SFP cage, and fibre with fibre', () => {
    expect([rj45, lc, sc, mpo, sfp, qsfp].map((p) => fits(sfp, p))).toEqual(Array(6).fill(true));
    expect([fits(lc, sc), fits(qsfp, mpo), fits(lc, lc), fits(rj45, rj45)]).toEqual([true, true, true, true]);
    expect(fits(port('p', 'RJ45/SFP combo'), lc)).toBe(true);
  });
  it('allows what it cannot place', () => {
    for (const u of [port(''), port('uplink'), port('p', 'something else'), port('Gi1/0/1', undefined, 'switch')])
      for (const d of [lc, sfp, rj45]) expect(fits(u, d)).toBe(true);
    expect(fits(port('uplink'), port('C13-1', undefined, 'ups'))).toBe(true);
  });
  it('reads 10GBASE-T and RJ-45 as copper', () => {
    for (const k of ['10GBASE-T', 'RJ-45', 'Cat6a']) expect(connector(port('p', k)).is, k).toBe('rj45');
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

describe('what a port is, by its kind', () => {
  it.each<[string, Connector]>([
    ['RJ45', { is: 'rj45' }],
    ['1000BASE-T', { is: 'rj45' }],
    ['SFP', { is: 'cage' }],
    ['SFP+', { is: 'cage', size: 'SFP+' }],
    ['sfp-plus', { is: 'cage', size: 'SFP+' }],
    ['SFP28', { is: 'cage', size: 'SFP28' }],
    ['SFP56', { is: 'cage', size: 'SFP56' }],
    ['QSFP+', { is: 'wide-cage', size: 'QSFP+' }],
    ['QSFP28', { is: 'wide-cage', size: 'QSFP28' }],
    ['QSFP56', { is: 'wide-cage', size: 'QSFP56' }],
    ['QSFP-DD', { is: 'wide-cage', size: 'QSFP-DD' }],
    ['OSFP', { is: 'wide-cage', size: 'OSFP' }],
    ['RJ45/SFP combo', { is: 'cage', jack: true }],
    ['16G Fibre Channel', { is: 'cage', fc: true }],
    ['32GFC', { is: 'cage', fc: true }],
    ['LC OS2', { is: 'fibre', plug: 'LC', mode: 'single-mode' }],
    ['MPO multimode', { is: 'fibre', plug: 'MPO', mode: 'multimode' }],
    ['FC', { is: 'fibre', plug: 'FC' }],
    ['GPON SC', { is: 'fibre', plug: 'SC', mode: 'single-mode' }],
    ['F', { is: 'coax', plug: 'F' }],
    ['DOCSIS', { is: 'coax', plug: 'F' }],
    ['BNC', { is: 'coax', plug: 'BNC' }],
    ['Console RJ45', { is: 'console', shape: 'RJ45' }],
    ['USB console', { is: 'console', shape: 'USB' }],
    ['DB-9', { is: 'console', shape: 'DB9' }],
    ['USB-C', { is: 'usb' }],
    ['StackWise-480', { is: 'stack', family: 'StackWise-480' }],
    ['Stacking', { is: 'stack' }],
    ['RJ11', { is: 'phone' }],
    ['IEC C16', { is: 'power', flow: 'in', size: 'C15' }],
    ['Schuko', { is: 'power', size: 'wall' }],
    ['DC input', { is: 'power', flow: 'in', size: 'dc' }],
  ])('%s', (kind, is) => expect(connector(port('p', kind))).toEqual(is));

  it('reads the module that is in a cage, and only in one that takes it', () => {
    const at = (kind: string, module: string) => connector({ device: { type: 'switch' }, iface: { name: 'p', kind, module } });
    expect(at('SFP+', '10gbase-t')).toEqual({ is: 'rj45' });
    expect(at('SFP+', 'SFP-10G-LR')).toEqual({ is: 'fibre', plug: 'LC', mode: 'single-mode' });
    expect(at('SFP+', 'a word nobody knows')).toEqual({ is: 'cage', size: 'SFP+' });
    expect(at('RJ45', '10gbase-sr')).toEqual({ is: 'rj45' });
  });
});

describe('the table, for each pair both ways', () => {
  const of = (kind: string) => connector(port('p', kind));
  it.each([
    ['SFP+', 'RJ45', 'cage-jack'], ['RJ45/SFP combo', 'RJ45', 'fits'], ['RJ45', 'LC', 'jack-fibre'], ['RJ45', 'QSFP28', 'never'],
    ['SFP+', 'SFP28', 'cage-cage'], ['QSFP28', 'QSFP+', 'cage-cage'], ['SFP+', 'LC', 'cage-fibre'], ['QSFP28', 'SFP28', 'wide-cage'],
    ['LC', 'SC', 'fits'], ['LC OM4', 'LC OS2', 'fibre-modes'], ['MPO', 'LC', 'fan-out'], ['F', 'BNC', 'coax-plugs'], ['F', 'SMA', 'never'],
    ['F', 'RJ45', 'never'], ['Console DB9', 'RJ45', 'fits'], ['USB', 'LC', 'never'], ['RJ11', 'RJ45', 'fits'], ['16G Fibre Channel', 'RJ45', 'never'],
    ['StackWise-480', 'StackWise-320', 'never'], ['StackWise-480', 'StackWise', 'fits'], ['StackWise-480', 'SFP+', 'never'], ['Stacking', 'SFP+', 'fits'],
    ['C13', 'C14', 'fits'], ['C13', 'C16', 'fits'], ['C13', 'C8', 'fits'], ['C13', 'C20', 'never'], ['C19', 'C14', 'fits'], ['C19', 'C8', 'never'],
    ['Schuko', 'C20', 'fits'], ['C13', 'DC input', 'never'], ['RJ45', 'something else', 'fits'],
  ])('%s and %s: %s', (a, b, rule) => {
    expect(ruleFor(of(a), of(b))).toBe(rule);
    expect(ruleFor(of(b), of(a))).toBe(rule);
  });
});
