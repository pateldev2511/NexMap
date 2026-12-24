import { describe, it, expect } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { FakeVisio, officeDrawing } from './__fixtures__/vsdx';
import { decodeXmlText, parseXml, XmlError } from './miniXml';
import { planVisio, readVisio, typeFromMaster, type VisioFile, type VisioOptions } from './visioImport';
import { openZip, ZipError } from './zipRead';

const plan = (f: VisioFile, o: Partial<VisioOptions> = {}) =>
  planVisio(f, {
    pages: new Set(f.pages.map((p) => p.id)),
    stencils: {},
    notes: true,
    layerId: 'L',
    origin: { x: 80, y: 80 },
    ...o,
  });
const devices = (f: VisioFile, page = 0) => f.pages[page]!.shapes.filter((s) => s.kind === 'device');

describe('reading a drawing', () => {
  const file = readVisio(officeDrawing());

  it('pages, in order, background ones marked', () => {
    expect(file.pages.map((p) => [p.name, p.background])).toEqual([
      ['Head office', false],
      ['Branch', false],
      ['Frame', true],
    ]);
    expect(file.warnings).toEqual([]);
  });

  it('shapes: type from the stencil, name from the text, details from the shape data', () => {
    const [router, sw, server] = devices(file);
    expect(router).toMatchObject({ type: 'router', name: 'edge-rtr1', more: '', data: { managementIp: '10.0.0.1' } });
    expect(sw).toMatchObject({ type: 'switch', name: 'core-sw1', master: 'Workgroup switch' });
    expect(server).toMatchObject({
      type: 'server',
      name: 'www1',
      data: { managementIp: '10.0.0.80', vendor: 'Dell', serial: 'ABC123' },
    });
  });

  it('size comes from the stencil when the shape does not say, and y points down', () => {
    const [router, sw] = devices(file);
    expect(router).toMatchObject({ x: 4, y: 2.5, w: 0.8, h: 0.6 });
    expect(sw!.y).toBeGreaterThan(router!.y);
  });

  it('a frame around devices is a zone, loose text a note, decoration nothing', () => {
    const other = file.pages[0]!.shapes.filter((s) => s.kind !== 'device');
    expect(other.map((s) => [s.kind, s.name])).toEqual([
      ['note', 'Drawn by Sam'],
      ['zone', 'Server room'],
    ]);
    expect(file.pages[0]!.ignored).toBe(1);
  });

  it('connectors become links within their own page', () => {
    expect(file.pages[0]!.links).toEqual([
      { a: '1', b: '2', text: 'Gi0/1', loose: false },
      { a: '2', b: '3', text: '', loose: false },
    ]);
    expect(file.pages[1]!.links).toHaveLength(1);
  });
});

describe('shapes in the wild', () => {
  const read = (shapes: string, connects = '', v = new FakeVisio()) => readVisio(v.build([{ name: 'P', shapes, connects }]));

  it('a connector glued to a part inside a stencil shape links the whole shape', () => {
    const v = new FakeVisio();
    const w = v.wire(9, 11, 2);
    const f = read(
      v.shape({ id: 1, master: 'Router', x: 1, y: 1, text: 'r1', inner: v.shape({ id: 10, inner: v.shape({ id: 11 }) }) }) +
        v.shape({ id: 2, master: 'Switch', x: 4, y: 1, text: 's1' }) +
        w.shape,
      w.connects,
      v,
    );
    expect(f.pages[0]!.links).toMatchObject([{ a: '1', b: '2' }]);
    expect(devices(f)).toHaveLength(2);
  });

  it('a plain group is opened up, with positions in page space', () => {
    const v = new FakeVisio();
    const f = read(
      v.shape({
        id: 5, x: 5, y: 5, w: 4, h: 2,
        inner: v.shape({ id: 6, master: 'Router', x: 1, y: 1, text: 'a' }) + v.shape({ id: 7, master: 'Switch', x: 3, y: 1, text: 'b' }),
      }),
      '',
      v,
    );
    // Group's lower-left corner is (3, 4).
    expect(devices(f).map((d) => [d.name, d.x, d.y])).toEqual([['a', 4, 3.5], ['b', 6, 3.5]]);
  });

  it('a plain box with a connector on it is a device; its text decides the type', () => {
    const v = new FakeVisio();
    const w = v.wire(3, 1, 2);
    const f = read(
      v.shape({ id: 1, x: 1, y: 1, text: 'Core switch' }) + v.shape({ id: 2, master: 'Rectangle', x: 3, y: 1, text: 'Billing' }) + w.shape,
      w.connects,
      v,
    );
    expect(devices(f).map((d) => [d.name, d.type, d.known])).toEqual([['Core switch', 'switch', false], ['Billing', 'generic', false]]);
  });

  it('an unglued line links what it touches, and one that touches nothing is counted', () => {
    const v = new FakeVisio();
    const f = read(
      v.shape({ id: 1, master: 'Router', x: 1, y: 1, text: 'a' }) +
        v.shape({ id: 2, master: 'Switch', x: 4, y: 1, text: 'b' }) +
        v.shape({ id: 3, line: [1.3, 1, 3.7, 1] }) +
        v.shape({ id: 4, master: 'Dynamic connector', line: [1.3, 1, 9, 9] }),
      '',
      v,
    );
    expect(f.pages[0]!.links).toEqual([{ a: '1', b: '2', text: '', loose: true }]);
    expect(f.pages[0]!.dangling).toBe(1);
  });

  it('text with fields in the middle keeps its words in order', () => {
    const v = new FakeVisio();
    const f = read(v.shape({ id: 1, master: 'Router', x: 1, y: 1, text: "rtr-<fld IX='0'>07</fld><cp IX='1'/>-east" }), '', v);
    expect(devices(f)[0]!.name).toBe('rtr-07-east');
  });

  it('an "Ethernet" bus with handles becomes a node linked to each device', () => {
    const v = new FakeVisio();
    const f = read(
      v.shape({ id: 1, master: 'Ethernet', x: 4, y: 3, line: [1, 3, 7, 3], text: 'LAN' }) +
        v.shape({ id: 2, master: 'PC', x: 2, y: 1, text: 'pc1' }) +
        v.shape({ id: 3, master: 'PC', x: 6, y: 1, text: 'pc2' }),
      [2, 3].map((t) => `<Connect FromSheet='1' FromCell='Controls.Row_${t}' ToSheet='${t}' ToCell='Connections.X1'/>`).join(''),
      v,
    );
    expect(devices(f).map((d) => d.name)).toEqual(['LAN', 'pc1', 'pc2']);
    expect(f.pages[0]!.links).toHaveLength(2);
  });

  it.each([
    ['Router', 'router'],
    ['Workgroup switch', 'switch'],
    ['Wireless access point', 'access-point'],
    ['Smart phone', 'mobile'],
    ['Telephone', 'ip-phone'],
    ['ASA 5500', 'firewall'],
    ['Patch panel', 'patch-panel'],
    ['Database server', 'server'],
    ['Nexus 7000', 'switch'],
    ['Rectangle', undefined],
    ['Process', undefined],
  ])('stencil %s → %s', (name, type) => expect(typeFromMaster(name)).toBe(type));
});

describe('placing it on the canvas', () => {
  const file = readVisio(officeDrawing());

  it('keeps the arrangement and leaves room between icons', () => {
    const p = plan(file, { pages: new Set(['0']) });
    expect(p.devices.map((d) => [d.type, d.name])).toEqual([['router', 'edge-rtr1'], ['switch', 'core-sw1'], ['server', 'www1']]);
    const [r, s, w] = p.devices;
    expect(r!.x).toBe(s!.x);
    expect(s!.y - r!.y).toBeGreaterThanOrEqual(110);
    expect(w!.x).toBeLessThan(s!.x);
    for (const d of p.devices) expect(d.x).toBeGreaterThanOrEqual(80);
    expect(p.links.map((l) => l.name)).toEqual(['Gi0/1', undefined]);
    expect(p.objects.map((o) => o.kind).sort()).toEqual(['shape', 'text']);
  });

  it('puts pages side by side under their names, linking only within a page', () => {
    const p = plan(file, { pages: new Set(['0', '1']) });
    const office = Math.max(...p.devices.slice(0, 3).map((d) => d.x));
    expect(Math.min(...p.devices.slice(3).map((d) => d.x))).toBeGreaterThan(office);
    const names = new Map(p.devices.map((d) => [d.id, d.name]));
    expect(p.links.map((l) => `${names.get(l.sourceId)}>${names.get(l.targetId)}`)).toEqual([
      'edge-rtr1>core-sw1',
      'core-sw1>www1',
      'br-fw1>Reception',
    ]);
  });

  it('stencils can be retyped or left out, and notes too', () => {
    const p = plan(file, { pages: new Set(['0']), notes: false, stencils: { 'Web server': 'skip', 'Workgroup switch': 'router' } });
    expect(p.devices.map((d) => d.type)).toEqual(['router', 'router']);
    expect(p.links).toHaveLength(1);
    expect(p.objects).toEqual([]);
  });
});

describe('hostile files', () => {
  const LIMITS = { entries: 100, entryBytes: 1_000_000, totalBytes: 2_000_000 };

  it('stops inflating a zip bomb at the limit, whatever size it claims', () => {
    const bomb = zipSync({ 'a.xml': new Uint8Array(200_000_000) }, { level: 9 });
    // Lie about the unpacked size in the directory.
    const view = new DataView(bomb.buffer, bomb.byteOffset);
    for (let i = 0; i < bomb.length - 4; i++) if (view.getUint32(i, true) === 0x02014b50) view.setUint32(i + 24, 10, true);
    const t0 = performance.now();
    expect(() => openZip(bomb, LIMITS).read('a.xml')).toThrow(/far more data/);
    expect(performance.now() - t0).toBeLessThan(1_500);
    // Slow on a busy build machine, which is no fault of the reader.
  }, 30_000);

  it('counts everything read against one budget', () => {
    const z = openZip(zipSync({ a: new Uint8Array(900_000), b: new Uint8Array(900_000), c: new Uint8Array(900_000) }), LIMITS);
    expect(z.read('a')).toHaveLength(900_000);
    z.read('b');
    expect(() => z.read('c')).toThrow(ZipError);
  });

  it('refuses too many entries and damaged archives', () => {
    const many = Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`f${i}`, new Uint8Array(1)]));
    expect(() => openZip(zipSync(many), LIMITS)).toThrow(/too many parts/);
    const good = officeDrawing();
    for (const bytes of [new Uint8Array(0), strToU8('PK'), new Uint8Array(500), good.slice(0, 900), good.slice(200)])
      expect(() => readVisio(bytes)).toThrow(/damaged|could not be read/);
  });

  it('never throws anything but a plain message on corrupted bytes', () => {
    const good = officeDrawing();
    for (let seed = 1; seed < 200; seed++) {
      const b = good.slice();
      for (let k = 0; k < 6; k++) b[(seed * 7919 + k * 104_729) % b.length] = (seed * 31 + k) & 255;
      try {
        readVisio(b);
      } catch (e) {
        expect((e as Error).message).toMatch(/^[A-Z].*\.$/s);
      }
    }
  });

  it('refuses document type declarations, so there are no entities to expand or fetch', () => {
    const evil = `<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a SYSTEM "file:///etc/passwd"><!ENTITY b "&a;&a;">]><Pages>&b;</Pages>`;
    expect(() => readVisio(zipSync({ 'visio/pages/pages.xml': strToU8(evil) }))).toThrow(/document type declaration/);
    expect(decodeXmlText('&lt;b&gt; &unknown; &#0; &#x41; &#xD800;')).toBe('<b> &unknown;  A ');
  });

  it('caps nesting and node counts without recursing', () => {
    const deep = '<a>'.repeat(200_000);
    expect(() => parseXml(deep, { depth: 64, nodes: 1e6, text: 10 })).toThrow(/too deeply/);
    expect(() => parseXml(`<a>${'<b/>'.repeat(100)}</a>`, { depth: 64, nodes: 50, text: 10 })).toThrow(/too large/);
    // A skipped subtree may be as deep as it likes: nothing is built for it.
    const skipped = parseXml(`<a><s>${'<x>'.repeat(5_000)}${'</x>'.repeat(5_000)}</s><b/></a>`, { depth: 8, nodes: 9, text: 9 }, (n) => n === 's');
    expect(skipped.children.map((c) => c.name)).toEqual(['b']);
  });

  it.each(['<a', '<a><b></a>', '</a>', '<a>', '', 'text', '<a><!-- ', "<a b='>"])('malformed XML %j is an XmlError', (x) =>
    expect(() => parseXml(x, { depth: 9, nodes: 9, text: 9 })).toThrow(XmlError),
  );

  it('clamps text and keeps markup as text', () => {
    const v = new FakeVisio();
    const f = readVisio(
      v.build([{ name: 'P', shapes: v.shape({ id: 1, master: 'Router', x: 1, y: 1, text: '&lt;img src=x onerror=alert(1)&gt;' + 'A'.repeat(50_000) }) }]),
    );
    const d = devices(f)[0]!;
    expect(d.name.startsWith('<img src=x')).toBe(true);
    expect(d.name.length).toBeLessThanOrEqual(256);
  });

  it('absurd coordinates and a "__proto__" stencil stay harmless', () => {
    const v = new FakeVisio();
    const f = readVisio(
      v.build([
        {
          name: 'P',
          shapes:
            v.shape({ id: 1, master: 'Router', x: 1e300, y: NaN, text: 'a', data: { __proto__x: 'v' } }) +
            v.shape({ id: 2, master: '__proto__', x: 9e6, y: 1, text: 'b' }) +
            v.shape({ id: 3, master: 'constructor', x: 5, y: 1, text: 'c' }),
          connects: `<Connect FromSheet='2' FromCell='Controls.Row_1' ToSheet='3'/>`,
        },
      ]),
    );
    expect(plan(f).devices.map((d) => d.type)).toEqual(['router', 'generic', 'generic']);
    for (const d of plan(f).devices) expect(Number.isFinite(d.x) && Math.abs(d.x) <= 1e7).toBe(true);
  });

  it('explains the old binary format', () => {
    expect(() => readVisio(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, ...new Array<number>(100).fill(0)]))).toThrow(/older \.vsd/);
    expect(() => readVisio(zipSync({ 'word/document.xml': strToU8('<a/>') }))).toThrow(/no Visio pages/);
  });

  it('a big drawing stays quick', () => {
    const v = new FakeVisio();
    const shapes: string[] = [];
    let connects = '';
    for (let i = 0; i < 3_000; i++) shapes.push(v.shape({ id: i + 1, master: 'Switch', x: i % 60, y: Math.floor(i / 60), text: `sw${i}` }));
    for (let i = 0; i < 2_999; i++) {
      const w = v.wire(10_000 + i, i + 1, i + 2);
      shapes.push(w.shape);
      connects += w.connects;
    }
    const bytes = v.build([{ name: 'Big', shapes: shapes.join(''), connects }]);
    const t0 = performance.now();
    const p = plan(readVisio(bytes));
    expect(p.devices).toHaveLength(3_000);
    expect(p.links).toHaveLength(2_999);
    expect(performance.now() - t0).toBeLessThan(4_000);
  });
});
