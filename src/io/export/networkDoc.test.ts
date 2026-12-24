import { describe, expect, it } from 'vitest';
import {
  createDevice,
  createEmptyDocument,
  createInterface,
  createLink,
  createRack,
  createRackCable,
  createSubnet,
  createVlan,
} from '@/model/schema';
import type { Device, NexMapDocument } from '@/model/types';
import { twoSiteDoc } from './__fixtures__/twoSite';
import { buildDiagramSvg } from './diagram';
import {
  buildNetworkDoc,
  isSafeDiagramSvg,
  safeDiagramSvg,
  networkDocToHtml,
  networkDocToMarkdown,
  type DocSection,
  type NetworkDoc,
} from './networkDoc';

const DATE = '2026-12-19';
const NOW = '2026-01-01T00:00:00.000Z';

function realistic(): NexMapDocument {
  const doc = createEmptyDocument(NOW);
  doc.project.name = 'Acme Corp';
  doc.project.description = 'Maintained by IT.\nCall the NOC first.';
  const L = doc.layers[0]!.id;
  const g1 = createInterface('Gi0/1', { speed: '1G', vlan: 10, ip: '10.1.0.254/24' });
  const g2 = createInterface('Gi0/2', { speed: '10G', vlan: 20 });
  const core = createDevice('switch', 0, 0, L, {
    name: 'Core-SW',
    vendor: 'Cisco',
    model: 'C9300',
    role: 'core',
    location: 'HQ',
    managementIp: '10.1.0.10',
    serial: 'SN123',
    assetTag: 'A-1',
    status: 'maintenance',
    interfaces: [g1, g2],
    rackId: 'rack-1',
    ru: 40,
    ruSpan: 2,
    watts: 300,
    weightKg: 8,
  });
  const e1 = createInterface('eth0', { speed: '1G', ip: '10.1.0.5' });
  const srv = createDevice('server', 100, 0, L, {
    name: 'Srv-10',
    location: 'HQ',
    managementIp: '10.1.0.5',
    interfaces: [e1],
    rackId: 'rack-1',
    ru: 10,
    watts: 450,
  });
  const srv2 = createDevice('server', 100, 100, L, {
    name: 'Srv-2',
    location: 'Branch',
    managementIp: '10.0.9.9',
  });
  const edge = createDevice('router', 0, 200, L, {
    name: 'Edge-R1',
    location: 'HQ',
    managementIp: '10.1.0.1',
  });
  doc.devices = [srv, core, srv2, edge];
  doc.links = [
    createLink(core.id, srv.id, L, {
      sourceIfaceId: g1.id,
      targetIfaceId: e1.id,
      bandwidth: '1G',
      linkType: 'ethernet',
      mode: 'access',
      vlan: '10',
      circuitId: 'CK-77',
    }),
    createLink(edge.id, core.id, L, { targetIfaceId: g2.id, targetInterface: 'Gi0/2' }),
  ];
  doc.subnets = [
    createSubnet('10.1.0.0/24', { name: 'Servers', gateway: '10.1.0.1', vlanId: 10 }),
    createSubnet('10.0.0.0/16', { name: 'Big' }),
  ];
  doc.vlans = [createVlan(20, 'Voice'), createVlan(10, 'Servers')];
  doc.racks = [createRack('Rack A', 42, { id: 'rack-1', maxWatts: 3000 })];
  doc.rackCables = [
    createRackCable(
      { deviceId: srv.id, ifaceId: e1.id },
      { deviceId: core.id, ifaceId: g1.id },
      '#fff',
    ),
  ];
  return doc;
}

const flat = (list: readonly DocSection[]): DocSection[] =>
  list.flatMap((s) => [s, ...flat(s.subsections ?? [])]);
const find = (d: NetworkDoc, title: string): DocSection | undefined =>
  d.sections.find((s) => s.title === title);
const tableOf = (s: DocSection | undefined) => s?.table ?? { columns: [], rows: [] };

describe('buildNetworkDoc sections', () => {
  const doc = realistic();
  const built = buildNetworkDoc({ doc, date: DATE });
  const titles = built.sections.map((s) => s.title);

  it('lists the sections in reading order', () => {
    expect(titles).toEqual(
      [
        'Summary',
        'Health and risks',
        'Device inventory',
        'IP plan',
        'VLANs',
        'Connections',
        'Port map',
        'Racks',
        'Validation findings',
        'Declared rules',
        'Document notes',
      ].filter((t) => t !== 'Declared rules'),
    );
  });

  it('puts the project name, date and an overview in the summary', () => {
    expect(built.title).toContain('Acme Corp');
    expect(built.subtitle).toContain(DATE);
    const s = built.sections[0]!;
    expect(s.bullets).toContain('Project: Acme Corp');
    expect(s.bullets).toContain('Devices: 4');
    expect(s.paragraphs?.[0]).toMatch(
      /^4 devices across 2 sites, 2 links, 2 subnets, 2 VLANs, 1 rack\./,
    );
    expect(tableOf(s).rows).toEqual([
      ['Network', '2'],
      ['Compute', '2'],
    ]);
  });

  it('counts the issues passed in', () => {
    const d = buildNetworkDoc({
      doc,
      date: DATE,
      issues: [
        { severity: 'error', message: 'a', objectIds: [] },
        { severity: 'warn', message: 'b', objectIds: [] },
        { severity: 'warn', message: 'c', objectIds: [] },
        { severity: 'warn', message: 'd', objectIds: [] },
      ],
    });
    expect(d.sections[0]!.paragraphs?.[0]).toContain('1 error and 3 warnings to review.');
  });

  it('reports the health score and SPOFs worst first', () => {
    const h = find(built, 'Health and risks')!;
    expect(h.paragraphs?.[0]).toMatch(/score: \d+ out of 100/);
    const rows = tableOf(h).rows;
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.map((r) => r[0])).toContain('Core-SW');
    const n = rows.map((r) => Number(r[2]));
    expect([...n].sort((a, b) => b - a)).toEqual(n);
  });

  it('says so honestly when there are no single points of failure', () => {
    const { doc: two } = twoSiteDoc();
    const L = two.layers[0]!.id;
    const a = createDevice('switch', 0, 0, L, { name: 'A' });
    const b = createDevice('switch', 0, 0, L, { name: 'B' });
    two.devices = [a, b];
    two.links = [createLink(a.id, b.id, L)];
    const h = find(buildNetworkDoc({ doc: two, date: DATE }), 'Health and risks')!;
    expect(h.table).toBeUndefined();
    expect(h.intro).toContain('No single points of failure');
  });

  it('builds the inventory with human type labels, status default and numeric-aware sort', () => {
    const inv = find(built, 'Device inventory')!;
    // Three locations -> grouped, Branch first, HQ next (sorted), within HQ numeric by name.
    expect(inv.subsections?.map((s) => s.title)).toEqual(['Branch', 'HQ']);
    const hq = inv.subsections![1]!.table!;
    expect(hq.columns).toEqual([
      'Name',
      'Type',
      'Vendor',
      'Model',
      'Role',
      'Location',
      'IP address',
      'Status',
      'Serial',
      'Asset tag',
    ]);
    expect(hq.rows.map((r) => r[0])).toEqual(['Core-SW', 'Edge-R1', 'Srv-10']);
    expect(hq.rows[0]).toEqual([
      'Core-SW',
      'Switch',
      'Cisco',
      'C9300',
      'core',
      'HQ',
      '10.1.0.10',
      'maintenance',
      'SN123',
      'A-1',
    ]);
    expect(hq.rows[1]![7]).toBe('active');
  });

  it('sorts names numerically (Srv-2 before Srv-10) in a single-location inventory', () => {
    const d = realistic();
    d.devices.forEach((x) => (x.location = 'HQ'));
    const inv = find(buildNetworkDoc({ doc: d, date: DATE }), 'Device inventory')!;
    expect(inv.subsections).toBeUndefined();
    const names = tableOf(inv).rows.map((r) => r[0]);
    expect(names.indexOf('Srv-2')).toBeLessThan(names.indexOf('Srv-10'));
  });

  it('puts devices without a location in a trailing group', () => {
    const d = realistic();
    d.devices[0]!.location = undefined;
    const inv = find(buildNetworkDoc({ doc: d, date: DATE }), 'Device inventory')!;
    expect(inv.subsections?.at(-1)?.title).toBe('No location');
  });

  it('builds the IP plan with usage and a sorted address list', () => {
    const ip = find(built, 'IP plan')!;
    const t = tableOf(ip);
    expect(t.columns).toEqual([
      'Name',
      'CIDR',
      'Gateway',
      'VLAN',
      'Usable hosts',
      'Used',
      'Free',
      '% used',
    ]);
    // Sorted by network: 10.0.0.0/16 before 10.1.0.0/24.
    expect(t.rows.map((r) => r[1])).toEqual(['10.0.0.0/16', '10.1.0.0/24']);
    const servers = t.rows[1]!;
    expect(servers[3]).toBe('10 (Servers)');
    expect(servers[4]).toBe('254');
    // .1 (gateway and Edge-R1 share it), .5 (twice), .10 and .254 = 4 distinct.
    expect(servers[5]).toBe('4');
    expect(servers[6]).toBe('250');
  });

  it('lists addresses numerically, including per-interface IPs, most specific subnet first', () => {
    const ip = find(built, 'IP plan')!;
    const servers = ip.subsections!.find((s) => s.title.startsWith('Servers'))!;
    const rows = servers.table!.rows;
    expect(rows.map((r) => r[0])).toEqual([
      '10.1.0.1',
      '10.1.0.5',
      '10.1.0.5',
      '10.1.0.10',
      '10.1.0.254',
    ]);
    expect(rows.at(-1)).toEqual(['10.1.0.254', 'Core-SW', 'Gi0/1']);
    expect(rows.some((r) => r[1] === 'Srv-10' && r[2] === 'eth0')).toBe(true);
    // 10.0.9.9 is in the /16, not the /24.
    const big = ip.subsections!.find((s) => s.title.startsWith('Big'))!;
    expect(big.table!.rows).toEqual([['10.0.9.9', 'Srv-2', 'Management']]);
  });

  it('collects addresses that belong to no subnet', () => {
    const d = realistic();
    d.devices[3]!.managementIp = '192.168.5.5';
    d.devices[0]!.managementIp = 'not-an-ip';
    const ip = find(buildNetworkDoc({ doc: d, date: DATE }), 'IP plan')!;
    const out = ip.subsections!.find((s) => s.title === 'Outside any subnet')!;
    expect(out.table!.rows.map((r) => r[0])).toEqual(['192.168.5.5', 'not-an-ip']);
  });

  it('shows an IP plan with only the outside group when no subnets are declared', () => {
    const d = realistic();
    d.subnets = [];
    const ip = find(buildNetworkDoc({ doc: d, date: DATE }), 'IP plan')!;
    expect(ip.table).toBeUndefined();
    expect(ip.subsections?.map((s) => s.title)).toEqual(['Outside any subnet']);
  });

  it('lists VLANs by id with subnets and port and connection counts', () => {
    const rows = tableOf(find(built, 'VLANs')).rows;
    expect(rows).toEqual([
      ['10', 'Servers', 'Servers (10.1.0.0/24)', '1', '1'],
      ['20', 'Voice', '', '1', '0'],
    ]);
  });

  it('builds the connections table sorted by from-device then port', () => {
    const t = tableOf(find(built, 'Connections'));
    expect(t.columns[0]).toBe('From device');
    expect(t.rows.map((r) => r[0])).toEqual(['Core-SW', 'Edge-R1']);
    expect(t.rows[0]).toEqual([
      'Core-SW',
      'Gi0/1',
      'Srv-10',
      'eth0',
      '1G',
      'ethernet',
      'access',
      '10',
      'CK-77',
    ]);
    expect(t.rows[1]![3]).toBe('Gi0/2');
  });

  it('marks a missing endpoint device instead of crashing', () => {
    const d = realistic();
    d.links.push(createLink('ghost', d.devices[0]!.id, d.layers[0]!.id));
    const t = tableOf(find(buildNetworkDoc({ doc: d, date: DATE }), 'Connections'));
    expect(t.rows.some((r) => r[0] === '(missing device)')).toBe(true);
  });

  it('resolves each port to what it connects to, including patch cables', () => {
    const pm = find(built, 'Port map')!;
    const core = pm.subsections!.find((s) => s.title === 'Core-SW')!.table!;
    const gi1 = core.rows.find((r) => r[0] === 'Gi0/1')!;
    expect(gi1.slice(1, 4)).toEqual(['1G', '10', '10.1.0.254/24']);
    expect(gi1[4]).toContain('Srv-10 eth0');
    expect(gi1[4]).toContain('(patch cable)');
    const gi2 = core.rows.find((r) => r[0] === 'Gi0/2')!;
    expect(gi2[4]).toBe('Edge-R1');
    // Devices with no ports get no subsection.
    expect(pm.subsections!.map((s) => s.title)).toEqual(['Core-SW', 'Srv-10']);
  });

  it('caps the port map at 200 devices and says how many were omitted', () => {
    const d = createEmptyDocument(NOW);
    const L = d.layers[0]!.id;
    d.devices = Array.from({ length: 230 }, (_, i) =>
      createDevice('switch', 0, 0, L, {
        name: `sw-${i}`,
        interfaces: [createInterface('p1')],
      }),
    );
    const pm = find(buildNetworkDoc({ doc: d, date: DATE }), 'Port map')!;
    expect(pm.subsections).toHaveLength(200);
    expect(pm.paragraphs?.[0]).toBe(
      'Showing the first 200 of 230 devices with ports; 30 omitted.',
    );
  });

  it('lays out rack elevations top-down with power and weight', () => {
    const r = find(built, 'Racks')!.subsections![0]!;
    expect(r.title).toBe('Rack A');
    expect(r.table!.columns).toEqual(['U', 'Device', 'Face', 'Height (U)']);
    expect(r.table!.rows).toEqual([
      ['41-40', 'Core-SW', 'Front', '2'],
      ['10', 'Srv-10', 'Front', '1'],
    ]);
    expect(r.bullets).toEqual(['Power draw: 750 W of 3000 W maximum', 'Weight: 8 kg']);
    expect(r.intro).toContain('3 U in use');
  });

  it('notes an empty rack without printing a table', () => {
    const d = realistic();
    d.racks.push(createRack('Spare', 12));
    const spare = find(
      buildNetworkDoc({ doc: d, date: DATE }),
      'Racks',
    )!.subsections!.find((s) => s.title === 'Spare')!;
    expect(spare.table).toBeUndefined();
    expect(spare.paragraphs?.[0]).toMatch(/No devices/);
  });

  it('lists findings errors first, with object names', () => {
    const d = realistic();
    const issues = [
      { severity: 'info' as const, message: 'fyi', objectIds: [] },
      { severity: 'error' as const, message: 'broken', objectIds: [d.devices[1]!.id] },
      { severity: 'warn' as const, message: 'hmm', objectIds: [d.subnets[0]!.id] },
    ];
    const t = tableOf(
      find(buildNetworkDoc({ doc: d, date: DATE, issues }), 'Validation findings'),
    );
    expect(t.rows.map((r) => r[0])).toEqual(['Error', 'Warning', 'Note']);
    expect(t.rows[0]![2]).toBe('Core-SW');
    expect(t.rows[1]![2]).toBe('Servers');
  });

  it('computes validation itself when issues are omitted', () => {
    const d = realistic();
    d.devices[3]!.managementIp = '10.1.0.5'; // duplicate IP
    const f = find(buildNetworkDoc({ doc: d, date: DATE }), 'Validation findings')!;
    expect(tableOf(f).rows.some((r) => /10\.1\.0\.5/.test(r[1]!))).toBe(true);
  });

  it('says "No issues found." when there are none', () => {
    const f = find(
      buildNetworkDoc({ doc: realistic(), date: DATE, issues: [] }),
      'Validation findings',
    )!;
    expect(f.paragraphs).toEqual(['No issues found.']);
    expect(f.table).toBeUndefined();
  });

  it('includes declared rules only when there are some', () => {
    expect(find(built, 'Declared rules')).toBeUndefined();
    const { doc: two } = twoSiteDoc();
    const r = find(buildNetworkDoc({ doc: two, date: DATE }), 'Declared rules')!;
    expect(r.intro).toMatch(/of 1 rule met\.$/);
    expect(tableOf(r).columns).toEqual(['Rule', 'Status', 'Detail']);
    expect(tableOf(r).rows).toHaveLength(1);
  });

  it('includes the project notes, one paragraph per line', () => {
    expect(find(built, 'Document notes')!.paragraphs).toEqual([
      'Maintained by IT.',
      'Call the NOC first.',
    ]);
    const d = realistic();
    d.project.description = '  ';
    expect(
      find(buildNetworkDoc({ doc: d, date: DATE }), 'Document notes'),
    ).toBeUndefined();
  });

  it('never emits an empty table, and ids are unique slugs', () => {
    const all = flat(built.sections);
    for (const s of all) if (s.table) expect(s.table.rows.length).toBeGreaterThan(0);
    const ids = all.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it('de-duplicates ids with -2, -3', () => {
    const d = realistic();
    const L = d.layers[0]!.id;
    const mk = (n: string): Device =>
      createDevice('switch', 0, 0, L, { name: n, interfaces: [createInterface('p')] });
    d.devices = [mk('Core'), mk('Core'), mk('Core')];
    d.links = [];
    const ids = flat(
      find(buildNetworkDoc({ doc: d, date: DATE }), 'Port map')!.subsections!,
    ).map((s) => s.id);
    expect(ids).toEqual(['core', 'core-2', 'core-3']);
  });
});

describe('empty document', () => {
  it('is only a summary that says the design is empty', () => {
    const d = buildNetworkDoc({ doc: createEmptyDocument(NOW), date: DATE });
    expect(d.sections.map((s) => s.title)).toEqual(['Summary']);
    expect(d.sections[0]!.paragraphs?.[0]).toContain('empty');
    const md = networkDocToMarkdown(d);
    expect(md).not.toContain('## Contents');
    expect(md).not.toContain('|');
  });
});

describe('networkDocToMarkdown', () => {
  const md = networkDocToMarkdown(buildNetworkDoc({ doc: realistic(), date: DATE }));

  it('has headings, a contents list with anchors and a trailing newline', () => {
    expect(md.startsWith('# Network documentation: Acme Corp\n')).toBe(true);
    expect(md).toContain('## Contents');
    expect(md).toContain('- [Device inventory](#device-inventory)');
    expect(md).toContain('<a id="device-inventory"></a>');
    expect(md).toContain('\n## Device inventory\n');
    expect(md).toContain('\n### HQ\n');
    expect(md.endsWith('\n')).toBe(true);
    expect(md.endsWith('\n\n')).toBe(false);
  });

  it('renders pipe tables with a separator row', () => {
    expect(md).toContain('| Device category | Count |\n| --- | --- |\n| Network | 2 |');
  });

  it('escapes pipes, newlines, backticks, leading markers and markup in cells', () => {
    const d = realistic();
    d.devices[0]!.name = 'a|b `x`\nline2';
    d.devices[1]!.name = '# Heading';
    d.devices[2]!.name = '<script>alert(1)</script>';
    d.devices[3]!.name = '- item';
    d.project.description = '1. first\n> quote\n# h';
    const out = networkDocToMarkdown(buildNetworkDoc({ doc: d, date: DATE }));
    expect(out).toContain('a\\|b \\`x\\` line2');
    expect(out).toContain('| \\# Heading |');
    expect(out).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(out).not.toContain('<script');
    expect(out).toContain('| \\- item |');
    expect(out).toContain('\n1\\. first\n');
    expect(out).toContain('\n&gt; quote\n');
    expect(out).toContain('\n\\# h\n');
    // Every table row keeps the same number of unescaped pipes.
    for (const line of out
      .split('\n')
      .filter((l) => l.startsWith('| Core') || l.startsWith('| a'))) {
      expect(line.replace(/\\\|/g, '').split('|').length).toBeGreaterThan(2);
    }
  });

  it('cannot start a heading from a bare line', () => {
    const d = realistic();
    d.project.name = '# pwned';
    const out = networkDocToMarkdown(buildNetworkDoc({ doc: d, date: DATE }));
    expect(out).not.toMatch(/^# pwned/m);
  });
});

describe('networkDocToHtml', () => {
  it('counts link VLANs, and prints only filled columns without cutting short words', () => {
    const d = realistic();
    for (const x of d.devices) x.interfaces = [];
    d.links[0]!.vlan = '10,20';
    d.links[1]!.vlan = '10';
    d.links[1]!.name = undefined;
    d.devices[0]!.serial = 'X'.repeat(40);
    for (const x of d.devices) x.assetTag = undefined;
    const doc = buildNetworkDoc({ doc: d, date: DATE });
    expect(tableOf(find(doc, 'VLANs')).rows.map((r) => r.slice(-2))).toEqual([['0', '2'], ['0', '1']]);
    const out = networkDocToHtml(doc);
    expect(out).not.toContain('<th scope="col">Asset tag</th>');
    expect(out).toContain(`<td class="long">${'X'.repeat(40)}</td>`);
    expect(out).toContain('overflow-wrap:break-word');
    expect(out).toContain('size:landscape');
  });

  it('carries a policy that allows no script and no network', () => {
    const html = networkDocToHtml({ title: 't', subtitle: 's', sections: [] });
    const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)![1]!;
    expect(csp).toContain("default-src 'none'");
    expect(csp).not.toMatch(/script-src|https?:|\*/);
  });

  const built = buildNetworkDoc({ doc: realistic(), date: DATE });
  const html = networkDocToHtml(built);

  it('is a complete standalone document', () => {
    expect(html.startsWith('<!doctype html>\n<html lang="en">')).toBe(true);
    expect(html).toContain('<meta charset="utf-8">');
    expect(html).toContain('name="viewport"');
    expect(html).toContain('<title>Network documentation: Acme Corp</title>');
    expect(html).toContain('prefers-color-scheme:dark');
    expect(html).toContain('@media print');
    expect(html).toContain('@page');
    expect(html).toContain('break-inside:avoid');
    expect(html).toContain('<nav aria-label="Contents">');
    expect(html).toContain('<a href="#device-inventory">');
    expect(html).toContain('<section id="ip-plan" class="top wide">');
  });

  it('has no script and no external reference at all', () => {
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toContain('http://');
    expect(html).not.toContain('https://');
    expect(html).not.toMatch(/\b(src|href)="(?!#)/);
    expect(html).not.toContain('url(');
  });

  it('escapes every user string', () => {
    const d = realistic();
    const evil = '<img src=x onerror=alert(1)>';
    d.devices[0]!.name = evil;
    d.devices[1]!.vendor = '"><script>x</script>';
    d.project.name = evil;
    d.subnets[0]!.name = evil;
    const out = networkDocToHtml(buildNetworkDoc({ doc: d, date: DATE }));
    expect(out).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(out).not.toContain(evil);
    expect(out).not.toMatch(/<script/i);
    expect(out).not.toContain('<img');
    // xmlns would be the only legitimate http:// source; none of our markup uses one.
    expect(out).not.toContain('http://');
    expect(out).not.toContain('https://');
  });

  it('embeds a safe diagram once, after the summary, unescaped', () => {
    const svg = '<svg viewBox="0 0 10 10"><rect width="5" height="5"/></svg>';
    const out = networkDocToHtml(built, { diagramSvg: svg });
    expect(out.split(svg).length - 1).toBe(1);
    expect(out.indexOf('<figure')).toBeGreaterThan(out.indexOf('id="summary"'));
    expect(out.indexOf('<figure')).toBeLessThan(out.indexOf('id="health-and-risks"'));
    expect(networkDocToHtml(built)).not.toContain('<figure');
  });

  it('refuses a malicious diagram without crashing', () => {
    const bad = [
      '<svg><script>alert(1)</script></svg>',
      '<svg><a href="javascript:alert(1)"><rect/></a></svg>',
      '<svg><rect onclick="alert(1)"/></svg>',
      '<svg><image href="https://evil.example/x.png"/></svg>',
      '<svg><rect fill="url(http://evil.example/p)"/></svg>',
      '<svg><foo/><iframe src="x"></iframe></svg>',
    ];
    for (const svg of bad) {
      expect(isSafeDiagramSvg(svg)).toBe(false);
      const out = networkDocToHtml(built, { diagramSvg: svg });
      expect(out).not.toContain('<figure');
      expect(out).not.toContain(svg);
    }
    expect(isSafeDiagramSvg('<svg><rect id="r1" data-id="x"/></svg>')).toBe(true);
  });
});

describe('determinism and scale', () => {
  it('produces byte-identical output for the same input', () => {
    const run = () => {
      const b = buildNetworkDoc({ doc: realistic(), date: DATE });
      return [JSON.stringify(b), networkDocToMarkdown(b), networkDocToHtml(b)];
    };
    // realistic() mints fresh nanoids, so compare builds of the SAME document object.
    const doc = realistic();
    const a = buildNetworkDoc({ doc, date: DATE });
    const b = buildNetworkDoc({ doc, date: DATE });
    expect(a).toEqual(b);
    expect(networkDocToMarkdown(a)).toBe(networkDocToMarkdown(b));
    expect(networkDocToHtml(a)).toBe(networkDocToHtml(b));
    expect(run()[0]).toBeTypeOf('string');
  });

  it('builds both outputs for 2,000 devices and 4,000 links without blowing up', () => {
    const d = createEmptyDocument(NOW);
    const L = d.layers[0]!.id;
    d.subnets = [createSubnet('10.0.0.0/16', { name: 'All' })];
    d.devices = Array.from({ length: 2000 }, (_, i) =>
      createDevice(i % 10 === 0 ? 'switch' : 'server', 0, 0, L, {
        name: `dev-${i}`,
        location: `Site ${i % 4}`,
        managementIp: `10.0.${Math.floor(i / 250)}.${(i % 250) + 1}`,
        interfaces: [
          createInterface('p1', {
            ip: `10.0.${8 + Math.floor(i / 250)}.${(i % 250) + 1}`,
          }),
        ],
      }),
    );
    d.links = Array.from({ length: 4000 }, (_, i) =>
      createLink(d.devices[i % 2000]!.id, d.devices[(i * 7 + 1) % 2000]!.id, L),
    );
    const issues = [{ severity: 'warn' as const, message: 'x', objectIds: [] }];
    const t0 = performance.now();
    const built = buildNetworkDoc({ doc: d, date: DATE, issues });
    const md = networkDocToMarkdown(built);
    const html = networkDocToHtml(built);
    const ms = performance.now() - t0;
    expect(md.length).toBeGreaterThan(1000);
    expect(html.length).toBeGreaterThan(1000);
    // A guard against quadratic work, not a benchmark: this takes ~100 ms on a laptop
    // and ~300 ms on a shared CI runner, where a tight limit is a coin toss.
    expect(ms).toBeLessThan(2000);
  });
});

describe('isSafeDiagramSvg with the real exporter output', () => {
  const { doc } = twoSiteDoc();
  const scene = { devices: doc.devices, links: doc.links, objects: doc.objects, projectName: 'T' };

  it('accepts every projection and style (xmlns is a namespace, not a reference)', () => {
    for (const projection of ['flat', 'iso', 'blueprint'] as const) {
      for (const modern of [false, true]) {
        const svg = buildDiagramSvg(scene, { background: null, projection, modern, includeLabels: true });
        expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
        expect(isSafeDiagramSvg(svg)).toBe(true);
      }
    }
  });

  it('accepts namespace declarations and embedded data: images', () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><image href="data:image/png;base64,AAAA"/><use xlink:href="#a"/></svg>';
    expect(isSafeDiagramSvg(svg)).toBe(true);
  });

  it('embeds the checked tree, so markup hidden in a comment or CDATA never reaches the page', () => {
    const built = buildNetworkDoc({ doc, date: '2026-01-01' });
    const hidden = [
      '<svg xmlns="http://www.w3.org/2000/svg"><!--><img src=x onerror=alert(1)>--><rect/></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><text><![CDATA[<img src=x onerror=alert(1)>]]></text></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><?pi <img src=x onerror=alert(1)>?><rect/></svg>',
    ];
    for (const svg of hidden) {
      const out = networkDocToHtml(built, { diagramSvg: svg });
      expect(out).not.toContain('<img');
      expect(out).not.toContain('<!--');
      expect(out).not.toContain('CDATA');
    }
    // The CDATA text survives as ordinary escaped text.
    expect(safeDiagramSvg(hidden[1]!)).toContain('&lt;img');
  });

  it('refuses script URLs split by whitespace or entities, animation, and HTML elements', () => {
    const bad = [
      '<svg><a href="java&#9;script:alert(1)"><rect/></a></svg>',
      '<svg><a href=" java\nscript:alert(1)"><rect/></a></svg>',
      '<svg><a href="#x"><set attributeName="href" to="javascript:alert(1)"/></a></svg>',
      '<svg><animate attributeName="href" values="javascript:alert(1)"/></svg>',
      '<svg><meta http-equiv="refresh" content="0;url=https://evil.example"/></svg>',
      '<svg><img src="x"/></svg>',
    ];
    for (const svg of bad) expect(safeDiagramSvg(svg)).toBeNull();
  });

  it('writes the real exporter output back out intact', () => {
    const svg = buildDiagramSvg(scene, { background: null, projection: 'flat', modern: true, includeLabels: true });
    const out = safeDiagramSvg(svg)!;
    expect(out.startsWith('<svg')).toBe(true);
    const count = (src: string, tag: string) => src.split(`<${tag}`).length - 1;
    for (const tag of ['g', 'path', 'rect', 'text']) expect(count(out, tag)).toBe(count(svg, tag));
  });

  it('does not mistake label text for a reference, but still refuses real ones', () => {
    expect(isSafeDiagramSvg('<svg xmlns="http://www.w3.org/2000/svg"><text>see href=https://x.example</text></svg>')).toBe(true);
    expect(isSafeDiagramSvg('<svg xmlns:xlink="http://www.w3.org/1999/xlink"><image xlink:href="https://evil.example/x.png"/></svg>')).toBe(false);
    expect(isSafeDiagramSvg('<svg><style>@import "https://evil.example/a.css";</style></svg>')).toBe(false);
    expect(isSafeDiagramSvg('<svg><rect style="fill:url(//evil.example/p)"/></svg>')).toBe(false);
    expect(isSafeDiagramSvg('<svg><foreignObject/></svg>')).toBe(false);
    expect(isSafeDiagramSvg('<svg><rect')).toBe(false);
  });

  it('the documentation HTML for the fixture inlines the svg with no external references', () => {
    const svg = buildDiagramSvg(scene, { background: null, includeLabels: true });
    const html = networkDocToHtml(buildNetworkDoc({ doc, date: DATE }), { diagramSvg: svg });
    expect(html).toContain('<svg');
    for (const bad of ['src="http', 'href="http', 'url(http']) expect(html).not.toContain(bad);
  });
});
