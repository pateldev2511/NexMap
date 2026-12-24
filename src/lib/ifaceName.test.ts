import { describe, it, expect } from 'vitest';
import {
  interfaceKey,
  isInterfaceName,
  isManagementInterface,
  isVirtualInterface,
  normalizeInterfaceName,
  normalizeSpeed,
} from './ifaceName';

describe('interface names', () => {
  it.each([
    ['GigabitEthernet1/0/1', 'Gi1/0/1'],
    ['Gig 1/0/1', 'Gi1/0/1'],
    ['gi1/0/1', 'Gi1/0/1'],
    ['TenGigabitEthernet1/1/1', 'Te1/1/1'],
    ['TwentyFiveGigE1/0/1', 'Twe1/0/1'],
    ['TwoGigabitEthernet1/0/1', 'Tw1/0/1'],
    ['FastEthernet0/1', 'Fa0/1'],
    ['Ethernet1/1', 'Eth1/1'],
    ['Et1', 'Eth1'],
    ['port-channel10', 'Po10'],
    ['Vlan10', 'Vl10'],
    ['GigabitEthernet0/0.100', 'Gi0/0.100'],
    ['eth0', 'eth0'],
    ['ge-0/0/0', 'ge-0/0/0'],
    ['constructor1/1', 'constructor1/1'],
  ])('%s is %s', (raw, want) => expect(normalizeInterfaceName(raw)).toBe(want));

  it('refuses blanks and absurd lengths', () => {
    expect(normalizeInterfaceName('  ')).toBeUndefined();
    expect(normalizeInterfaceName('x'.repeat(65))).toBeUndefined();
    expect(interfaceKey('')).toBe('');
  });

  it('gives one key to every spelling of a port, and different keys to different ports', () => {
    expect(interfaceKey('GIGABITETHERNET1/0/1')).toBe(interfaceKey('Gi1/0/1'));
    expect(interfaceKey('Management1')).toBe(interfaceKey('Ma1'));
    expect(interfaceKey('Gi1/0/1')).not.toBe(interfaceKey('Gi1/0/11'));
    expect(interfaceKey('Gi1/0/1')).not.toBe(interfaceKey('Te1/0/1'));
    expect(interfaceKey('Twe1/0/1')).not.toBe(interfaceKey('Tw1/0/1'));
  });

  it('knows ports from prose, and sockets from virtual interfaces', () => {
    expect(isInterfaceName('Gi1/0/1')).toBe(true);
    expect(isInterfaceName('mgmt0')).toBe(true);
    expect(isInterfaceName('building7')).toBe(false);
    expect(isVirtualInterface('Vlan10')).toBe(true);
    expect(isVirtualInterface('Port-channel1')).toBe(true);
    expect(isVirtualInterface('Gi0/0.10')).toBe(true);
    expect(isVirtualInterface('Gi1/0/1')).toBe(false);
    expect(isManagementInterface('Management1')).toBe(true);
    expect(isManagementInterface('Gi1/0/1')).toBe(false);
  });
});

describe('speeds', () => {
  it.each([
    ['a-1000', '1G'],
    ['1000', '1G'],
    ['1 Gbps', '1G'],
    ['10G', '10G'],
    ['a-10G', '10G'],
    ['a-100', '100M'],
    ['100M', '100M'],
    ['2500', '2.5G'],
    ['auto', undefined],
    ['', undefined],
    ['fast', undefined],
  ])('%s is %s', (raw, want) => expect(normalizeSpeed(raw)).toBe(want));
});
