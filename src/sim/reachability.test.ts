import { describe, it, expect } from 'vitest';
import { isRoutingDevice, traceReachability, type ReachInput } from './reachability';
import { createDevice, createInterface, createLink, createSubnet } from '@/model/schema';
import type { Device, DeviceType, Link, Subnet } from '@/model/types';

const L = 'layer';
const dev = (type: DeviceType, name: string, partial: Partial<Device> = {}): Device =>
  createDevice(type, 0, 0, L, { name, ...partial });
const link = (a: Device, b: Device, partial: Partial<Link> = {}) =>
  createLink(a.id, b.id, L, partial);
const input = (devices: Device[], links: Link[], subnets: Subnet[] = []): ReachInput => ({
  devices,
  links,
  subnets,
});
const codes = (r: { checks: { code: string }[] }) => r.checks.map((c) => c.code);
const names = (r: { hops: { name: string }[] }) => r.hops.map((h) => h.name);

describe('physical path', () => {
  it('treats the same device as trivially reachable', () => {
    const pc = dev('end-user', 'PC');
    const r = traceReachability(pc.id, pc.id, input([pc], []));
    expect(r.verdict).toBe('reachable');
    expect(names(r)).toEqual(['PC']);
    expect(codes(r)).toEqual(['same-device']);
    expect(r.disjointPaths).toBe(0);
  });

  it('reports unknown ids as no-path', () => {
    const pc = dev('end-user', 'PC');
    const r = traceReachability(pc.id, 'ghost', input([pc], []));
    expect(r.verdict).toBe('no-path');
    expect(r.checks[0]).toMatchObject({
      level: 'fail',
      code: 'unknown-device',
      objectIds: ['ghost'],
    });
  });

  it('names an endpoint with no connections at all', () => {
    const a = dev('end-user', 'PC');
    const sw = dev('switch', 'SW');
    const b = dev('server', 'SRV');
    const r = traceReachability(a.id, b.id, input([a, sw, b], [link(sw, b)]));
    expect(r.verdict).toBe('no-path');
    expect(r.checks).toEqual([
      expect.objectContaining({
        code: 'isolated',
        text: 'PC has no connections at all.',
      }),
    ]);
  });

  it('says two linked endpoints sit on separate parts of the diagram', () => {
    const [a, b, c, d] = ['A', 'B', 'C', 'D'].map((n) => dev('switch', n)) as [
      Device,
      Device,
      Device,
      Device,
    ];
    const r = traceReachability(
      a.id,
      c.id,
      input([a, b, c, d], [link(a, b), link(c, d)]),
    );
    expect(r.verdict).toBe('no-path');
    expect(codes(r)).toEqual(['separate-parts']);
    expect(r.headline).toMatch(/A can't reach C/);
  });

  it('never routes traffic through power gear, and says so', () => {
    const a = dev('server', 'SRV1');
    const ups = dev('ups', 'UPS');
    const b = dev('server', 'SRV2');
    const r = traceReachability(
      a.id,
      b.id,
      input([a, ups, b], [link(a, ups), link(ups, b)]),
    );
    expect(r.verdict).toBe('no-path');
    expect(codes(r)).toEqual(['through-physical-only']);
    // ...but a UPS can still be traced TO.
    expect(
      traceReachability(a.id, ups.id, input([a, ups, b], [link(a, ups)])).hops,
    ).toHaveLength(2);
  });

  it('lets a patch panel pass traffic through', () => {
    const a = dev('end-user', 'PC');
    const pp = dev('patch-panel', 'PP');
    const sw = dev('switch', 'SW');
    const r = traceReachability(
      a.id,
      sw.id,
      input([a, pp, sw], [link(a, pp), link(pp, sw)]),
    );
    expect(names(r)).toEqual(['PC', 'PP', 'SW']);
  });

  it('takes the fewest hops around a cycle', () => {
    const [a, b, c, d, e] = ['A', 'B', 'C', 'D', 'E'].map((n) =>
      dev('switch', n),
    ) as Device[] as [Device, Device, Device, Device, Device];
    // Ring A-B-C-D-E-A: A→D is two hops via E, three via B,C.
    const links = [link(a, b), link(b, c), link(c, d), link(d, e), link(e, a)];
    const r = traceReachability(a.id, d.id, input([a, b, c, d, e], links));
    expect(names(r)).toEqual(['A', 'E', 'D']);
    expect(r.linkIds).toEqual([links[4]!.id, links[3]!.id]);
  });

  it('picks the earlier-drawn link of a parallel pair and is deterministic', () => {
    const a = dev('switch', 'A');
    const b = dev('switch', 'B');
    const first = link(a, b, { sourceInterface: 'Gi0/1', targetInterface: 'Gi0/9' });
    const second = link(a, b);
    const inp = input([a, b], [first, second]);
    const r1 = traceReachability(a.id, b.id, inp);
    const r2 = traceReachability(a.id, b.id, inp);
    expect(r1.linkIds).toEqual([first.id]);
    expect(r2).toEqual(r1);
    expect(r1.hops[1]).toMatchObject({
      viaLinkId: first.id,
      outPort: 'Gi0/1',
      inPort: 'Gi0/9',
    });
    expect(r1.disjointPaths).toBe(2);
  });

  it('breaks equal-length ties by link design order', () => {
    const a = dev('switch', 'A');
    const x = dev('switch', 'X');
    const y = dev('switch', 'Y');
    const b = dev('switch', 'B');
    const viaY = [link(a, y), link(y, b)];
    const viaX = [link(a, x), link(x, b)];
    expect(
      names(traceReachability(a.id, b.id, input([a, x, y, b], [...viaY, ...viaX]))),
    ).toEqual(['A', 'Y', 'B']);
    expect(
      names(traceReachability(a.id, b.id, input([a, x, y, b], [...viaX, ...viaY]))),
    ).toEqual(['A', 'X', 'B']);
  });

  it('reads port names from first-class interfaces over free text', () => {
    const p1 = createInterface('eth0');
    const p2 = createInterface('Gi0/3');
    const a = dev('end-user', 'PC', { interfaces: [p1] });
    const b = dev('switch', 'SW', { interfaces: [p2] });
    const l = link(a, b, {
      sourceIfaceId: p1.id,
      targetIfaceId: p2.id,
      sourceInterface: 'stale',
    });
    const r = traceReachability(a.id, b.id, input([a, b], [l]));
    expect(r.hops[1]).toMatchObject({ outPort: 'eth0', inPort: 'Gi0/3' });
  });
});

describe('layer 3', () => {
  const lan = () => createSubnet('10.0.1.0/24', { name: 'Users', gateway: '10.0.1.1' });
  const srv = () => createSubnet('10.0.2.0/24', { name: 'Servers', gateway: '10.0.2.1' });

  it('says same subnet needs no routing and calls it reachable', () => {
    const s = lan();
    const a = dev('end-user', 'PC', { managementIp: '10.0.1.10' });
    const sw = dev('switch', 'SW');
    const b = dev('printer', 'PRN', { managementIp: '10.0.1.20/24' });
    const r = traceReachability(
      a.id,
      b.id,
      input([a, sw, b], [link(a, sw), link(sw, b)], [s]),
    );
    expect(r.verdict).toBe('reachable');
    expect(r.checks).toContainEqual(
      expect.objectContaining({ level: 'ok', code: 'same-subnet' }),
    );
    expect(r.headline).toBe('PC can reach PRN in 2 hops.');
  });

  it('warns when a router sits inside a same-subnet path', () => {
    const s = lan();
    const a = dev('end-user', 'PC', { managementIp: '10.0.1.10' });
    const r1 = dev('router', 'R1');
    const b = dev('end-user', 'PC2', { managementIp: '10.0.1.11' });
    const r = traceReachability(
      a.id,
      b.id,
      input([a, r1, b], [link(a, r1), link(r1, b)], [s]),
    );
    expect(r.checks.find((c) => c.code === 'same-subnet-routed')?.level).toBe('warn');
    // One subnet split by a router is not a clean bill of health.
    expect(r.verdict).toBe('likely');
  });

  it('picks the most specific subnet when several match', () => {
    const summary = createSubnet('10.0.0.0/16', { name: 'Site' });
    const s = lan();
    const a = dev('end-user', 'PC', { managementIp: '10.0.1.10' });
    const b = dev('end-user', 'PC2', { managementIp: '10.0.1.11' });
    const r = traceReachability(a.id, b.id, input([a, b], [link(a, b)], [summary, s]));
    expect(r.checks.find((c) => c.code === 'same-subnet')?.objectIds).toEqual([s.id]);
  });

  it('falls back to the first interface IP when there is no management IP', () => {
    const s = lan();
    const a = dev('server', 'SRV', {
      interfaces: [
        createInterface('eth0'),
        createInterface('eth1', { ip: '10.0.1.5/24' }),
      ],
    });
    const b = dev('end-user', 'PC', { managementIp: '10.0.1.6' });
    const r = traceReachability(a.id, b.id, input([a, b], [link(a, b)], [s]));
    expect(codes(r)).toContain('same-subnet');
  });

  it('accepts different subnets when a router is on the path', () => {
    const [s1, s2] = [lan(), srv()];
    const a = dev('end-user', 'PC 1', { managementIp: '10.0.1.10' });
    const core = dev('router', 'Core Router', {
      managementIp: '10.0.1.1',
      interfaces: [createInterface('g1', { ip: '10.0.2.1/24' })],
    });
    const sw = dev('switch', 'SW');
    const b = dev('server', 'Server 1', { managementIp: '10.0.2.10' });
    const r = traceReachability(
      a.id,
      b.id,
      input([a, core, sw, b], [link(a, core), link(core, sw), link(sw, b)], [s1, s2]),
    );
    expect(r.verdict).toBe('reachable');
    expect(codes(r)).toContain('routed');
    expect(r.headline).toBe('PC 1 can reach Server 1 in 3 hops, through Core Router.');
    expect(r.hops.map((h) => h.routes)).toEqual([false, true, false, false]);
  });

  it('detours via a router when the shortest path avoids it (router on a stick)', () => {
    const [s1, s2] = [lan(), srv()];
    const a = dev('end-user', 'PC', { managementIp: '10.0.1.10' });
    const sw = dev('switch', 'SW');
    const b = dev('server', 'SRV', { managementIp: '10.0.2.10' });
    const r1 = dev('router', 'R1', {
      managementIp: '10.0.1.1',
      interfaces: [createInterface('g1', { ip: '10.0.2.1' })],
    });
    const links = [link(a, sw), link(sw, b), link(sw, r1, { mode: 'trunk' })];
    const r = traceReachability(a.id, b.id, input([a, sw, b, r1], links, [s1, s2]));
    expect(names(r)).toEqual(['PC', 'SW', 'R1', 'SW', 'SRV']);
    expect(r.linkIds).toEqual([links[0]!.id, links[2]!.id, links[2]!.id, links[1]!.id]);
    expect(codes(r)).toEqual(expect.arrayContaining(['detour-via-router', 'routed']));
    expect(r.verdict).toBe('reachable');
  });

  it('blocks different subnets with no router anywhere', () => {
    const [s1, s2] = [lan(), srv()];
    const a = dev('end-user', 'PC', { managementIp: '10.0.1.10' });
    const sw = dev('switch', 'SW');
    const b = dev('server', 'SRV', { managementIp: '10.0.2.10' });
    const r = traceReachability(
      a.id,
      b.id,
      input([a, sw, b], [link(a, sw), link(sw, b)], [s1, s2]),
    );
    expect(r.verdict).toBe('blocked');
    expect(r.checks.find((c) => c.code === 'no-router')?.level).toBe('fail');
    expect(names(r)).toEqual(['PC', 'SW', 'SRV']);
    expect(r.headline).toMatch(/different subnets/);
  });

  it('counts a switch as routing only when its role says layer 3', () => {
    expect(isRoutingDevice({ type: 'switch' })).toBe(false);
    expect(isRoutingDevice({ type: 'switch', role: 'Core L3' })).toBe(true);
    expect(isRoutingDevice({ type: 'switch', role: 'layer-3 distribution' })).toBe(true);
    expect(isRoutingDevice({ type: 'load-balancer' })).toBe(false);
    expect(isRoutingDevice({ type: 'firewall' })).toBe(true);
    expect(isRoutingDevice({ type: 'vpn-gateway' })).toBe(true);
  });

  it('warns about a subnet with no gateway', () => {
    const s1 = createSubnet('10.0.1.0/24');
    const s2 = srv();
    const a = dev('end-user', 'PC', { managementIp: '10.0.1.10' });
    const r1 = dev('router', 'R1', { managementIp: '10.0.2.1' });
    const b = dev('server', 'SRV', { managementIp: '10.0.2.10' });
    const r = traceReachability(
      a.id,
      b.id,
      input([a, r1, b], [link(a, r1), link(r1, b)], [s1, s2]),
    );
    expect(r.checks.find((c) => c.code === 'no-gateway')).toMatchObject({
      level: 'warn',
      objectIds: [s1.id, a.id],
    });
    expect(r.verdict).toBe('likely');
  });

  it("warns when the gateway address isn't on any device", () => {
    const [s1, s2] = [lan(), srv()];
    const a = dev('end-user', 'PC', { managementIp: '10.0.1.10' });
    const r1 = dev('router', 'R1', { managementIp: '10.0.2.1' });
    const b = dev('server', 'SRV', { managementIp: '10.0.2.10' });
    const r = traceReachability(
      a.id,
      b.id,
      input([a, r1, b], [link(a, r1), link(r1, b)], [s1, s2]),
    );
    expect(r.checks.find((c) => c.code === 'gateway-unassigned')?.text).toBe(
      "Gateway 10.0.1.1 for subnet Users (10.0.1.0/24) isn't assigned to any device.",
    );
  });

  it('warns when the gateway sits beyond another router', () => {
    const [s1, s2] = [lan(), srv()];
    const a = dev('end-user', 'PC', { managementIp: '10.0.1.10' });
    const near = dev('router', 'Near', { managementIp: '10.0.2.1' });
    const far = dev('router', 'Far', { managementIp: '10.0.1.1' });
    const b = dev('server', 'SRV', { managementIp: '10.0.2.10' });
    const r = traceReachability(
      a.id,
      b.id,
      input([a, near, far, b], [link(a, near), link(near, b), link(near, far)], [s1, s2]),
    );
    expect(codes(r)).toContain('gateway-unreachable');
  });

  it('caps the verdict at likely when an endpoint is unaddressed', () => {
    const a = dev('end-user', 'PC');
    const b = dev('server', 'SRV', { managementIp: '10.0.2.10' });
    const r = traceReachability(a.id, b.id, input([a, b], [link(a, b)], [srv()]));
    expect(r.verdict).toBe('likely');
    expect(r.checks.find((c) => c.code === 'unaddressed')).toMatchObject({
      level: 'info',
      objectIds: [a.id],
    });
    expect(r.headline).toMatch(/couldn't be checked/);
  });

  it('notes an address outside every subnet', () => {
    const a = dev('end-user', 'PC', { managementIp: '192.168.9.9' });
    const b = dev('server', 'SRV', { managementIp: '10.0.2.10' });
    const r = traceReachability(a.id, b.id, input([a, b], [link(a, b)], [srv()]));
    expect(codes(r)).toContain('no-subnet');
    expect(r.verdict).toBe('likely');
  });

  it('warns on a duplicate address', () => {
    const a = dev('end-user', 'PC', { managementIp: '10.0.1.10' });
    const b = dev('end-user', 'PC2', { managementIp: '10.0.1.10/24' });
    const r = traceReachability(a.id, b.id, input([a, b], [link(a, b)], [lan()]));
    expect(codes(r)).toContain('duplicate-address');
    expect(r.verdict).toBe('likely');
  });
});

describe('VLAN continuity', () => {
  const s = () => createSubnet('10.0.1.0/24');
  const pair = () => ({
    a: dev('end-user', 'PC', { managementIp: '10.0.1.10' }),
    sw1: dev('switch', 'SW1'),
    sw2: dev('switch', 'SW2'),
    b: dev('end-user', 'PC2', { managementIp: '10.0.1.11' }),
  });

  it('warns when the access VLAN changes with no router between', () => {
    const { a, sw1, sw2, b } = pair();
    const links = [
      link(a, sw1, { vlan: '10' }),
      link(sw1, sw2, { mode: 'trunk', vlan: '10,20' }),
      link(sw2, b, { vlan: '20' }),
    ];
    const r = traceReachability(a.id, b.id, input([a, sw1, sw2, b], links, [s()]));
    const w = r.checks.find((c) => c.code === 'vlan-change');
    expect(w).toMatchObject({ level: 'warn', objectIds: [links[0]!.id, links[2]!.id] });
    expect(w?.text).toBe(
      'VLAN changes from 10 to 20 between PC and PC2 with no router in between.',
    );
    expect(r.verdict).toBe('likely');
  });

  it('treats trunks as transparent and stays quiet when VLANs match', () => {
    const { a, sw1, sw2, b } = pair();
    const links = [
      link(a, sw1, { vlan: '10' }),
      link(sw1, sw2, { mode: 'trunk', vlan: '99' }),
      link(sw2, b, { vlan: '10' }),
    ];
    const r = traceReachability(a.id, b.id, input([a, sw1, sw2, b], links, [s()]));
    expect(codes(r)).not.toContain('vlan-change');
    expect(r.verdict).toBe('reachable');
  });

  it('reads port VLANs off the interfaces a link plugs into', () => {
    const p10 = createInterface('Gi0/1', { vlan: 10 });
    const p20 = createInterface('Gi0/2', { vlan: 20 });
    const sw = dev('switch', 'SW', { interfaces: [p10, p20] });
    const a = dev('end-user', 'PC', { managementIp: '10.0.1.10' });
    const b = dev('end-user', 'PC2', { managementIp: '10.0.1.11' });
    const links = [
      link(a, sw, { targetIfaceId: p10.id }),
      link(sw, b, { sourceIfaceId: p20.id }),
    ];
    expect(
      codes(traceReachability(a.id, b.id, input([a, sw, b], links, [s()]))),
    ).toContain('vlan-change');
  });

  it('lets a router start a fresh layer-2 stretch', () => {
    const s1 = createSubnet('10.0.1.0/24', { gateway: '10.0.1.1' });
    const s2 = createSubnet('10.0.2.0/24', { gateway: '10.0.2.1' });
    const a = dev('end-user', 'PC', { managementIp: '10.0.1.10' });
    const r1 = dev('router', 'R1', {
      managementIp: '10.0.1.1',
      interfaces: [createInterface('g1', { ip: '10.0.2.1' })],
    });
    const b = dev('server', 'SRV', { managementIp: '10.0.2.10' });
    const links = [link(a, r1, { vlan: '10' }), link(r1, b, { vlan: '20' })];
    const r = traceReachability(a.id, b.id, input([a, r1, b], links, [s1, s2]));
    expect(codes(r)).not.toContain('vlan-change');
    expect(r.verdict).toBe('reachable');
  });

  it('says nothing when there is no VLAN data', () => {
    const { a, sw1, b } = pair();
    const r = traceReachability(
      a.id,
      b.id,
      input([a, sw1, b], [link(a, sw1), link(sw1, b)], [s()]),
    );
    expect(codes(r)).not.toContain('vlan-change');
  });
});

describe('what the model cannot see', () => {
  it('flags a firewall on the path as info', () => {
    const s1 = createSubnet('10.0.1.0/24', { gateway: '10.0.1.1' });
    const s2 = createSubnet('10.0.2.0/24', { gateway: '10.0.2.1' });
    const a = dev('end-user', 'PC', { managementIp: '10.0.1.10' });
    const fw = dev('firewall', 'FW1', {
      managementIp: '10.0.1.1',
      interfaces: [createInterface('g1', { ip: '10.0.2.1' })],
    });
    const b = dev('server', 'SRV', { managementIp: '10.0.2.10' });
    const r = traceReachability(
      a.id,
      b.id,
      input([a, fw, b], [link(a, fw), link(fw, b)], [s1, s2]),
    );
    expect(r.checks.find((c) => c.code === 'firewall')).toMatchObject({
      level: 'info',
      objectIds: [fw.id],
    });
    expect(r.verdict).toBe('reachable');
  });

  it('notes links inferred from a scan', () => {
    const a = dev('end-user', 'PC');
    const b = dev('switch', 'SW');
    const l = link(a, b, { inferred: true });
    const r = traceReachability(a.id, b.id, input([a, b], [l]));
    expect(r.checks.find((c) => c.code === 'inferred-link')).toMatchObject({
      level: 'info',
      objectIds: [l.id],
    });
  });
});

describe('redundancy', () => {
  it('counts one path on a chain and two on a ring', () => {
    const [a, b, c, d] = ['A', 'B', 'C', 'D'].map((n) => dev('switch', n)) as [
      Device,
      Device,
      Device,
      Device,
    ];
    const chain = [link(a, b), link(b, c), link(c, d)];
    const rc = traceReachability(a.id, d.id, input([a, b, c, d], chain));
    expect(rc.disjointPaths).toBe(1);
    expect(rc.checks.find((x) => x.code === 'single-path')?.level).toBe('info');

    const ring = [...chain, link(d, a)];
    const rr = traceReachability(a.id, c.id, input([a, b, c, d], ring));
    expect(rr.disjointPaths).toBe(2);
    expect(codes(rr)).not.toContain('single-path');
  });

  it("doesn't count a backup that only runs through power gear", () => {
    const a = dev('server', 'A');
    const b = dev('server', 'B');
    const ups = dev('ups', 'UPS');
    const r = traceReachability(
      a.id,
      b.id,
      input([a, b, ups], [link(a, b), link(a, ups), link(ups, b)]),
    );
    expect(r.disjointPaths).toBe(1);
  });
});

describe('performance', () => {
  it('traces across 2,000 devices / 4,000 links quickly', () => {
    // Deterministic LCG so the graph is the same every run.
    let seed = 42;
    const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const types: DeviceType[] = ['switch', 'switch', 'server', 'end-user', 'router'];
    const devices = Array.from({ length: 2000 }, (_, i) =>
      dev(types[i % types.length]!, `D${i}`, {
        managementIp: `10.${Math.floor(i / 250)}.${i % 250}.10`,
      }),
    );
    const subnets = Array.from({ length: 8 }, (_, k) =>
      createSubnet(`10.${k}.0.0/16`, { gateway: `10.${k}.0.10` }),
    );
    const links: Link[] = [];
    for (let i = 1; i < devices.length; i++)
      links.push(link(devices[i]!, devices[Math.floor(rand() * i)]!));
    while (links.length < 4000) {
      const x = devices[Math.floor(rand() * devices.length)]!;
      const y = devices[Math.floor(rand() * devices.length)]!;
      links.push(link(x, y));
    }
    const inp = input(devices, links, subnets);
    const t0 = performance.now();
    const r = traceReachability(devices[3]!.id, devices[1998]!.id, inp);
    const ms = performance.now() - t0;
    expect(r.verdict).not.toBe('no-path');
    expect(ms).toBeLessThan(1500); // a guard against quadratic work, generous for slow CI
  });
});
