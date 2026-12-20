import { describe, it, expect } from 'vitest';
import {
  detectShowOutput,
  looksLikeShowOutput,
  normalizeInterfaceName,
  parseShowOutput,
  MAX_SHOW_ARP_HOSTS,
  MAX_SHOW_DEVICES,
  MAX_SHOW_LINKS,
} from './showCommands';
import type { Device, Link } from '@/model/types';

const L = 'layer';

const byName = (devices: Device[], name: string): Device => {
  const d = devices.find((x) => x.name === name);
  if (!d)
    throw new Error(
      `no device named ${name}; have ${devices.map((x) => x.name).join(', ')}`,
    );
  return d;
};

/** "A:Gi1 — B:Gi2" with the endpoints in alphabetical order, for order-free comparisons. */
function linkLabels(devices: Device[], links: Link[]): string[] {
  const name = (id: string) => devices.find((d) => d.id === id)?.name ?? '?';
  return links
    .map((l) => {
      const a = `${name(l.sourceId)}:${l.sourceInterface ?? ''}`;
      const b = `${name(l.targetId)}:${l.targetInterface ?? ''}`;
      return a < b ? `${a} — ${b}` : `${b} — ${a}`;
    })
    .sort();
}

// ---------------------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------------------

const CDP_DETAIL_IOS = `core-sw1#show cdp neighbors detail
-------------------------
Device ID: dist-sw2.corp.local
Entry address(es): 
  IP address: 10.0.0.2
Platform: cisco WS-C3850-48P,  Capabilities: Router Switch IGMP 
Interface: GigabitEthernet1/0/1,  Port ID (outgoing port): GigabitEthernet1/0/24
Holdtime : 148 sec

Version :
Cisco IOS Software, IOS-XE Software, Catalyst L3 Switch Software (CAT3K_CAA-UNIVERSALK9-M), Version 16.9.4, RELEASE SOFTWARE (fc2)
Technical Support: http://www.cisco.com/techsupport

advertisement version: 2
Management address(es):
  IP address: 10.0.99.2

-------------------------
Device ID: SEP001122334455
Entry address(es): 
  IP address: 10.0.50.21
Platform: Cisco IP Phone 7960,  Capabilities: Host Phone 
Interface: GigabitEthernet1/0/5,  Port ID (outgoing port): Port 1
Holdtime : 150 sec

Version :
P00308000700

-------------------------
Device ID: ap-lobby
Entry address(es): 
  IP address: 10.0.60.7
Platform: cisco AIR-CAP2702I-A-K9,  Capabilities: Trans-Bridge IGMP 
Interface: GigabitEthernet1/0/7,  Port ID (outgoing port): GigabitEthernet0
Holdtime : 134 sec

Total cdp entries displayed : 3
core-sw1#`;

const CDP_DETAIL_NXOS = `leaf1# show cdp neighbors detail 
----------------------------------------
Device ID:spine2(SAL1912ABCD)
System Name: spine2

Interface address(es): 
    IPv4 Address: 10.1.1.2
Platform: N9K-C9336C-FX2, Capabilities: Router Switch IGMP Filtering Supports-STP-Dispute
Interface: Ethernet1/49, Port ID (outgoing port): Ethernet1/1
Holdtime: 140 sec

Version:
Cisco Nexus Operating System (NX-OS) Software, Version 9.3(5)

Advertisement Version: 2
Native VLAN: 1
Duplex: full
Mgmt address(es): 
    IPv4 Address: 10.1.99.2
`;

const CDP_BRIEF_IOS = `core-sw1#show cdp neighbors
Capability Codes: R - Router, T - Trans Bridge, B - Source Route Bridge
                  S - Switch, H - Host, I - IGMP, r - Repeater, P - Phone, 
                  D - Remote, C - CVTA, M - Two-port Mac Relay 

Device ID        Local Intrfce     Holdtme    Capability  Platform  Port ID
dist-sw2.corp.local
                 Gig 1/0/1         148             R S I  WS-C3850-4 Gig 1/0/24
dist-sw3         Gig 1/0/2         131             R S I  WS-C3850-4 Gig 1/0/24
SEP001122334455  Gig 1/0/5         170              H P   IP Phone   Port 1
ap-lobby         Gig 1/0/7         120             T I    AIR-CAP270 Gig 0

Total cdp entries displayed : 4
`;

const LLDP_DETAIL_IOS = `core-sw1#show lldp neighbors detail
------------------------------------------------
Local Intf: Gi1/0/1
Chassis id: 0011.2233.4401
Port id: Gi1/0/24
Port Description: GigabitEthernet1/0/24
System Name: dist-sw2.corp.local

System Description: 
Cisco IOS Software, Catalyst L3 Switch Software (CAT3K_CAA-UNIVERSALK9-M), Version 16.9.4, RELEASE SOFTWARE (fc2)
Technical Support: http://www.cisco.com/techsupport
Copyright (c) 1986-2019 by Cisco Systems, Inc.

Time remaining: 109 seconds
System Capabilities: B,R
Enabled Capabilities: B,R
Management Addresses:
    IP: 10.0.99.2
Auto Negotiation - supported, enabled
Physical media capabilities:
    1000baseT(FD)
Media Attachment Unit type: 30
Vlan ID: - not advertised

------------------------------------------------
Local Intf: Gi1/0/9
Chassis id: aabb.ccdd.0001
Port id: eth0
System Name: linux-box

System Description: 
Ubuntu 22.04.3 LTS Linux 5.15.0-91-generic #101-Ubuntu SMP x86_64
Time remaining: 90 seconds
System Capabilities: B,R,S
Enabled Capabilities: S
Management Addresses - not advertised

Total entries displayed: 2
`;

const LLDP_NXOS_DETAIL = `leaf1# show lldp neighbors detail
Capability codes:
  (R) Router, (B) Bridge, (T) Telephone, (C) DOCSIS Cable Device
  (W) WLAN Access Point, (P) Repeater, (S) Station, (O) Other

Chassis id: 0011.2233.4455
Port id: Eth1/1
Local Port id: Eth1/49
Port Description: to leaf1
System Name: spine2
System Description: Cisco Nexus Operating System (NX-OS) Software 9.3(5)
Time remaining: 100 seconds
System Capabilities: B, R
Enabled Capabilities: B, R
Management Address: 10.1.99.2
Vlan ID: not advertised
`;

const LLDPCTL = `admin@linuxhost:~$ lldpctl
-------------------------------------------------------------------------------
LLDP neighbors:
-------------------------------------------------------------------------------
Interface:    eth0, via: LLDP, RID: 1, Time: 0 day, 02:11:45
  Chassis:     
    ChassisID:    mac 00:11:22:33:44:55
    SysName:      sw-access-1
    SysDescr:     Arista Networks EOS version 4.28.3M running on an Arista DCS-7050
    MgmtIP:       10.0.0.9
    MgmtIface:    1
    Capability:   Bridge, on
    Capability:   Router, off
  Port:        
    PortID:       ifname Ethernet12
    PortDescr:    uplink
    TTL:          120
-------------------------------------------------------------------------------
Interface:    eth1, via: LLDP, RID: 2, Time: 0 day, 02:11:50
  Chassis:     
    ChassisID:    mac 00:11:22:33:44:66
    SysName:      sw-access-2
    MgmtIP:       10.0.0.10
    Capability:   Bridge, on
  Port:        
    PortID:       ifname Ethernet12
-------------------------------------------------------------------------------
`;

const LLDP_ARISTA = `edge-1#show lldp neighbors detail
Interface Ethernet1 detected 1 LLDP neighbors:

  Neighbor 0001.0203.0405/Ethernet2, age 20 seconds
  Discovered 2 days, 1:02:03 ago; Last changed 2 days, 1:02:03 ago
  - Chassis ID type: MAC address (4)
    Chassis ID     : 0001.0203.0405
  - Port ID type: Interface name (5)
    Port ID        : "Ethernet2"
  - Time To Live: 120 seconds
  - System Name: "edge-2"
  - System Description: "Arista Networks EOS version 4.28.3M running on an Arista DCS-7280"
  - System Capabilities : Bridge, Router
    Enabled Capabilities: Bridge, Router
  - Management Address Subtype: IPv4 (1)
    Management Address       : 10.9.9.2
    Interface Number Subtype : ifIndex (2)
`;

const LLDP_BRIEF = `core-sw1#show lldp neighbors
Capability codes:
    (R) Router, (B) Bridge, (T) Telephone, (C) DOCSIS Cable Device
    (W) WLAN Access Point, (P) Repeater, (S) Station, (O) Other

Device ID           Local Intf     Hold-time  Capability      Port ID
dist-sw2.corp.local Gi1/0/1        120        B,R             Gi1/0/24
dist-sw3            Gi1/0/2        120        B,R             Gi1/0/24
ap-floor2           Gi1/0/7        120        W               eth0
phone-1             Gi1/0/8        120        B,T             Port 1

Total entries displayed: 4
`;

const ARP_CISCO = `core-sw1#show ip arp
Protocol  Address          Age (min)  Hardware Addr   Type   Interface
Internet  10.0.10.1               -   0011.2233.4401  ARPA   Vlan10
Internet  10.0.10.20              5   aabb.ccdd.0020  ARPA   Vlan10
Internet  10.0.10.21             12   aabb.ccdd.0021  ARPA   Vlan10
Internet  10.0.10.99              0   Incomplete      ARPA
Internet  10.0.10.255             -   ffff.ffff.ffff  ARPA   Vlan10
Internet  224.0.0.251             -   0100.5e00.00fb  ARPA   Vlan10
`;

const ARP_NXOS = `n9k# show ip arp
Flags: * - Adjacencies learnt on non-active FHRP router
       + - Adjacencies synced via CFSoE

IP ARP Table for context default
Total number of entries: 2
Address         Age       MAC Address     Interface
10.2.0.5        00:03:12  aabb.cc00.0005  Vlan20
10.2.0.6        00:00:41  aabb.cc00.0006  Vlan20
`;

const ARP_LINUX_IPNEIGH = `user@edge$ ip neigh
10.0.0.1 dev eth0 lladdr 00:11:22:33:44:01 REACHABLE
10.0.0.5 dev eth0 lladdr aa:bb:cc:dd:ee:05 STALE
10.0.0.9 dev eth0  FAILED
10.0.0.77 dev eth0 lladdr ff:ff:ff:ff:ff:ff PERMANENT
fe80::1 dev eth0 lladdr 00:11:22:33:44:01 router STALE
`;

const ARP_LINUX_ARPA = `root@box:~# arp -a
gateway (10.0.0.1) at 00:11:22:33:44:01 [ether] on eth0
? (10.0.0.5) at aa:bb:cc:dd:ee:05 [ether] on eth0
? (10.0.0.9) at <incomplete> on eth0
`;

const ARP_LINUX_N = `host$ arp -n
Address                  HWtype  HWaddress           Flags Mask            Iface
10.0.0.1                 ether   00:11:22:33:44:01   C                     eth0
10.0.0.5                 ether   aa:bb:cc:dd:ee:05   C                     eth0
`;

const ARP_WINDOWS = `C:\\Users\\bob>arp -a

Interface: 192.168.1.10 --- 0x5
  Internet Address      Physical Address      Type
  192.168.1.1           aa-bb-cc-dd-ee-01     dynamic
  192.168.1.20          aa-bb-cc-dd-ee-20     dynamic
  192.168.1.255         ff-ff-ff-ff-ff-ff     static
  224.0.0.22            01-00-5e-00-00-16     static
  239.255.255.250       01-00-5e-7f-ff-fa     static
  255.255.255.255       ff-ff-ff-ff-ff-ff     static
`;

const ARP_MACOS = `? (192.168.0.1) at a0:b:c:d:e:f on en0 ifscope [ethernet]
nas.local (192.168.0.20) at 0:11:32:aa:bb:cc on en0 ifscope [ethernet]
? (192.168.0.77) at (incomplete) on en0 ifscope [ethernet]
? (192.168.0.255) at ff:ff:ff:ff:ff:ff on en0 ifscope [ethernet]
mdns.mcast.net (224.0.0.251) at 1:0:5e:0:0:fb on en0 ifscope permanent [ethernet]
`;

const TRIANGLE = `sw1#show cdp neighbors
Device ID        Local Intrfce     Holdtme    Capability  Platform  Port ID
sw2.lab.local    Gig 1/0/1         150             S I  WS-C2960X Gig 1/0/1
sw3              Gig 1/0/2         150             S I  WS-C2960X Gig 1/0/1

sw2#show cdp neighbors
Device ID        Local Intrfce     Holdtme    Capability  Platform  Port ID
sw1              Gig 1/0/1         150             S I  WS-C2960X Gig 1/0/1
sw3.lab.local    Gig 1/0/2         150             S I  WS-C2960X Gig 1/0/2

sw3#show cdp neighbors
Device ID        Local Intrfce     Holdtme    Capability  Platform  Port ID
sw1              Gig 1/0/1         150             S I  WS-C2960X Gig 1/0/2
sw2              Gig 1/0/2         150             S I  WS-C2960X Gig 1/0/2
`;

// ---------------------------------------------------------------------------------------

describe('normalizeInterfaceName', () => {
  it.each([
    ['Gig 1/0/1', 'Gi1/0/1'],
    ['Gi1/0/1', 'Gi1/0/1'],
    ['GigabitEthernet1/0/1', 'Gi1/0/1'],
    ['gigabitethernet0/0', 'Gi0/0'],
    ['Ten 1/1/1', 'Te1/1/1'],
    ['TenGigabitEthernet1/1/1', 'Te1/1/1'],
    ['Te1/1/1', 'Te1/1/1'],
    ['TwentyFiveGigE1/0/1', 'Twe1/0/1'],
    ['FortyGigabitEthernet1/1/1', 'Fo1/1/1'],
    ['HundredGigE1/0/1', 'Hu1/0/1'],
    ['Fas 0/1', 'Fa0/1'],
    ['FastEthernet0/1', 'Fa0/1'],
    ['Fa0/1', 'Fa0/1'],
    ['Ethernet1/1', 'Eth1/1'],
    ['Eth1/1', 'Eth1/1'],
    ['Et1/1', 'Eth1/1'],
    ['Ethernet1', 'Eth1'],
    ['Port-channel1', 'Po1'],
    ['Po1', 'Po1'],
    ['Vlan10', 'Vl10'],
    ['Loopback0', 'Lo0'],
    ['Gi0/0/0.100', 'Gi0/0/0.100'],
    ['eth0', 'eth0'],
    ['ge-0/0/0', 'ge-0/0/0'],
    ['Port 1', 'Port 1'],
    ['Management1', 'Management1'],
  ])('%s → %s', (raw, want) => {
    expect(normalizeInterfaceName(raw)).toBe(want);
  });

  it('rejects blanks and absurd lengths', () => {
    expect(normalizeInterfaceName('')).toBeUndefined();
    expect(normalizeInterfaceName('   ')).toBeUndefined();
    expect(normalizeInterfaceName('x'.repeat(500))).toBeUndefined();
  });
});

describe('CDP detail', () => {
  const r = parseShowOutput(CDP_DETAIL_IOS, L);

  it('builds the local device and its neighbours from the prompt', () => {
    expect(r.devices.map((d) => d.name).sort()).toEqual([
      'SEP001122334455',
      'ap-lobby',
      'core-sw1',
      'dist-sw2.corp.local',
    ]);
    expect(r.links).toHaveLength(3);
    expect(r.skipped).toBe(0);
  });

  it('fills IP (management address wins), model, vendor and type', () => {
    const sw = byName(r.devices, 'dist-sw2.corp.local');
    expect(sw.managementIp).toBe('10.0.99.2');
    expect(sw.model).toBe('WS-C3850-48P');
    expect(sw.vendor).toBe('Cisco');
    expect(sw.type).toBe('switch'); // Router+Switch caps on a Catalyst = L3 switch
    expect(sw.notes).toContain('CDP');
    expect(sw.notes).toContain('Catalyst L3 Switch');
  });

  it('maps phone, access point and the local device types', () => {
    expect(byName(r.devices, 'SEP001122334455').type).toBe('ip-phone');
    expect(byName(r.devices, 'ap-lobby').type).toBe('access-point');
    expect(byName(r.devices, 'core-sw1').type).toBe('switch'); // from the hostname
  });

  it('creates first-class interfaces and wires link endpoints to them', () => {
    const core = byName(r.devices, 'core-sw1');
    const sw = byName(r.devices, 'dist-sw2.corp.local');
    expect((core.interfaces ?? []).map((i) => i.name).sort()).toEqual([
      'Gi1/0/1',
      'Gi1/0/5',
      'Gi1/0/7',
    ]);
    const l = r.links.find((x) => x.targetId === sw.id)!;
    expect(l.sourceId).toBe(core.id);
    expect(l.sourceInterface).toBe('Gi1/0/1');
    expect(l.targetInterface).toBe('Gi1/0/24');
    expect(core.interfaces?.some((i) => i.id === l.sourceIfaceId)).toBe(true);
    expect(sw.interfaces?.some((i) => i.id === l.targetIfaceId)).toBe(true);
    expect(l.inferred).toBeUndefined();
  });

  it('puts the local device on the top row and neighbours beneath', () => {
    const core = byName(r.devices, 'core-sw1');
    const others = r.devices.filter((d) => d !== core);
    expect(core.y).toBe(80);
    expect(others.every((d) => d.y > core.y)).toBe(true);
    expect(new Set(r.devices.map((d) => `${d.x},${d.y}`)).size).toBe(r.devices.length);
  });

  it('reads NX-OS blocks: no space after "Device ID:", serial suffix, Mgmt address', () => {
    const n = parseShowOutput(CDP_DETAIL_NXOS, L);
    expect(n.devices.map((d) => d.name).sort()).toEqual(['leaf1', 'spine2']);
    const spine = byName(n.devices, 'spine2');
    expect(spine.managementIp).toBe('10.1.99.2');
    expect(spine.model).toBe('N9K-C9336C-FX2');
    expect(spine.vendor).toBe('Cisco');
    expect(n.links).toHaveLength(1);
    expect(n.links[0]!.sourceInterface).toBe('Eth1/49');
    expect(n.links[0]!.targetInterface).toBe('Eth1/1');
  });

  it('tolerates CRLF, trailing spaces, banner noise and pager artefacts', () => {
    const noisy =
      '*** Authorized access only ***\r\nLast login: Mon Jan  1 00:00:00\r\n' +
      CDP_DETAIL_IOS.replace(/\n/g, '   \r\n').replace(
        'Device ID: ap-lobby',
        ' --More-- \u0008\u0008Device ID: ap-lobby',
      );
    const n = parseShowOutput(noisy, L);
    expect(n.devices).toHaveLength(4);
    expect(n.links).toHaveLength(3);
    expect(n.skipped).toBe(0);
  });
});

describe('CDP brief', () => {
  const r = parseShowOutput(CDP_BRIEF_IOS, L);

  it('parses rows, including the wrapped long device id and two-word port names', () => {
    expect(linkLabels(r.devices, r.links)).toEqual([
      'SEP001122334455:Port 1 — core-sw1:Gi1/0/5',
      'ap-lobby:Gi0 — core-sw1:Gi1/0/7',
      'core-sw1:Gi1/0/1 — dist-sw2.corp.local:Gi1/0/24',
      'core-sw1:Gi1/0/2 — dist-sw3:Gi1/0/24',
    ]);
    expect(r.skipped).toBe(0);
  });

  it('decodes CDP capability letters', () => {
    expect(byName(r.devices, 'dist-sw3').type).toBe('switch');
    expect(byName(r.devices, 'dist-sw3').model).toBe('WS-C3850-4');
    expect(byName(r.devices, 'SEP001122334455').type).toBe('ip-phone');
    expect(byName(r.devices, 'ap-lobby').type).toBe('access-point');
  });

  it('counts and reports table rows it cannot read', () => {
    const bad = CDP_BRIEF_IOS.replace(
      'Total cdp entries',
      'this row is nonsense and has no hold time\nTotal cdp entries',
    ).replace(
      'dist-sw3         Gig 1/0/2         131',
      'dist-sw3         Gig 1/0/2         abc',
    );
    // The nonsense line is inside the table (before the footer) as is the broken row.
    const out = parseShowOutput(bad.replace('\n\nTotal', '\nTotal'), L);
    expect(out.skipped).toBeGreaterThanOrEqual(1);
    expect(out.warnings.join(' ')).toMatch(/didn't look like neighbour entries/);
  });
});

describe('LLDP', () => {
  it('parses IOS detail blocks, with capabilities from the enabled line', () => {
    const r = parseShowOutput(LLDP_DETAIL_IOS, L);
    expect(r.devices.map((d) => d.name).sort()).toEqual([
      'core-sw1',
      'dist-sw2.corp.local',
      'linux-box',
    ]);
    const sw = byName(r.devices, 'dist-sw2.corp.local');
    expect(sw.managementIp).toBe('10.0.99.2');
    expect(sw.type).toBe('switch'); // Bridge + Router
    expect(sw.vendor).toBe('Cisco');
    const box = byName(r.devices, 'linux-box');
    expect(box.type).toBe('server'); // Enabled: S (station) + a Linux description
    expect(linkLabels(r.devices, r.links)).toEqual([
      'core-sw1:Gi1/0/1 — dist-sw2.corp.local:Gi1/0/24',
      'core-sw1:Gi1/0/9 — linux-box:eth0',
    ]);
  });

  it('parses NX-OS detail (chassis first, "Local Port id" last)', () => {
    const r = parseShowOutput(LLDP_NXOS_DETAIL, L);
    expect(r.devices.map((d) => d.name).sort()).toEqual(['leaf1', 'spine2']);
    expect(linkLabels(r.devices, r.links)).toEqual(['leaf1:Eth1/49 — spine2:Eth1/1']);
    expect(byName(r.devices, 'spine2').managementIp).toBe('10.1.99.2');
  });

  it('parses lldpctl output', () => {
    const r = parseShowOutput(LLDPCTL, L);
    expect(r.devices.map((d) => d.name).sort()).toEqual([
      'linuxhost',
      'sw-access-1',
      'sw-access-2',
    ]);
    const sw = byName(r.devices, 'sw-access-1');
    expect(sw.managementIp).toBe('10.0.0.9');
    expect(sw.vendor).toBe('Arista');
    expect(sw.type).toBe('switch');
    expect(linkLabels(r.devices, r.links)).toEqual([
      'linuxhost:eth0 — sw-access-1:Eth12',
      'linuxhost:eth1 — sw-access-2:Eth12',
    ]);
  });

  it('parses Arista detail output', () => {
    const r = parseShowOutput(LLDP_ARISTA, L);
    expect(linkLabels(r.devices, r.links)).toEqual(['edge-1:Eth1 — edge-2:Eth2']);
    const e2 = byName(r.devices, 'edge-2');
    expect(e2.managementIp).toBe('10.9.9.2');
    expect(e2.vendor).toBe('Arista');
  });

  it('parses the brief table with comma capability codes', () => {
    const r = parseShowOutput(LLDP_BRIEF, L);
    expect(linkLabels(r.devices, r.links)).toEqual([
      'ap-floor2:eth0 — core-sw1:Gi1/0/7',
      'core-sw1:Gi1/0/1 — dist-sw2.corp.local:Gi1/0/24',
      'core-sw1:Gi1/0/2 — dist-sw3:Gi1/0/24',
      'core-sw1:Gi1/0/8 — phone-1:Port 1',
    ]);
    expect(byName(r.devices, 'ap-floor2').type).toBe('access-point');
    expect(byName(r.devices, 'phone-1').type).toBe('ip-phone');
    expect(byName(r.devices, 'dist-sw3').type).toBe('switch');
    expect(r.skipped).toBe(0);
  });
});

describe('ARP', () => {
  it('Cisco: hosts hang off the local device with inferred links; junk is filtered', () => {
    const r = parseShowOutput(ARP_CISCO, L);
    expect(r.devices.map((d) => d.name).sort()).toEqual([
      '10.0.10.20',
      '10.0.10.21',
      'core-sw1',
    ]);
    const host = byName(r.devices, '10.0.10.20');
    expect(host.type).toBe('generic');
    expect(host.managementIp).toBe('10.0.10.20');
    expect(host.notes).toBe('MAC aa:bb:cc:dd:00:20, seen on Vlan10');
    expect(r.links).toHaveLength(2);
    expect(r.links.every((l) => l.inferred === true)).toBe(true);
    // The device's own address (age "-") becomes its management IP, not a host.
    expect(byName(r.devices, 'core-sw1').managementIp).toBe('10.0.10.1');
    expect(byName(r.devices, 'core-sw1').interfaces?.map((i) => i.name)).toEqual([
      'Vl10',
    ]);
    expect(r.skipped).toBe(3); // incomplete, broadcast, multicast
    const w = r.warnings.join('\n');
    expect(w).toMatch(/marked inferred/);
    expect(w).toMatch(/not how they're cabled/);
    expect(w).toMatch(/3 ARP entries were ignored/);
  });

  it('NX-OS: address / age / mac / interface columns', () => {
    const r = parseShowOutput(ARP_NXOS, L);
    expect(r.devices.map((d) => d.name).sort()).toEqual(['10.2.0.5', '10.2.0.6', 'n9k']);
    expect(byName(r.devices, '10.2.0.5').notes).toBe(
      'MAC aa:bb:cc:00:00:05, seen on Vlan20',
    );
  });

  it('Linux ip neigh: skips FAILED, broadcast and IPv6', () => {
    const r = parseShowOutput(ARP_LINUX_IPNEIGH, L);
    expect(r.devices.map((d) => d.name).sort()).toEqual(['10.0.0.1', '10.0.0.5', 'edge']);
    expect(byName(r.devices, 'edge').interfaces?.map((i) => i.name)).toEqual(['eth0']);
    expect(r.skipped).toBe(2);
  });

  it('Linux arp -a uses the resolved host name when there is one', () => {
    const r = parseShowOutput(ARP_LINUX_ARPA, L);
    expect(r.devices.map((d) => d.name).sort()).toEqual(['10.0.0.5', 'box', 'gateway']);
    expect(byName(r.devices, 'gateway').managementIp).toBe('10.0.0.1');
    expect(r.skipped).toBe(1);
  });

  it('Linux arp -n takes the interface from the last column', () => {
    const r = parseShowOutput(ARP_LINUX_N, L);
    expect(r.devices).toHaveLength(3);
    expect(byName(r.devices, '10.0.0.5').notes).toBe(
      'MAC aa:bb:cc:dd:ee:05, seen on eth0',
    );
  });

  it('Windows arp -a: dashed MACs, no prompt host, multicast and broadcast dropped', () => {
    const r = parseShowOutput(ARP_WINDOWS, L, { localName: 'bob-pc' });
    expect(r.devices.map((d) => d.name).sort()).toEqual([
      '192.168.1.1',
      '192.168.1.20',
      'bob-pc',
    ]);
    expect(byName(r.devices, '192.168.1.20').notes).toBe(
      'MAC aa:bb:cc:dd:ee:20, seen on interface 192.168.1.10',
    );
    expect(r.skipped).toBe(4);
  });

  it('macOS arp -a: pads short MACs, reads names, drops (incomplete) and multicast', () => {
    const r = parseShowOutput(ARP_MACOS, L);
    expect(r.devices.map((d) => d.name).sort()).toEqual([
      '192.168.0.1',
      'This device',
      'nas.local',
    ]);
    expect(byName(r.devices, '192.168.0.1').notes).toBe(
      'MAC a0:0b:0c:0d:0e:0f, seen on en0',
    );
    expect(byName(r.devices, 'nas.local').managementIp).toBe('192.168.0.20');
    expect(r.skipped).toBe(3);
  });

  it('merges an ARP host into the CDP device that has the same IP', () => {
    const paste = `${CDP_DETAIL_IOS}\ncore-sw1#show ip arp\nInternet  10.0.99.2   3   0011.2233.4402  ARPA   Vlan1\nInternet  10.0.99.50   3   aabb.ccdd.0050  ARPA   Vlan1\n`;
    const r = parseShowOutput(paste, L);
    expect(r.devices.filter((d) => d.managementIp === '10.0.99.2')).toHaveLength(1);
    expect(r.devices.find((d) => d.name === '10.0.99.2')).toBeUndefined();
    const sw = byName(r.devices, 'dist-sw2.corp.local');
    expect(sw.notes).toContain('MAC 00:11:22:33:44:02, seen on Vlan1');
    expect(r.devices).toHaveLength(5); // + the one genuinely new host
    // The merged host keeps its real (non-inferred) CDP link and gets no second one.
    const toSw = r.links.filter((l) => l.sourceId === sw.id || l.targetId === sw.id);
    expect(toSw).toHaveLength(1);
    expect(toSw[0]!.inferred).toBeUndefined();
  });

  it('merges by IP across sessions: a neighbour of one device is a host in another’s ARP', () => {
    const paste = `sw1#show cdp neighbors detail
-------------------------
Device ID: sw2
IP address: 10.0.0.2
Platform: cisco WS-C2960X,  Capabilities: Switch IGMP
Interface: GigabitEthernet1/0/1,  Port ID (outgoing port): GigabitEthernet1/0/1
sw3#show ip arp
Internet  10.0.0.2   3   aabb.ccdd.0002  ARPA   Vlan1
`;
    const r = parseShowOutput(paste, L);
    expect(r.devices.map((d) => d.name).sort()).toEqual(['sw1', 'sw2', 'sw3']);
    const sw3 = byName(r.devices, 'sw3');
    expect(r.links.some((l) => l.inferred && l.sourceId === sw3.id)).toBe(true);
  });
});

describe('names and merging', () => {
  it('treats sw1, SW1.corp.local and sw1(FOC1234ABCD) as one device', () => {
    const paste = `sw9#show cdp neighbors detail
-------------------------
Device ID: SW1.corp.local
IP address: 10.0.0.1
Platform: cisco WS-C2960X,  Capabilities: Switch IGMP
Interface: GigabitEthernet1/0/1,  Port ID (outgoing port): GigabitEthernet1/0/1
-------------------------
Device ID: sw1(FOC1234ABCD)
Platform: cisco WS-C2960X,  Capabilities: Switch IGMP
Interface: GigabitEthernet1/0/2,  Port ID (outgoing port): GigabitEthernet1/0/2
-------------------------
Device ID: sw1
Platform: cisco WS-C2960X,  Capabilities: Switch IGMP
Interface: GigabitEthernet1/0/3,  Port ID (outgoing port): GigabitEthernet1/0/3
`;
    const r = parseShowOutput(paste, L);
    expect(r.devices.map((d) => d.name).sort()).toEqual(['sw1', 'sw9']);
    expect(r.links).toHaveLength(3);
    expect(byName(r.devices, 'sw1').managementIp).toBe('10.0.0.1');
  });

  it('keeps two devices that share a short name but live in different domains', () => {
    const paste = `sw9#show cdp neighbors detail
-------------------------
Device ID: core.nyc.example.com
IP address: 10.1.0.1
Interface: GigabitEthernet1/0/1,  Port ID (outgoing port): GigabitEthernet0/1
-------------------------
Device ID: core.lon.example.com
IP address: 10.2.0.1
Interface: GigabitEthernet1/0/2,  Port ID (outgoing port): GigabitEthernet0/1
`;
    const r = parseShowOutput(paste, L);
    expect(r.devices).toHaveLength(3);
    expect(r.links).toHaveLength(2);
    expect(r.devices.map((d) => d.managementIp).filter(Boolean).sort()).toEqual(['10.1.0.1', '10.2.0.1']);
  });

  it('keeps the domain when nothing collides, and never merges different short names', () => {
    const paste = `sw9#show cdp neighbors detail
-------------------------
Device ID: web.corp.local
Interface: GigabitEthernet1/0/1,  Port ID (outgoing port): eth0
-------------------------
Device ID: web2.corp.local
Interface: GigabitEthernet1/0/2,  Port ID (outgoing port): eth0
`;
    const r = parseShowOutput(paste, L);
    expect(r.devices.map((d) => d.name).sort()).toEqual([
      'sw9',
      'web.corp.local',
      'web2.corp.local',
    ]);
  });

  it('a prompt hostname that matches a neighbour’s FQDN is the same device', () => {
    const r = parseShowOutput(TRIANGLE, L);
    expect(r.devices.map((d) => d.name).sort()).toEqual(['sw1', 'sw2', 'sw3']);
  });

  it('uses opts.localName, then "This device", when there is no prompt', () => {
    const body = CDP_BRIEF_IOS.split('\n').slice(1).join('\n');
    expect(
      parseShowOutput(body, L, { localName: 'Closet-A' }).devices.some(
        (d) => d.name === 'Closet-A',
      ),
    ).toBe(true);
    const r = parseShowOutput(body, L);
    expect(r.devices.some((d) => d.name === 'This device')).toBe(true);
    expect(r.warnings.join(' ')).toMatch(/No prompt line/);
  });
});

describe('multi-device paste', () => {
  const r = parseShowOutput(TRIANGLE, L);

  it('builds a triangle with every link de-duplicated across both ends', () => {
    expect(r.devices).toHaveLength(3);
    expect(linkLabels(r.devices, r.links)).toEqual([
      'sw1:Gi1/0/1 — sw2:Gi1/0/1',
      'sw1:Gi1/0/2 — sw3:Gi1/0/1',
      'sw2:Gi1/0/2 — sw3:Gi1/0/2',
    ]);
  });

  it('puts all three session devices on the top row', () => {
    expect(new Set(r.devices.map((d) => d.y))).toEqual(new Set([80]));
  });

  it('collapses identical repeats of the same paste', () => {
    const twice = parseShowOutput(`${TRIANGLE}\n${TRIANGLE}`, L);
    expect(twice.devices).toHaveLength(3);
    expect(twice.links).toHaveLength(3);
  });

  it('gives each device one interface per port however it was spelled', () => {
    const paste = `sw1#show cdp neighbors detail
-------------------------
Device ID: sw2
Interface: GigabitEthernet1/0/1,  Port ID (outgoing port): TenGigabitEthernet1/1/1
sw1#show cdp neighbors
Device ID        Local Intrfce     Holdtme    Capability  Platform  Port ID
sw2              Gig 1/0/1         150             S I  WS-C2960X Ten 1/1/1
sw1#show lldp neighbors
Device ID           Local Intf     Hold-time  Capability      Port ID
sw2                 Gi1/0/1        120        B               Te1/1/1
`;
    const out = parseShowOutput(paste, L);
    expect(out.links).toHaveLength(1);
    expect(byName(out.devices, 'sw1').interfaces).toHaveLength(1);
    expect(byName(out.devices, 'sw2').interfaces?.map((i) => i.name)).toEqual([
      'Te1/1/1',
    ]);
  });
});

describe('device type inference', () => {
  const one = (platform: string, caps: string) =>
    parseShowOutput(
      `r1#show cdp neighbors detail\n-------------------------\nDevice ID: peer1\nPlatform: ${platform},  Capabilities: ${caps}\nInterface: Gi0/0,  Port ID (outgoing port): Gi0/1\n`,
      L,
    ).devices.find((d) => d.name === 'peer1')!;

  it.each([
    ['cisco ISR4331/K9', 'Router Source-Route-Bridge', 'router', 'Cisco'],
    ['cisco ISR4331/K9', 'Router Switch IGMP', 'router', 'Cisco'],
    ['cisco ASA5516', 'Router', 'firewall', 'Cisco'],
    ['cisco WS-C2960X-24TS', 'Switch IGMP', 'switch', 'Cisco'],
    ['AIR-CAP3702I-E-K9', 'Trans-Bridge', 'access-point', 'Cisco'],
    ['Cisco IP Phone 8841', 'Host Phone', 'ip-phone', 'Cisco'],
    ['VMware ESXi', 'Host', 'server', undefined],
    ['HP LaserJet', 'Host', 'end-user', undefined],
    ['MikroTik RouterOS', 'Router', 'router', 'MikroTik'],
  ])('%s [%s] → %s', (platform, caps, type, vendor) => {
    const d = one(platform, caps);
    expect(d.type).toBe(type);
    expect(d.vendor).toBe(vendor);
  });
});

describe('caps, junk and safety', () => {
  it('leaves names that only look like object properties alone', () => {
    expect(normalizeInterfaceName('constructor1/1')).toBe('constructor1/1');
    expect(normalizeInterfaceName('toString0/0')).toBe('toString0/0');
    expect(normalizeInterfaceName('__proto__1')).toBe('__proto__1');
  });

  it('parses slash-heavy "Neighbor" lines in linear time', () => {
    const line = `Neighbor ${'/'.repeat(4000)}`;
    const paste = ['sw1#show lldp neighbors detail', ...Array.from({ length: 400 }, () => line)].join('\n');
    const t0 = performance.now();
    parseShowOutput(paste, L);
    // Was quadratic per line (seconds for this input); linear is a few milliseconds.
    expect(performance.now() - t0).toBeLessThan(1500);
  });

  it('stops at the device cap and says so', () => {
    const blocks: string[] = ['hub#show cdp neighbors detail'];
    for (let i = 0; i < MAX_SHOW_DEVICES + 500; i++) {
      blocks.push(
        `-------------------------\nDevice ID: n${i}\nInterface: Gi1/0/1,  Port ID (outgoing port): Gi0/0`,
      );
    }
    const r = parseShowOutput(blocks.join('\n'), L);
    expect(r.devices).toHaveLength(MAX_SHOW_DEVICES);
    expect(r.warnings.join(' ')).toMatch(/5,000 devices/);
  });

  it('stops at the link cap and says so', () => {
    const blocks: string[] = ['hub#show cdp neighbors detail'];
    // 200 × 110 distinct (local port, remote port) pairs between the same two devices.
    for (let i = 0; i < 200; i++) {
      for (let j = 0; j < 110; j++) {
        blocks.push(
          `-------------------------\nDevice ID: peer\nInterface: Gi0/${i},  Port ID (outgoing port): Gi1/${j}`,
        );
      }
    }
    const r = parseShowOutput(blocks.join('\n'), L);
    expect(r.links.length).toBeLessThanOrEqual(MAX_SHOW_LINKS);
    expect(r.links.length).toBeGreaterThan(900); // port count per device is bounded too
    expect(r.devices).toHaveLength(2);
  });

  it('caps ARP-only hosts', () => {
    const lines = ['core#show ip arp'];
    for (let i = 0; i < MAX_SHOW_ARP_HOSTS + 200; i++) {
      const mac = (i + 1).toString(16).padStart(4, '0');
      lines.push(
        `Internet  10.${Math.floor(i / 250) + 1}.${i % 250}.7   4  aabb.cc00.${mac}  ARPA  Vlan1`,
      );
    }
    const r = parseShowOutput(lines.join('\n'), L);
    expect(r.devices).toHaveLength(MAX_SHOW_ARP_HOSTS + 1);
    expect(r.warnings.join(' ')).toMatch(/Only the first 1,000 ARP-only hosts/);
  });

  it.each([
    ['empty', ''],
    ['whitespace', '  \n\t\n   '],
    [
      'prose',
      'The quick brown fox jumps over the lazy dog.\nNothing to see here > really # nothing',
    ],
    ['json', '{"devices":[{"name":"a","ip":"10.0.0.1"}],"links":[]}'],
    ['binary-ish', '\u0000\u0001\u0002 Device ID: \u0003\n---\n'],
  ])('returns an empty result without throwing for %s', (_n, text) => {
    const r = parseShowOutput(text, L);
    expect(r.devices).toEqual([]);
    expect(r.links).toEqual([]);
    expect(r.warnings.length).toBeGreaterThan(0);
  });

  it('survives a block with no usable name and counts it', () => {
    const r = parseShowOutput(
      'sw1#show cdp neighbors detail\n-------------------------\nInterface: Gi0/1,  Port ID (outgoing port): Gi0/2\nIP address: 10.0.0.2\n',
      L,
    );
    expect(r.devices).toEqual([]);
    expect(r.skipped).toBe(0); // no Device ID line: not a block at all
    const r2 = parseShowOutput(
      'sw1#show cdp neighbors detail\n-------------------------\nDevice ID: \nInterface: Gi0/1,  Port ID (outgoing port): Gi0/2\n',
      L,
    );
    expect(r2.devices).toEqual([]);
    expect(r2.skipped).toBe(1);
  });

  it('clamps absurd name lengths', () => {
    const r = parseShowOutput(
      `sw1#show cdp neighbors detail\n-------------------------\nDevice ID: ${'a'.repeat(3000)}\nInterface: Gi0/1,  Port ID (outgoing port): Gi0/2\n`,
      L,
    );
    expect(r.devices.every((d) => d.name.length <= 256)).toBe(true);
  });

  it('handles a 2 MB single line and 200k garbage lines quickly', () => {
    const start = Date.now();
    const huge = `Device ID: ${'x'.repeat(2_000_000)}\n${' '.repeat(2_000_000)}\n${'1.2.3.4 '.repeat(250_000)}\n`;
    const many = Array.from({ length: 200_000 }, (_, i) =>
      i % 5 === 0
        ? `Interface: Gi0/${i % 48},  Port ID (outgoing port): Gi0/1`
        : `lorem ipsum ${i} dolor : sit amet`,
    ).join('\n');
    const r = parseShowOutput(`${huge}${many}`, L);
    detectShowOutput(`${huge}${many}`);
    expect(r.devices.length).toBeLessThanOrEqual(MAX_SHOW_DEVICES);
    expect(Date.now() - start).toBeLessThan(10_000);
  });

  it('handles 200k realistic CDP blocks within the caps and in reasonable time', () => {
    const start = Date.now();
    const parts: string[] = ['core#show cdp neighbors detail'];
    for (let i = 0; i < 50_000; i++) {
      parts.push(
        `-------------------------\nDevice ID: host-${i % 7000}\nEntry address(es):\n  IP address: 10.${i % 200}.${i % 250}.1\nPlatform: cisco WS-C2960X,  Capabilities: Switch IGMP\nInterface: GigabitEthernet1/0/${(i % 48) + 1},  Port ID (outgoing port): GigabitEthernet0/${(i % 24) + 1}`,
      );
    }
    const r = parseShowOutput(parts.join('\n'), L);
    expect(r.devices.length).toBeLessThanOrEqual(MAX_SHOW_DEVICES);
    expect(r.links.length).toBeLessThanOrEqual(MAX_SHOW_LINKS);
    expect(Date.now() - start).toBeLessThan(15_000);
  });
});

describe('detectShowOutput / looksLikeShowOutput', () => {
  it.each([
    ['cdp detail', CDP_DETAIL_IOS, ['cdp-detail']],
    ['cdp detail (NX-OS)', CDP_DETAIL_NXOS, ['cdp-detail']],
    ['cdp brief', CDP_BRIEF_IOS, ['cdp-brief']],
    ['lldp detail (IOS)', LLDP_DETAIL_IOS, ['lldp-detail']],
    ['lldp detail (NX-OS)', LLDP_NXOS_DETAIL, ['lldp-detail']],
    ['lldpctl', LLDPCTL, ['lldp-detail']],
    ['lldp detail (Arista)', LLDP_ARISTA, ['lldp-detail']],
    ['lldp brief', LLDP_BRIEF, ['lldp-brief']],
    ['arp (Cisco)', ARP_CISCO, ['arp']],
    ['arp (Linux ip neigh)', ARP_LINUX_IPNEIGH, ['arp']],
    ['arp (Linux arp -a)', ARP_LINUX_ARPA, ['arp']],
    ['arp (Windows)', ARP_WINDOWS, ['arp']],
    ['arp (macOS)', ARP_MACOS, ['arp']],
  ])('recognises %s', (_n, text, kinds) => {
    expect(detectShowOutput(text)).toEqual(kinds);
    expect(looksLikeShowOutput(text)).toBe(true);
  });

  it('reports every section of a mixed paste', () => {
    const kinds = detectShowOutput(`${CDP_DETAIL_IOS}\n${LLDP_BRIEF}\n${ARP_CISCO}`);
    expect(kinds).toEqual(['cdp-detail', 'lldp-brief', 'arp']);
  });

  it.each([
    ['csv', 'name,type,ip\nsw1,switch,10.0.0.1\nrtr1,router,10.0.0.2\n'],
    ['json', '{"devices":[{"name":"Device ID: x"}],"links":[]}'],
    [
      'xml',
      '<?xml version="1.0"?><nmaprun><host><address addr="10.0.0.1"/></host></nmaprun>',
    ],
    [
      'graphml',
      '<graphml><graph><node id="a"/><edge source="a" target="a"/></graph></graphml>',
    ],
    [
      'prose',
      'Please check the ARP table on 10.0.0.1 and the CDP neighbours on the core switch.',
    ],
    ['ip list', '10.0.0.1\n10.0.0.2\n10.0.0.3\n'],
    ['a lone Device ID', 'Device ID: 42\nStatus: ok\n'],
    ['empty', ''],
  ])('is not fooled by %s', (_n, text) => {
    expect(detectShowOutput(text)).toEqual([]);
    expect(looksLikeShowOutput(text)).toBe(false);
  });

  it('is fast on a huge input', () => {
    const start = Date.now();
    looksLikeShowOutput('x'.repeat(5_000_000));
    looksLikeShowOutput('a b c\n'.repeat(1_000_000));
    expect(Date.now() - start).toBeLessThan(5_000);
  });
});
