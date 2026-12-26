import { describe, it, expect } from 'vitest';
import { buildSvg, escapeXml } from './buildSvg';
import { csvCell, exportInventoryCsv, exportLinksCsv } from './csvExport';
import { createDevice, createLink, createShapeObject, createTextObject } from '@/model/schema';
import type { CanvasObject } from '@/model/types';

const L = 'layer';
/** Arrowheads drawn. */
const tips = (svg: string) => (/data-arrow="" d="([^"]*)"/.exec(svg)?.[1] ?? '').split('Z').length - 1;

describe('buildSvg on dark paper', () => {
  const a = createDevice('router', 0, 0, L, { name: 'R1' });
  const b = createDevice('switch', 200, 0, L, { name: 'SW1' });
  const note = (color?: string) =>
    ({
      ...createTextObject(10, 200, L, { blocks: [{ kind: 'paragraph', spans: [{ text: 'By the door' }] }] }),
      ...(color ? { color } : {}),
    }) as CanvasObject;
  const draw = (background: string | null, projection: 'flat' | 'iso', color?: string) =>
    buildSvg([a, b], [createLink(a.id, b.id, L)], { background, projection, includeLabels: true, objects: [note(color)] });

  it.each(['flat', 'iso'] as const)('names, notes and cables turn pale, in %s', (projection) => {
    const dark = draw('#0b0e14', projection);
    expect(dark).not.toContain('#1c2733');
    expect(dark).not.toContain('#4a5a72');
    expect(dark.match(/fill="#e8eef6"/g)).toHaveLength(3);
    for (const light of ['#ffffff', null]) expect(draw(light, projection)).not.toContain('#e8eef6');
  });

  it('leaves a colour somebody chose for a note', () => {
    expect(draw('#0b0e14', 'flat', '#dc2626')).toContain('fill="#dc2626"');
  });
});

describe('buildSvg — link direction arrows (W1b, canvas parity)', () => {
  it('defaults a link to an end arrow', () => {
    const a = createDevice('router', 0, 0, L, { name: 'R1' });
    const b = createDevice('switch', 200, 0, L, { name: 'SW1' });
    const link = createLink(a.id, b.id, L); // no arrow field → canvas default 'end'
    const svg = buildSvg([a, b], [link], { background: '#fff', includeLabels: true });
    expect(tips(svg)).toBe(1);
    expect(svg).not.toContain('var(--'); // literals: an exported file has no theme
  });

  it("arrow: 'both' draws both ends", () => {
    const a = createDevice('router', 0, 0, L);
    const b = createDevice('switch', 200, 0, L);
    const link = createLink(a.id, b.id, L, { arrow: 'both' });
    const svg = buildSvg([a, b], [link], { background: '#fff', includeLabels: true });
    expect(tips(svg)).toBe(2);
  });

  it("arrow: 'none' draws none", () => {
    const a = createDevice('router', 0, 0, L);
    const b = createDevice('switch', 200, 0, L);
    const link = createLink(a.id, b.id, L, { arrow: 'none' });
    const svg = buildSvg([a, b], [link], { background: '#fff', includeLabels: true });
    expect(tips(svg)).toBe(0);
  });

  it('iso export carries arrows too (separate builder path)', () => {
    const a = createDevice('router', 0, 0, L);
    const b = createDevice('switch', 200, 0, L);
    const link = createLink(a.id, b.id, L);
    const svg = buildSvg([a, b], [link], {
      background: '#fff',
      includeLabels: true,
      projection: 'iso',
    });
    expect(tips(svg)).toBe(1);
  });
});

describe('buildSvg — connectors + annotation cards', () => {
  it('applies manual link color and width in the export', () => {
    const a = createDevice('router', 0, 0, L, { name: 'R1' });
    const b = createDevice('switch', 200, 0, L, { name: 'SW1' });
    const link = createLink(a.id, b.id, L, { color: '#ff0000', width: 4 });
    const svg = buildSvg([a, b], [link], { background: '#fff', includeLabels: true });
    expect(svg).toContain('stroke="#ff0000"');
    expect(svg).toContain('stroke-width="4"');
  });

  it('uses the manual link.width for stroke-width', () => {
    const a = createDevice('router', 0, 0, L);
    const b = createDevice('switch', 200, 0, L);
    const link = createLink(a.id, b.id, L, { width: 5 });
    const svg = buildSvg([a, b], [link], { background: '#fff', includeLabels: true });
    expect(svg).toContain('stroke-width="5"');
  });

  it('tints a critical (bridge) link amber when a health report is passed', () => {
    const a = createDevice('router', 0, 0, L);
    const b = createDevice('switch', 200, 0, L);
    const link = createLink(a.id, b.id, L);
    const pair = [a.id, b.id].sort().join('|');
    const health = { criticalLinkPairs: [pair], conflictLinkIds: [] };
    const tinted = buildSvg([a, b], [link], { background: '#fff', includeLabels: true, health });
    expect(tinted).toContain('#d97706'); // amber
    const plain = buildSvg([a, b], [link], { background: '#fff', includeLabels: true, health: null });
    expect(plain).not.toContain('#d97706');
  });

  it('renders a stacked annotation card and escapes heading/subheading', () => {
    const card = createTextObject(10, 10, L, {
      blocks: [
        { kind: 'heading', spans: [{ text: '<b>Core</b>' }] },
        { kind: 'subheading', spans: [{ text: 'site A' }] },
        { kind: 'paragraph', spans: [{ text: 'rack 1' }] },
      ],
    }) as CanvasObject;
    const svg = buildSvg([], [], { background: '#fff', includeLabels: true, objects: [card] });
    expect(svg).toContain('&lt;b&gt;Core&lt;/b&gt;'); // escaped, not raw markup
    expect(svg).not.toContain('<b>Core</b>');
    expect(svg).toContain('site A');
    expect(svg).toContain('rack 1');
    expect(svg).toContain('font-weight="700"'); // heading styled bold
  });

  it('modern theme adds soft shadows + dot grid; plain export stays unchanged', () => {
    const a = createDevice('switch', 0, 0, L, { name: 'SW1' });
    const zone = createShapeObject(0, 0, 200, 150, L, { label: 'Zone A' }) as CanvasObject;
    const plain = buildSvg([a], [], { background: '#fff', includeLabels: true, objects: [zone] });
    expect(plain).not.toContain('nexmap-dots');
    expect(plain).not.toContain('nexmap-shadow');
    const modern = buildSvg([a], [], { background: '#fff', includeLabels: true, objects: [zone], modern: true });
    expect(modern).toContain('nexmap-dots'); // dot-grid background
    expect(modern).toContain('url(#nexmap-shadow)'); // device card shadow
    expect(modern).toContain('rx="18"'); // rounded zone
    // iso modern also carries the grid
    const isoModern = buildSvg([a], [], { projection: 'iso', background: '#fff', includeLabels: true, objects: [zone], modern: true });
    expect(isoModern).toContain('nexmap-dots');
  });

  it('renders link endpoint interface labels (canvas/export parity)', () => {
    const a = createDevice('switch', 0, 0, L, { name: 'SW1' });
    const b = createDevice('server', 300, 0, L, { name: 'SRV1' });
    const link = createLink(a.id, b.id, L, { sourceInterface: 'Gbe04', targetInterface: 'Gbe02' });
    const flat = buildSvg([a, b], [link], { background: '#fff', includeLabels: true });
    expect(flat).toContain('>Gbe04<');
    expect(flat).toContain('>Gbe02<');
    // present in iso export too
    const iso = buildSvg([a, b], [link], { projection: 'iso', background: '#fff', includeLabels: true });
    expect(iso).toContain('>Gbe04<');
    expect(iso).toContain('>Gbe02<');
  });

  it('draws a dotted leader from an anchored callout to its target device', () => {
    const dev = createDevice('switch', 400, 100, L, { name: 'SW1' });
    const callout = createTextObject(0, 100, L, {
      width: 160,
      height: 40,
      blocks: [{ kind: 'paragraph', spans: [{ text: 'core' }] }],
      anchor: { type: 'device', id: dev.id },
      leader: { color: '#ef4444', dash: 'dotted', width: 2 },
    }) as CanvasObject;
    const svg = buildSvg([dev], [], { background: '#fff', includeLabels: true, objects: [callout] });
    expect(svg).toContain(`data-leader-for="${callout.id}"`);
    expect(svg).toContain('stroke="#ef4444"');
    expect(svg).toContain('stroke-dasharray='); // dotted
    // Endpoint sanity: leader leaves the callout's right edge (x≈160) toward the device.
    const line = svg.match(/<line data-leader-for="[^"]+"[^/]*\/>/)![0];
    const x1 = Number(line.match(/x1="([\d.]+)"/)![1]);
    expect(x1).toBeCloseTo(160, 1);
  });

  it('draws the leader in ISO export too (projected by the iso matrix group, W5)', () => {
    const dev = createDevice('switch', 400, 100, L, { name: 'SW1' });
    const callout = createTextObject(0, 100, L, {
      width: 160,
      height: 40,
      blocks: [{ kind: 'paragraph', spans: [{ text: 'core' }] }],
      anchor: { type: 'device', id: dev.id },
    }) as CanvasObject;
    const svg = buildSvg([dev], [], {
      projection: 'iso',
      background: '#fff',
      includeLabels: true,
      objects: [callout],
    });
    expect(svg).toContain(`data-leader-for="${callout.id}"`);
  });

  it('omits the leader when the anchor target is missing (lazy resolution)', () => {
    const callout = createTextObject(0, 0, L, {
      blocks: [{ kind: 'paragraph', spans: [{ text: 'orphan' }] }],
      anchor: { type: 'device', id: 'gone' },
    }) as CanvasObject;
    const svg = buildSvg([], [], { background: '#fff', includeLabels: true, objects: [callout] });
    expect(svg).not.toContain('data-leader-for'); // box still renders, leader does not
    expect(svg).toContain('orphan');
  });
});

describe('buildSvg — device artwork', () => {
  const uri = 'data:image/webp;base64,AAAA';
  const sprites = new Map([['router', uri]] as const);
  const scale = (s: string) => Number(/href="#dev-router"[^>]*scale\(([\d.]+)\)/.exec(s)?.[1]);

  it('embeds each render once, however many devices use it', () => {
    const many = [0, 200, 400].map((x) => createDevice('router', x, 0, L));
    const svg = buildSvg(many, [], { background: '#fff', includeLabels: true, sprites });
    expect(svg.split(uri)).toHaveLength(2);
    expect(svg.match(/href="#dev-router"/g)).toHaveLength(3);
  });

  it('scales the artwork by device.iconScale', () => {
    const opts = { background: '#fff', includeLabels: false, sprites };
    const base = buildSvg([createDevice('router', 0, 0, L)], [], opts);
    const big = buildSvg([createDevice('router', 0, 0, L, { iconScale: 2 })], [], opts);
    expect(scale(big)).toBeCloseTo(scale(base) * 2, 1);
  });

  it('draws a lettered tile when the artwork is not loaded, in both projections', () => {
    for (const projection of ['flat', 'iso'] as const) {
      const svg = buildSvg([createDevice('router', 0, 0, L)], [], { background: null, includeLabels: false, projection });
      expect(svg).toContain('>R</text>');
      expect(svg).not.toContain('<image');
    }
  });
});

describe('buildSvg', () => {
  it('emits a sized SVG with devices and links', () => {
    const a = createDevice('router', 0, 0, L, { name: 'R1' });
    const b = createDevice('switch', 200, 0, L, { name: 'SW1' });
    const link = createLink(a.id, b.id, L);
    const svg = buildSvg([a, b], [link], { background: '#fff', includeLabels: true });
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('<path');
    expect(svg).toContain(`data-id="${a.id}"`); // IDs preserved for round-trip
    expect(svg).toContain('R1');
    expect(svg).toContain('stroke-linecap="round"');
  });

  it('omits labels when includeLabels is false', () => {
    const a = createDevice('router', 0, 0, L, { name: 'SecretName' });
    const svg = buildSvg([a], [], { background: null, includeLabels: false });
    expect(svg).not.toContain('SecretName');
  });

  it('carries no script or external reference by construction', () => {
    const a = createDevice('router', 0, 0, L, { name: '<script>alert(1)</script>' });
    const svg = buildSvg([a], [], { background: '#fff', includeLabels: true });
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;script&gt;'); // escaped
    expect(svg).not.toMatch(/href|xlink/);
  });

  it('escapeXml handles all entities', () => {
    expect(escapeXml(`<a href="x">&'`)).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&apos;');
  });

  it('renders an isometric projection when requested (Phase 9.6)', () => {
    const a = createDevice('router', 0, 0, L, { name: 'R1' });
    const b = createDevice('switch', 200, 0, L, { name: 'SW1' });
    const link = createLink(a.id, b.id, L);
    const flat = buildSvg([a, b], [link], { background: '#fff', includeLabels: true });
    const isoSvg = buildSvg([a, b], [link], {
      background: '#fff',
      includeLabels: true,
      projection: 'iso',
    });
    expect(isoSvg.startsWith('<svg')).toBe(true);
    // Floor layer is sheared by the iso matrix; devices stand upright on it.
    expect(isoSvg).toContain('matrix(');
    expect(isoSvg).toContain('R1'); // labels still present
    // The iso projection changes geometry, so the output differs from flat.
    expect(isoSvg).not.toBe(flat);
  });
});

describe('csvCell — formula-injection guard', () => {
  it('neutralizes formula triggers', () => {
    expect(csvCell('=cmd()')).toBe("'=cmd()");
    expect(csvCell('+1')).toBe("'+1");
    expect(csvCell('-1')).toBe("'-1");
    expect(csvCell('@x')).toBe("'@x");
  });
  it('quotes cells with commas/quotes/newlines', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
  });
  it('leaves plain values alone', () => {
    expect(csvCell('Router')).toBe('Router');
    expect(csvCell(undefined)).toBe('');
  });
});

describe('CSV export', () => {
  it('exports inventory with header + rows', () => {
    const a = createDevice('router', 0, 0, L, {
      name: 'R1',
      managementIp: '10.0.0.1/24',
      vendor: 'Acme',
    });
    const csv = exportInventoryCsv([a]);
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe('name,type,vendor,model,role,location,management_ip,notes');
    expect(lines[1]).toContain('R1');
    expect(lines[1]).toContain('10.0.0.1/24'); // entered prefix preserved
    expect(lines[1]).toContain('Acme');
  });

  it('exports links by device name', () => {
    const a = createDevice('router', 0, 0, L, { name: 'R1' });
    const b = createDevice('switch', 0, 0, L, { name: 'SW1' });
    const link = createLink(a.id, b.id, L, { bandwidth: '1G' });
    const csv = exportLinksCsv([link], [a, b]);
    expect(csv.split('\r\n')[1]).toContain('R1');
    expect(csv).toContain('SW1');
    expect(csv).toContain('1G');
  });

  it('neutralizes a malicious device name on export', () => {
    const evil = createDevice('router', 0, 0, L, { name: '=HYPERLINK("http://evil")' });
    const csv = exportInventoryCsv([evil]);
    expect(csv).toContain("'=HYPERLINK");
  });
});

describe('buildSvg — what each connection is', () => {
  const fw = createDevice('firewall', 0, 0, L, { name: 'FW' });
  const sw = createDevice('switch', 0, 400, L, { name: 'SW' });
  const vlans = [
    { id: 'v1', vlanId: 10, name: 'Users & <guests>' },
    { id: 'v2', vlanId: 20, name: 'Voice' },
  ];
  const trunk = createLink(fw.id, sw.id, L, { name: 'Inside', bandwidth: '10G', vlan: '10,20', splitVlans: true });

  it.each(['flat', 'iso', 'blueprint'] as const)('prints a labelled line per VLAN: %s', (projection) => {
    const svg = buildSvg([fw, sw], [trunk], { background: '#fff', includeLabels: true, projection, vlans });
    expect(svg.match(/data-strand="\d+"/g)).toEqual(['data-strand="10"', 'data-strand="20"']);
    for (const t of ['VLAN 10 Users &amp; &lt;guests&gt;', 'VLAN 20 Voice', 'Inside', '10G']) expect(svg).toContain(`>${t}</text>`);
  });

  it('keeps parallel connections apart', () => {
    const links = ['Data', 'Voice', 'Guest'].map((name) => createLink(fw.id, sw.id, L, { name }));
    const svg = buildSvg([fw, sw], links, { background: '#fff', includeLabels: true });
    const lines = [...svg.matchAll(/data-strand="" d="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(lines).size).toBe(3);
  });

  it('the page is big enough for the labels', () => {
    const long = createLink(fw.id, sw.id, L, { name: 'A connection with quite a long name' });
    const svg = buildSvg([fw, sw], [long], { background: '#fff', includeLabels: true, padding: 0 });
    const [x, , w] = /viewBox="([^"]+)"/.exec(svg)![1]!.split(' ').map(Number) as [number, number, number];
    const box = /data-link-label[^>]*><rect x="([-\d.]+)" y="[-\d.]+" width="([\d.]+)"/.exec(svg)!;
    expect(Number(box[1])).toBeGreaterThanOrEqual(x - 0.01);
    expect(Number(box[1]) + Number(box[2])).toBeLessThanOrEqual(x + w + 0.01);
  });

  it('leaves labels out when asked', () => {
    const svg = buildSvg([fw, sw], [trunk], { background: '#fff', includeLabels: false, vlans });
    expect(svg).not.toContain('Inside');
  });
});
