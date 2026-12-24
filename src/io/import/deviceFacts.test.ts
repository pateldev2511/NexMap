import { describe, it, expect } from 'vitest';
import { parseDeviceFacts, sameHost, type DeviceFacts } from './deviceFacts';
import { looksLikeDeviceFacts } from './factsSniff';

const IOS_STATUS = `sw1#show interfaces status

Port      Name               Status       Vlan       Duplex  Speed Type
Gi1/0/1   Reception PC       connected    10         a-full a-1000 10/100/1000BaseTX
Gi1/0/2                      notconnect   20           auto   auto 10/100/1000BaseTX
Gi1/0/3   not connected yet  disabled     1            auto   auto 10/100/1000BaseTX
Te1/1/1   Uplink to core     connected    trunk        full    10G SFP-10GBase-SR
Te1/1/2   L3 link            connected    routed       full    10G SFP-10GBase-LR
Po1                          connected    trunk      a-full  a-10G
`;
const IOS_VLAN = `sw1#show vlan brief

VLAN Name                             Status    Ports
---- -------------------------------- --------- -------------------------------
1    default                          active    Gi1/0/3
10   Front desk                       active    Gi1/0/1, Gi1/0/4,
                                                Gi1/0/5
20   VLAN0020                         active    Gi1/0/2
1002 fddi-default                     act/unsup
`;
const IOS_IP = `sw1#show ip interface brief
Interface              IP-Address      OK? Method Status                Protocol
Vlan1                  unassigned      YES NVRAM  administratively down down
Vlan10                 10.0.10.1       YES NVRAM  up                    up
GigabitEthernet1/0/1   unassigned      YES unset  up                    up
GigabitEthernet0/0     192.168.1.5     YES NVRAM  up                    up
`;
const IOS_MAC = `sw1#show mac address-table
          Mac Address Table
-------------------------------------------

Vlan    Mac Address       Type        Ports
----    -----------       --------    -----
 All    0100.0ccc.cccc    STATIC      CPU
  10    aabb.cc00.0001    DYNAMIC     Gi1/0/6
  10    aabb.cc00.0002    DYNAMIC     Te1/1/1
  20    aabb.cc00.0003    DYNAMIC     Te1/1/1
Total Mac Addresses for this criterion: 4
`;
const INVENTORY = `sw1#show inventory
NAME: "c93xx Stack", DESCR: "c93xx Stack"
PID: C9300-48P         , VID: V02  , SN: FCW1111AAAA

NAME: "Switch 1", DESCR: "C9300-48P"
PID: C9300-48P         , VID: V02  , SN: FCW1111AAAA

NAME: "Switch 1 - Power Supply A", DESCR: "Switch 1 - Power Supply A"
PID: PWR-C1-715WAC     , VID: V01  , SN: LIT2222BBBB
`;
const CONFIG = `Building configuration...

Current configuration : 4242 bytes
!
version 16.12
hostname access-7
!
enable secret 9 $9$verysecret
username admin privilege 15 secret 9 $9$alsosecret
!
banner motd ^C
interface GigabitEthernet9/9/9
Keep out^C
!
vlan 10
 name Front desk
!
vlan 30,40-42
!
interface GigabitEthernet1/0/1
 description Reception PC
 switchport access vlan 10
 switchport mode access
 speed 1000
!
interface TenGigabitEthernet1/1/1
 description Uplink
 switchport trunk native vlan 99
 switchport mode trunk
!
interface Vlan10
 ip address 10.0.10.1 255.255.255.0
 ip address 10.0.11.1 255.255.255.0 secondary
!
ip default-gateway 10.0.10.254
end
`;

const one = (text: string): DeviceFacts => {
  const r = parseDeviceFacts(text);
  expect(r.devices).toHaveLength(1);
  return r.devices[0]!;
};
const port = (d: DeviceFacts, key: string) => d.ports.get(key);

describe('Cisco IOS tables', () => {
  it('show interfaces status: names with spaces, trunks, routed ports, speeds', () => {
    const d = one(IOS_STATUS);
    expect(d.name).toBe('sw1');
    expect(port(d, 'gi1/0/1')).toMatchObject({
      name: 'Gi1/0/1',
      vlan: { value: 10 },
      speed: { value: '1G' },
      description: { value: 'Reception PC' },
    });
    expect(port(d, 'gi1/0/2')?.vlan?.value).toBe(20);
    expect(port(d, 'gi1/0/2')?.speed).toBeUndefined();
    expect(port(d, 'gi1/0/2')?.description).toBeUndefined();
    expect(port(d, 'gi1/0/3')?.description?.value).toBe('not connected yet');
    expect(port(d, 'te1/1/1')).toMatchObject({ trunk: true, speed: { value: '10G' } });
    expect(port(d, 'te1/1/1')?.vlan).toBeUndefined();
    expect(port(d, 'te1/1/2')?.vlan).toBeUndefined();
  });

  it('show vlan brief: wrapped port lists, names with spaces, no FDDI leftovers', () => {
    const d = one(IOS_VLAN);
    expect([...d.vlans]).toEqual([[1, 'default'], [10, 'Front desk'], [20, 'VLAN0020']]);
    for (const k of ['gi1/0/1', 'gi1/0/4', 'gi1/0/5']) expect(port(d, k)?.vlan?.value).toBe(10);
  });

  it('show ip interface brief', () => {
    const d = one(IOS_IP);
    expect(port(d, 'vl10')?.ip?.value).toBe('10.0.10.1');
    expect(port(d, 'gi1/0/1')).toBeDefined();
    expect(port(d, 'gi1/0/1')?.ip).toBeUndefined();
  });

  it('show mac address-table: a VLAN only from a port that heard one device', () => {
    const d = one(IOS_MAC);
    expect(port(d, 'gi1/0/6')).toMatchObject({ macCount: 1, macs: ['aa:bb:cc:00:00:01'], vlan: { value: 10, rank: 1 } });
    expect(port(d, 'te1/1/1')?.macCount).toBe(2);
    expect(port(d, 'te1/1/1')?.vlan).toBeUndefined();
  });

  it('show inventory: the chassis, not its power supply', () => {
    const d = one(INVENTORY);
    expect(d).toMatchObject({ vendor: 'Cisco', model: { value: 'C9300-48P' }, serial: { value: 'FCW1111AAAA' } });
  });

  it('says so when a stack has several serial numbers', () => {
    const r = parseDeviceFacts(
      INVENTORY + '\nNAME: "Switch 2", DESCR: "C9300-48P"\nPID: C9300-48P , VID: V02 , SN: FCW3333CCCC\n',
    );
    expect(r.warnings.join()).toMatch(/sw1 is a stack of 2\. The serial number is member 1's/);
    expect(r.devices[0]!.serial?.value).toBe('FCW1111AAAA');
  });

  it('show version: name, model and system serial without a prompt', () => {
    const d = one(`Cisco IOS Software, C2960X Software (C2960X-UNIVERSALK9-M), Version 15.2(2)E6
acc-3 uptime is 3 weeks, 1 day
cisco WS-C2960X-48TS-L (APM86XXX) processor (revision B0) with 524288K bytes of memory.
Processor board ID FOC1111X0AA
Model number                    : WS-C2960X-48TS-L
System serial number            : FOC2222X0BB
`);
    expect(d).toMatchObject({
      name: 'acc-3',
      vendor: 'Cisco',
      model: { value: 'WS-C2960X-48TS-L' },
      serial: { value: 'FOC2222X0BB' },
    });
  });
});

describe('NX-OS and Arista', () => {
  it('NX-OS: status, vlan lists that include trunks, mac table, version', () => {
    const d = one(`n9k-1# show interface status
--------------------------------------------------------------------------------
Port          Name               Status    Vlan      Duplex  Speed   Type
--------------------------------------------------------------------------------
mgmt0         --                 connected routed    full    1000    --
Eth1/1        server-1           connected 10        full    10G     SFP-H10GB-CU3M
Eth1/2        --                 xcvrAbsen 1         auto    auto    --
n9k-1# show vlan brief
VLAN Name                             Status    Ports
---- -------------------------------- --------- -------------------------------
10   prod                             active    Eth1/1, Eth1/48
20   dev                              active    Eth1/48
n9k-1# show mac address-table
   VLAN     MAC Address      Type      age     Secure NTFY Ports
---------+-----------------+--------+---------+------+----+------------------
*   10     0050.56aa.0001   dynamic  0         F      F    Eth1/7
G    -     5254.0000.0001   static   -         F      F    sup-eth1(R)
n9k-1# show version
Cisco Nexus Operating System (NX-OS) Software
  cisco Nexus9000 C93180YC-EX chassis
  Processor Board ID FDO1234ABCD
  Device name: n9k-1
n9k-1# show ip interface brief
IP Interface Status for VRF "default"(1)
Interface            IP Address      Interface Status
Vlan10               10.1.10.1       protocol-up/link-up/admin-up
`);
    expect(d).toMatchObject({ name: 'n9k-1', vendor: 'Cisco', model: { value: 'C93180YC-EX' }, serial: { value: 'FDO1234ABCD' } });
    expect(port(d, 'eth1/1')).toMatchObject({ vlan: { value: 10 }, speed: { value: '10G' }, description: { value: 'server-1' } });
    expect(port(d, 'eth1/2')?.description).toBeUndefined();
    expect(port(d, 'eth1/48')).toMatchObject({ trunk: true });
    expect(port(d, 'eth1/48')?.vlan).toBeUndefined();
    expect(port(d, 'eth1/7')?.vlan?.value).toBe(10);
    expect(port(d, 'vl10')?.ip?.value).toBe('10.1.10.1');
  });

  it('Arista: short names, port-channel members, prefixes, inventory', () => {
    const d = one(`leaf1>show interfaces status
Port       Name           Status       Vlan     Duplex Speed  Type            Flags Encapsulation
Et1        host-a         connected    10       full   10G    10GBASE-SR
Et2                       connected    in Po1   full   10G    10GBASE-SR
Ma1                       connected    routed   a-full a-1G   10/100/1000
leaf1>show ip interface brief
                                                                              Address
Interface         IP Address           Status       Protocol           MTU    Owner
----------------- -------------------- ------------ -------------- ---------- -------
Management1       192.168.0.11/24      up           up                1500
leaf1>show inventory
System information
    Model                    Description
    ------------------------ ----------------------------------------------------
    DCS-7050TX-64            48-port 1/10GBase-T + 4-port QSFP+ 1RU

    HW Version  Serial Number  Mfg Date
    ----------- -------------- ----------
    02.00       JPE14070534    2014-02-21
`);
    expect(d).toMatchObject({ vendor: 'Arista', model: { value: 'DCS-7050TX-64' }, serial: { value: 'JPE14070534' } });
    expect(port(d, 'eth1')).toMatchObject({ name: 'Eth1', vlan: { value: 10 } });
    expect(port(d, 'eth2')).toMatchObject({ member: true });
    // "Ma1" in one table is "Management1" in the other.
    expect(port(d, 'ma1')).toMatchObject({ speed: { value: '1G' }, ip: { value: '192.168.0.11/24' } });
    expect(d.ports.has('management1')).toBe(false);
  });
});

describe('running-config', () => {
  it('reads names, VLANs and interfaces, and nothing else', () => {
    const r = parseDeviceFacts(CONFIG);
    expect(r.devices).toHaveLength(1);
    const d = r.devices[0]!;
    expect(d.name).toBe('access-7');
    expect([...d.vlans.keys()]).toEqual([10, 30, 40, 41, 42]);
    expect(d.vlans.get(10)).toBe('Front desk');
    expect(port(d, 'gi1/0/1')).toMatchObject({ vlan: { value: 10 }, speed: { value: '1G' }, description: { value: 'Reception PC' } });
    expect(port(d, 'te1/1/1')).toMatchObject({ trunk: true });
    expect(port(d, 'vl10')?.ip?.value).toBe('10.0.10.1/24');
    expect(d.ports.has('gi9/9/9')).toBe(false); // banner text isn't configuration
    expect(JSON.stringify([...d.ports.values(), ...d.vlans, r.warnings, r.rest])).not.toMatch(/secret/);
  });

  it('reads configuration typed at a prompt, ranges included', () => {
    const d = one(`sw9(config)#vlan 50
sw9(config-vlan)#name Phones
sw9(config-vlan)#interface range Gi1/0/1 - 3, Gi1/0/9
sw9(config-if-range)#switchport access vlan 50
sw9(config-if-range)#end`);
    expect(d.name).toBe('sw9');
    expect(d.vlans.get(50)).toBe('Phones');
    expect([...d.ports.keys()]).toEqual(['gi1/0/1', 'gi1/0/2', 'gi1/0/3', 'gi1/0/9']);
    expect(port(d, 'gi1/0/9')?.vlan?.value).toBe(50);
  });

  it('a snippet with no hostname belongs to a nameless device', () => {
    const d = one('interface Gi1/0/1\n description Printer\n switchport access vlan 7');
    expect(d.name).toBe('');
    expect(port(d, 'gi1/0/1')?.vlan?.value).toBe(7);
  });

  it('two whole configs without prompts are two devices', () => {
    const r = parseDeviceFacts(CONFIG + CONFIG.replace('access-7', 'access-8'));
    expect(r.devices.map((d) => d.name)).toEqual(['access-7', 'access-8']);
    expect(r.devices[1]!.vlans.size).toBe(5);
  });
});

describe('several commands and devices in one paste', () => {
  it('keeps each prompt’s output apart, and joins the spellings of one device', () => {
    const r = parseDeviceFacts(
      IOS_STATUS + IOS_VLAN.replaceAll('sw1#', 'SW1#') + IOS_STATUS.replaceAll('sw1#', 'sw2#') + INVENTORY,
    );
    expect(r.devices.map((d) => d.name)).toEqual(['sw1', 'sw2']);
    expect([...r.devices[0]!.kinds].sort()).toEqual(['inventory', 'status', 'vlans']);
    expect(r.devices[1]!.serial).toBeUndefined();
  });

  it('two commands that disagree: the live one wins, out loud', () => {
    const r = parseDeviceFacts(
      `sw1#show run\ninterface GigabitEthernet1/0/1\n switchport access vlan 99\nend\n${IOS_STATUS}`,
    );
    expect(r.devices[0]!.ports.get('gi1/0/1')?.vlan?.value).toBe(10);
    expect(r.warnings.join('\n')).toMatch(/sw1 Gi1\/0\/1: VLAN is 10 in show interfaces status but 99 in running-config/);
  });

  it('a description cut short by the status table is not a disagreement', () => {
    const r = parseDeviceFacts(
      `${IOS_STATUS}sw1#show run\ninterface Gi1/0/1\n description Reception PC and phone\n`,
    );
    expect(r.devices[0]!.ports.get('gi1/0/1')?.description?.value).toBe('Reception PC and phone');
    expect(r.warnings).toEqual([]);
  });

  it('hands neighbour output on untouched', () => {
    const cdp = `sw1#show cdp neighbors detail
Device ID: sw2
Platform: cisco WS-C3850-48P,  Capabilities: Router Switch IGMP
Interface: GigabitEthernet1/0/1,  Port ID (outgoing port): GigabitEthernet1/0/24
Version :
Cisco IOS Software, Version 16
`;
    const r = parseDeviceFacts(cdp + IOS_VLAN);
    expect(r.rest).toContain('Port ID (outgoing port)');
    expect(r.rest).not.toContain('Front desk');
    expect(r.devices.map((d) => [d.name, d.model])).toEqual([['sw1', undefined]]);
  });
});

describe('hostile and unrelated text', () => {
  it('finds nothing in prose', () => {
    const r = parseDeviceFacts('Our interface is great.\nThe name is up to you\nvlan things\n10 20 30');
    expect(r.devices).toEqual([]);
  });

  it('never throws and stays fast on junk', () => {
    const t0 = performance.now();
    for (const junk of [
      'interface range Gi' + '1'.repeat(5_000) + ' - 9',
      `Port Name Status Vlan\n${'Gi1/0/1 ' + 'connected '.repeat(3_000)}\n`.repeat(200),
      `VLAN Name Status Ports\n1 ${'a '.repeat(2_000)}active Gi1/0/1\n`.repeat(200),
      'interface Gi1/0/1\n ip address 1.2.3.4 999.0.0.0\n'.repeat(20_000),
      Array.from({ length: 30_000 }, (_, i) => `h${i}#show run\ninterface Gi1/0/${i}\n`).join(''),
      '10 aabb.cc00.0001 DYNAMIC Gi1/0/1\n'.repeat(100_000),
      ' '.repeat(100_000) + '\u0000\u0003',
    ])
      expect(() => parseDeviceFacts(junk)).not.toThrow();
    expect(performance.now() - t0).toBeLessThan(8_000);
  });

  it('a port called constructor is just a string', () => {
    expect(() => parseDeviceFacts('interface constructor1/1\n description __proto__\n')).not.toThrow();
  });
});

describe('sameHost', () => {
  it.each([
    ['sw1', 'SW1', true],
    ['sw1', 'sw1.corp.local', true],
    ['sw1.a.corp', 'sw1.b.corp', false],
    ['10.0.0.1', '10.0.0.2', false],
    ['sw1', 'sw10', false],
  ])('%s / %s', (a, b, want) => expect(sameHost(a, b)).toBe(want));
});

describe('looksLikeDeviceFacts', () => {
  it('spots every supported command and leaves spreadsheets alone', () => {
    for (const t of [IOS_STATUS, IOS_VLAN, IOS_IP, IOS_MAC, INVENTORY, CONFIG, 'sw1(config)#interface Gi1/0/1'])
      expect(looksLikeDeviceFacts(t)).toBe(true);
    expect(looksLikeDeviceFacts('VLAN\tName\tStatus\n10\tUsers\tactive')).toBe(false);
    expect(looksLikeDeviceFacts('name,type\nsw1,switch')).toBe(false);
    expect(looksLikeDeviceFacts('hello')).toBe(false);
  });
});
