import { describe, it, expect } from 'vitest';
import {
  subnetInfo,
  prefixForHosts,
  splitSubnet,
  planVlsm,
  freeBlocks,
  summarizeCidrs,
} from './subnetCalc';
import { parseCidr } from './ipcidr';

describe('subnetInfo', () => {
  it('computes the classic /24', () => {
    expect(subnetInfo('192.168.1.0/24')).toEqual({
      cidr: '192.168.1.0/24',
      network: '192.168.1.0',
      broadcast: '192.168.1.255',
      netmask: '255.255.255.0',
      wildcard: '0.0.0.255',
      prefix: 24,
      firstHost: '192.168.1.1',
      lastHost: '192.168.1.254',
      usableHosts: 254,
      totalAddresses: 256,
    });
  });
  it('normalizes a host-in-subnet address', () => {
    const i = subnetInfo('10.0.0.37/24');
    expect(i?.cidr).toBe('10.0.0.0/24');
    expect(i?.network).toBe('10.0.0.0');
  });
  it('handles /30', () => {
    const i = subnetInfo('10.0.0.4/30');
    expect(i?.broadcast).toBe('10.0.0.7');
    expect(i?.firstHost).toBe('10.0.0.5');
    expect(i?.lastHost).toBe('10.0.0.6');
    expect(i?.usableHosts).toBe(2);
  });
  it('handles /31 per RFC 3021', () => {
    const i = subnetInfo('10.0.0.2/31');
    expect(i?.broadcast).toBeNull();
    expect(i?.firstHost).toBe('10.0.0.2');
    expect(i?.lastHost).toBe('10.0.0.3');
    expect(i?.usableHosts).toBe(2);
    expect(i?.totalAddresses).toBe(2);
  });
  it('handles /32', () => {
    const i = subnetInfo('10.1.2.3/32');
    expect(i?.broadcast).toBeNull();
    expect(i?.firstHost).toBe('10.1.2.3');
    expect(i?.lastHost).toBe('10.1.2.3');
    expect(i?.usableHosts).toBe(1);
    expect(i?.wildcard).toBe('0.0.0.0');
  });
  it('handles /0', () => {
    const i = subnetInfo('1.2.3.4/0');
    expect(i?.cidr).toBe('0.0.0.0/0');
    expect(i?.netmask).toBe('0.0.0.0');
    expect(i?.wildcard).toBe('255.255.255.255');
    expect(i?.broadcast).toBe('255.255.255.255');
    expect(i?.totalAddresses).toBe(4294967296);
    expect(i?.usableHosts).toBe(4294967294);
  });
  it('handles /1 at the top of the space', () => {
    const i = subnetInfo('200.0.0.0/1');
    expect(i?.cidr).toBe('128.0.0.0/1');
    expect(i?.broadcast).toBe('255.255.255.255');
    expect(i?.netmask).toBe('128.0.0.0');
  });
  it('handles 255.255.255.255/32', () => {
    const i = subnetInfo('255.255.255.255/32');
    expect(i?.network).toBe('255.255.255.255');
    expect(i?.netmask).toBe('255.255.255.255');
    expect(i?.firstHost).toBe('255.255.255.255');
  });
  it('gives mask and wildcard for a /16', () => {
    const i = subnetInfo('172.16.5.9/16');
    expect(i?.cidr).toBe('172.16.0.0/16');
    expect(i?.netmask).toBe('255.255.0.0');
    expect(i?.wildcard).toBe('0.0.255.255');
    expect(i?.usableHosts).toBe(65534);
  });
  it('returns null for invalid and IPv6 input', () => {
    for (const bad of [
      '',
      'nope',
      '10.0.0.0',
      '10.0.0.0/33',
      '300.0.0.1/24',
      '2001:db8::/32',
      '10.0.0.0/-1',
    ]) {
      expect(subnetInfo(bad)).toBeNull();
    }
  });
});

describe('prefixForHosts', () => {
  it.each([
    [1, 30],
    [2, 30],
    [3, 29],
    [6, 29],
    [7, 28],
    [14, 28],
    [30, 27],
    [62, 26],
    [254, 24],
    [255, 23],
    [1000, 22],
    [4294967294, 0],
  ])('%d hosts -> /%d', (hosts, prefix) => {
    expect(prefixForHosts(hosts)).toBe(prefix);
  });
  it('rounds fractions up', () => {
    expect(prefixForHosts(2.5)).toBe(29);
  });
  it('returns null for impossible sizes', () => {
    for (const bad of [0, -1, NaN, Infinity, 4294967295, 1e12])
      expect(prefixForHosts(bad)).toBeNull();
  });
});

describe('splitSubnet', () => {
  it('splits a /24 into four /26', () => {
    expect(splitSubnet('192.168.1.0/24', 26)).toEqual([
      '192.168.1.0/26',
      '192.168.1.64/26',
      '192.168.1.128/26',
      '192.168.1.192/26',
    ]);
  });
  it('returns the normalized self for the same prefix', () => {
    expect(splitSubnet('10.0.0.5/24', 24)).toEqual(['10.0.0.0/24']);
  });
  it('rejects shorter, >32, fractional, and invalid input', () => {
    expect(splitSubnet('10.0.0.0/24', 23)).toBeNull();
    expect(splitSubnet('10.0.0.0/24', 33)).toBeNull();
    expect(splitSubnet('10.0.0.0/24', 25.5)).toBeNull();
    expect(splitSubnet('bad', 26)).toBeNull();
  });
  it('honours the limit', () => {
    expect(splitSubnet('10.0.0.0/8', 32)).toBeNull();
    expect(splitSubnet('10.0.0.0/16', 26)).toHaveLength(1024);
    expect(splitSubnet('10.0.0.0/16', 27)).toBeNull();
    expect(splitSubnet('10.0.0.0/24', 26, 3)).toBeNull();
    expect(splitSubnet('10.0.0.0/24', 26, 4)).toHaveLength(4);
  });
  it('splits /0 and the top of the space correctly', () => {
    expect(splitSubnet('0.0.0.0/0', 2)).toEqual([
      '0.0.0.0/2',
      '64.0.0.0/2',
      '128.0.0.0/2',
      '192.0.0.0/2',
    ]);
    expect(splitSubnet('255.255.255.254/31', 32)).toEqual([
      '255.255.255.254/32',
      '255.255.255.255/32',
    ]);
  });
});

describe('planVlsm', () => {
  const reqs = [
    { name: 'C', hosts: 25 },
    { name: 'A', hosts: 100 },
    { name: 'E', hosts: 2 },
    { name: 'B', hosts: 50 },
    { name: 'D', hosts: 10 },
  ];
  it('solves the textbook example', () => {
    const plan = planVlsm('192.168.1.0/24', reqs)!;
    expect(plan.allocations.map((a) => [a.name, a.cidr])).toEqual([
      ['A', '192.168.1.0/25'],
      ['B', '192.168.1.128/26'],
      ['C', '192.168.1.192/27'],
      ['D', '192.168.1.224/28'],
      ['E', '192.168.1.240/30'],
    ]);
    expect(plan.unplaced).toEqual([]);
    expect(plan.free).toEqual(['192.168.1.244/30', '192.168.1.248/29']);
    expect(plan.usedAddresses).toBe(128 + 64 + 32 + 16 + 4);
    expect(plan.totalAddresses).toBe(256);
  });
  it('reports usable hosts and spare capacity', () => {
    const a = planVlsm('192.168.1.0/24', [{ name: 'A', hosts: 100 }])!.allocations[0]!;
    expect(a.usableHosts).toBe(126);
    expect(a.spare).toBe(26);
  });
  it('avoids reserved blocks inside the parent', () => {
    const plan = planVlsm(
      '192.168.1.0/24',
      [{ name: 'A', hosts: 100 }],
      ['192.168.1.0/26'],
    )!;
    expect(plan.allocations[0]?.cidr).toBe('192.168.1.128/25');
    expect(plan.free).toEqual(['192.168.1.64/26']);
  });
  it('ignores reserved blocks outside the parent and invalid ones', () => {
    const plan = planVlsm(
      '192.168.1.0/24',
      [{ name: 'A', hosts: 100 }],
      ['10.0.0.0/8', 'junk'],
    )!;
    expect(plan.allocations[0]?.cidr).toBe('192.168.1.0/25');
  });
  it('treats a reserved supernet of the parent as fully used', () => {
    const plan = planVlsm(
      '192.168.1.0/24',
      [{ name: 'A', hosts: 5 }],
      ['192.168.0.0/16'],
    )!;
    expect(plan.allocations).toEqual([]);
    expect(plan.unplaced).toHaveLength(1);
    expect(plan.free).toEqual([]);
    expect(plan.usedAddresses).toBe(256);
  });
  it('sends overflow to unplaced without overlapping', () => {
    const plan = planVlsm('192.168.1.0/24', [
      { name: 'big', hosts: 200 },
      { name: 'also', hosts: 200 },
      { name: 'tiny', hosts: 2 },
    ])!;
    expect(plan.allocations.map((a) => a.name)).toEqual(['big']);
    expect(plan.unplaced.map((r) => r.name)).toEqual(['also', 'tiny']);
    expect(plan.free).toEqual([]);
  });
  it('puts bad host counts in unplaced', () => {
    const plan = planVlsm('10.0.0.0/24', [
      { name: 'zero', hosts: 0 },
      { name: 'neg', hosts: -5 },
      { name: 'nan', hosts: NaN },
      { name: 'inf', hosts: Infinity },
      { name: 'ok', hosts: 10 },
    ])!;
    expect(plan.unplaced.map((r) => r.name)).toEqual(['zero', 'neg', 'nan', 'inf']);
    expect(plan.allocations).toHaveLength(1);
  });
  it('is stable for ties', () => {
    const plan = planVlsm('10.0.0.0/24', [
      { name: 'first', hosts: 20 },
      { name: 'second', hosts: 20 },
      { name: 'third', hosts: 20 },
    ])!;
    expect(plan.allocations.map((a) => [a.name, a.cidr])).toEqual([
      ['first', '10.0.0.0/27'],
      ['second', '10.0.0.32/27'],
      ['third', '10.0.0.64/27'],
    ]);
  });
  it('fills alignment gaps with smaller later requests', () => {
    const plan = planVlsm(
      '10.0.0.0/24',
      [
        { name: 'big', hosts: 100 },
        { name: 'small', hosts: 10 },
      ],
      ['10.0.0.0/28'],
    )!;
    // /25 cannot sit at .0 (reserved), so it goes to .128; the /28 takes the lowest free spot.
    expect(plan.allocations.map((a) => a.cidr)).toEqual([
      '10.0.0.128/25',
      '10.0.0.16/28',
    ]);
    expect(plan.free).toEqual(['10.0.0.32/27', '10.0.0.64/26']);
  });
  it('returns null for an invalid parent and handles an empty request list', () => {
    expect(planVlsm('nope', reqs)).toBeNull();
    expect(planVlsm('2001:db8::/32', reqs)).toBeNull();
    const plan = planVlsm('10.0.0.0/24', [])!;
    expect(plan.free).toEqual(['10.0.0.0/24']);
    expect(plan.usedAddresses).toBe(0);
  });
  it('is fast for a /8 with 500 reserved blocks', () => {
    const reserved: string[] = [];
    for (let i = 0; i < 500; i++) reserved.push(`10.${i % 100}.${(i * 7) % 256}.0/24`);
    const t = Date.now();
    const plan = planVlsm(
      '10.0.0.0/8',
      [
        { name: 'x', hosts: 60000 },
        { name: 'y', hosts: 300 },
      ],
      reserved,
    )!;
    expect(Date.now() - t).toBeLessThan(500);
    expect(plan.allocations.map((a) => a.cidr)).toEqual(['10.100.0.0/16', '10.0.2.0/23']);
  });
});

describe('freeBlocks', () => {
  it('returns the parent when nothing is used', () => {
    expect(freeBlocks('10.0.0.0/24', [])).toEqual(['10.0.0.0/24']);
  });
  it('returns the minimal aligned cover, ascending', () => {
    expect(freeBlocks('10.0.0.0/24', ['10.0.0.64/26'])).toEqual([
      '10.0.0.0/26',
      '10.0.0.128/25',
    ]);
    expect(freeBlocks('10.0.0.0/24', ['10.0.0.0/25'])).toEqual(['10.0.0.128/25']);
  });
  it('handles an unaligned gap', () => {
    expect(freeBlocks('10.0.0.0/24', ['10.0.0.0/30', '10.0.0.240/28'])).toEqual([
      '10.0.0.4/30',
      '10.0.0.8/29',
      '10.0.0.16/28',
      '10.0.0.32/27',
      '10.0.0.64/26',
      '10.0.0.128/26',
      '10.0.0.192/27',
      '10.0.0.224/28',
    ]);
  });
  it('merges overlapping and duplicate used entries', () => {
    expect(
      freeBlocks('10.0.0.0/24', [
        '10.0.0.0/25',
        '10.0.0.0/26',
        '10.0.0.0/25',
        '10.0.0.64/26',
      ]),
    ).toEqual(['10.0.0.128/25']);
  });
  it('ignores entries outside the parent and invalid ones, clips straddlers', () => {
    expect(freeBlocks('10.0.0.0/24', ['192.168.0.0/16', 'bad', '2001:db8::/32'])).toEqual(
      ['10.0.0.0/24'],
    );
    expect(freeBlocks('10.0.0.0/24', ['10.0.0.0/16'])).toEqual([]);
    expect(freeBlocks('10.0.1.0/24', ['10.0.0.128/23'])).toEqual([]);
  });
  it('returns null for an invalid parent', () => {
    expect(freeBlocks('nope', [])).toBeNull();
  });
  it('works at the very top and bottom of the space', () => {
    expect(freeBlocks('0.0.0.0/0', ['0.0.0.0/1'])).toEqual(['128.0.0.0/1']);
    expect(freeBlocks('0.0.0.0/0', ['255.255.255.255/32'])).toHaveLength(32);
  });
});

describe('summarizeCidrs', () => {
  it('finds the smallest supernet', () => {
    expect(summarizeCidrs(['192.168.0.0/24', '192.168.1.0/24'])).toBe('192.168.0.0/23');
    expect(summarizeCidrs(['192.168.0.0/24', '192.168.3.0/24'])).toBe('192.168.0.0/22');
    expect(summarizeCidrs(['10.0.0.0/8', '172.16.0.0/12'])).toBe('0.0.0.0/0');
  });
  it('returns a single CIDR normalized, and handles /32 extremes', () => {
    expect(summarizeCidrs(['10.0.0.9/24'])).toBe('10.0.0.0/24');
    expect(summarizeCidrs(['255.255.255.255/32'])).toBe('255.255.255.255/32');
    expect(summarizeCidrs(['0.0.0.0/32', '255.255.255.255/32'])).toBe('0.0.0.0/0');
  });
  it('returns null for empty or invalid input', () => {
    expect(summarizeCidrs([])).toBeNull();
    expect(summarizeCidrs(['10.0.0.0/24', 'bad'])).toBeNull();
  });
});

describe('planVlsm property test', () => {
  /** mulberry32: tiny seeded PRNG so failures reproduce. */
  function rng(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const span = (c: string): [number, number] => {
    const p = parseCidr(c)!;
    return [p.network, p.network + 2 ** (32 - p.prefix)];
  };

  it('never overlaps, stays inside the parent, and tiles it exactly', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const rand = rng(seed);
      const parentPrefix = 16 + Math.floor(rand() * 9); // /16../24
      const parent = `10.${Math.floor(rand() * 200)}.0.0/${parentPrefix}`;
      const [pStart, pEnd] = span(parent);
      const reserved: string[] = [];
      for (let i = 0, n = Math.floor(rand() * 6); i < n; i++) {
        const rp = parentPrefix + Math.floor(rand() * (31 - parentPrefix));
        const off = Math.floor(rand() * (pEnd - pStart));
        const addr = pStart + off;
        // Mix in-parent and wandering blocks, some overlapping each other.
        reserved.push(
          `${(addr >>> 24) & 255}.${(addr >>> 16) & 255}.${(addr >>> 8) & 255}.${addr & 255}/${rp}`,
        );
      }
      reserved.push('172.16.0.0/12');
      const requests = Array.from({ length: 1 + Math.floor(rand() * 8) }, (_, i) => ({
        name: `r${i}`,
        hosts: 1 + Math.floor(rand() ** 2 * 3000),
      }));
      const plan = planVlsm(parent, requests, reserved)!;
      expect(plan).not.toBeNull();

      const rsv = reserved.map(span).filter(([s, e]) => s < pEnd && e > pStart);
      const allocs = plan.allocations.map((a) => span(a.cidr));
      for (const [i, a] of plan.allocations.entries()) {
        const [s, e] = allocs[i]!;
        expect(s).toBeGreaterThanOrEqual(pStart);
        expect(e).toBeLessThanOrEqual(pEnd);
        expect(a.usableHosts).toBeGreaterThanOrEqual(a.hosts);
        for (const [rs, re] of rsv) expect(s < re && rs < e).toBe(false);
        for (let j = i + 1; j < allocs.length; j++) {
          const [s2, e2] = allocs[j]!;
          expect(s < e2 && s2 < e).toBe(false);
        }
      }
      expect(plan.allocations.length + plan.unplaced.length).toBe(requests.length);

      // Merge reserved (clipped to parent) and sum with allocations and free.
      const clipped = rsv
        .map(([s, e]) => [Math.max(s, pStart), Math.min(e, pEnd)] as [number, number])
        .sort((x, y) => x[0] - y[0]);
      let reservedSize = 0;
      let cursor = -1;
      for (const [s, e] of clipped) {
        const from = Math.max(s, cursor);
        if (e > from) reservedSize += e - from;
        cursor = Math.max(cursor, e);
      }
      const allocSize = allocs.reduce((sum, [s, e]) => sum + (e - s), 0);
      const freeSpans = plan.free.map(span);
      const freeSize = freeSpans.reduce((sum, [s, e]) => sum + (e - s), 0);
      expect(allocSize + reservedSize + freeSize).toBe(pEnd - pStart);
      expect(plan.usedAddresses).toBe(allocSize + reservedSize);
      // Free blocks must not touch allocations or reserved space.
      for (const [fs, fe] of freeSpans) {
        for (const [s, e] of [...allocs, ...rsv]) expect(fs < e && s < fe).toBe(false);
      }
    }
  });
});
