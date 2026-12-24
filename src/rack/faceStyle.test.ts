import { describe, expect, it } from 'vitest';
import { couplerColor, faceStyleFor, isC19, isFibrePort, isOpticalPort, isQuadPort } from './faceStyle';
import { RACK_DEVICE_PRESETS } from './rackDevicePresets';
import type { Device, DeviceType } from '@/model/types';

const dev = (type: DeviceType, over: Partial<Device> = {}): Device => ({
  id: 'd', kind: 'device', type, name: 'x', x: 0, y: 0, width: 56, height: 40, layerId: 'L', interfaces: [], ...over,
});
const ports = (names: string[]) => names.map((name, i) => ({ id: `p${i}`, name }));

describe('faceStyleFor', () => {
  it('gives each dedicated library unit its own face, numbered or not', () => {
    const want: Record<string, string | null> = {
      'sw-48': null, 'sw-spine': null, router: null, firewall: null, 'server-1u': null, 'server-2u': null, storage: null, ups: null, 'patch-24': null, 'cable-mgr': null,
      console: 'console', blade: 'blade', 'gpu-4u': 'gpu', 'nas-1u': 'nas', tape: 'tape', psu: 'psu', fiber: 'fiber', 'fiber-48': 'fiber', kvm: 'kvm', pc: 'pc', blank: 'blank', brush: 'brush', shelf: 'shelf',
    };
    for (const p of RACK_DEVICE_PRESETS) {
      if (!(p.key in want)) continue;
      const d = dev(p.type, {
        name: `${p.name ?? p.label.replace(/ \(.*/, '')} 2`, ruSpan: p.span, rackAccessory: p.accessory,
        interfaces: ports(Array.from({ length: p.ports }, (_, i) => p.portName(i))),
      });
      expect(faceStyleFor(d), p.key).toBe(want[p.key]);
    }
  });

  it('a 1U unit named "chassis" is a server, not a squeezed blade bay', () => {
    expect(faceStyleFor(dev('server', { name: 'chassis-01', ruSpan: 1 }))).toBeNull();
    expect(faceStyleFor(dev('server', { name: 'chassis-01', ruSpan: 6 }))).toBe('blade');
  });

  it('a network box never falls through to a blanking panel', () => {
    for (const t of ['router', 'firewall', 'load-balancer', 'wireless-controller', 'access-point'] as DeviceType[]) expect(faceStyleFor(dev(t))).toBeNull();
  });
});

describe('which ports are cages', () => {
  const o = (name: string, kind?: string, speed?: string) => isOpticalPort({ name, kind, speed });
  it('reads media first, then the name, then speed', () => {
    for (const n of ['Te1/1', 'TenGigabitEthernet1/0/1', 'Hu1/0/32', 'Fo1/1', 'xe-0/0/0', 'et-0/0/48', 'sfp-sfpplus1', 'SFP1', '25G-3']) expect(o(n), n).toBe(true);
    for (const n of ['Gi1/0/1', 'eth0', 'nic1', 'tty4', '12', 'Test 1', 'uplink', 'hub2', 'Tw1/0/1', '1g-1']) expect(o(n), n).toBe(false);
    expect(o('port1', 'SFP+')).toBe(true);
    expect(o('port1', 'LC/UPC')).toBe(true);
    expect(o('port1', '10GBASE-SR')).toBe(true);
    expect(o('Te1/1', 'RJ45')).toBe(false);
    expect(o('port1', '10GBASE-T')).toBe(false);
    expect(o('port1', undefined, '25G')).toBe(true);
    expect(o('port1', undefined, '1G')).toBe(false);
  });
  it('slot/port Ethernet is a cage on a switch and copper on a firewall', () => {
    expect(isOpticalPort({ name: 'Ethernet1/1' }, 'switch')).toBe(true);
    expect(isOpticalPort({ name: 'ethernet1/1' }, 'firewall')).toBe(false);
  });
  it('40G and up is the wide cage', () => {
    expect(isQuadPort({ name: 'Hu1/0/1' })).toBe(true);
    expect(isQuadPort({ name: 'p1', kind: 'QSFP28' })).toBe(true);
    expect(isQuadPort({ name: 'p1', speed: '100G' })).toBe(true);
    expect(isQuadPort({ name: 'Te1/1' })).toBe(false);
    expect(isQuadPort({ name: 'p1', kind: 'SFP28', speed: '25G' })).toBe(false);
  });
});

describe('couplers and outlets', () => {
  it('colours a coupler by its fibre mode', () => {
    const d = { name: 'Fiber patch', model: undefined };
    const seen = ['LC/OM4', 'LC/OS2', 'LC/APC', 'LC/OM5'].map((kind) => couplerColor({ name: 'LC1', kind }, d));
    expect(new Set(seen).size).toBe(4);
    expect(couplerColor({ name: 'LC1' }, d)).toBe(seen[0]);
  });
  it('keeps keystones and couplers apart', () => {
    expect(isFibrePort({ name: 'LC12' })).toBe(true);
    expect(isFibrePort({ name: '12' })).toBe(false);
    expect(isFibrePort({ name: 'LC12', kind: 'RJ45' })).toBe(false);
  });
  it('a C19 by name wins over the media stamped on every outlet', () => {
    expect(isC19({ name: 'C19-1', kind: 'C13' })).toBe(true);
    expect(isC19({ name: 'C13-1', kind: 'C13' })).toBe(false);
    expect(isC19({ name: 'Outlet 1', kind: 'C19' })).toBe(true);
  });
});
