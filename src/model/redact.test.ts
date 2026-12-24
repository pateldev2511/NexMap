import { describe, expect, it } from 'vitest';
import { ipInCidr } from '@/lib/ipcidr';
import { loadDocument } from './migrate';
import { createDevice, createEmptyDocument, createInterface, createLink, createTextObject } from './schema';
import { addressMapper, redactDocument } from './redact';
import type { NexMapDocument } from './types';
import { validate } from './validate';

const NOW = '2026-01-01T00:00:00.000Z';
const MARK = 'ACME';

/** A design with something private in every place that takes text. */
function secret(): NexMapDocument {
  const doc = createEmptyDocument(NOW) as NexMapDocument & Record<string, unknown>;
  const L = doc.layers[0]!.id;
  const t = (s: string) => `${MARK} ${s}`;
  Object.assign(doc.project, { id: t('project'), name: t('HQ'), description: t('desc') });
  doc.layers[0]!.name = t('layer');
  const port = { ...createInterface('Gi0/1', { id: t('if1') }), kind: t('kind'), speed: t('10G'), notes: t('note'), ip: '10.20.30.4/24', vlan: 10, extra: { a: t('x') } };
  const wan = createInterface(t('uplink to bank'), { id: t('if2') });
  const a = {
    ...createDevice('firewall', 0, 0, L, { name: t('fw') }), id: t('d1'), vendor: t('vendor'), model: t('model'), role: t('role'), location: t('loc'),
    locationId: t('l1'), managementIp: '10.20.30.1', notes: t('n'), descriptionHtml: `<b>${MARK}</b>`, serial: t('SN'), assetTag: t('AT'), owner: t('owner'),
    warrantyExpiry: '2031-07-07', groupId: t('g'), rackId: t('r1'), fill: t('fill'), interfaces: [port, wan], extra: { b: t('x') }, somethingNew: t('future'),
  };
  const b = { ...createDevice('switch', 200, 0, L, { name: t('sw') }), id: t('d2'), managementIp: '10.20.30.2', interfaces: [{ ...createInterface('Gi0/1', { id: t('if3') }) }] };
  doc.devices = [a, b] as never;
  doc.links = [{ ...createLink(a.id, b.id, L), id: t('k'), name: t('link'), sourceIfaceId: t('if1'), sourceInterface: t('port'), linkType: t('type'), bandwidth: '10G', vlan: `10,20 ${MARK}`, nativeVlan: t('1'), lacp: t('po'), circuitId: t('CIRC'), color: t('c'), extra: { c: t('x') } }] as never;
  doc.vlans = [{ id: t('v'), vlanId: 10, name: t('vlan'), zone: t('z'), notes: t('n'), color: t('c') }];
  doc.subnets = [{ id: t('s'), cidr: '10.20.30.0/24', name: t('sub'), gateway: '10.20.30.1', zone: t('z'), notes: t('n') }];
  doc.racks = [{ id: t('r1'), name: t('rack'), ruHeight: 42, site: t('site'), notes: t('n'), presetId: t('p') }];
  doc.rackCables = [{ id: t('rc'), aEnd: { deviceId: t('d1'), ifaceId: t('if1') }, bEnd: { deviceId: t('d2'), ifaceId: t('if3') }, color: t('c'), label: t('cable') }];
  doc.locations = [{ id: t('l1'), name: t('place'), kind: 'site', code: t('code'), notes: t('n') }];
  doc.views = [{ id: t('view'), name: t('view'), hiddenLayers: [t('nope')] }];
  doc.objects = [
    createTextObject(0, 0, L, { blocks: [{ kind: 'paragraph', spans: [{ text: t('note') }] }] }),
    { id: t('z'), kind: 'shape', shape: 'rect', x: 0, y: 0, width: 9, height: 9, layerId: L, label: t('zone'), fill: t('f') },
    { id: t('img'), kind: 'image', x: 0, y: 0, width: 9, height: 9, layerId: L, href: `data:image/png;base64,${MARK}` },
  ] as never;
  doc.invariants = [t('inv')];
  doc.customRules = [{ id: t('cr'), kind: 'placement', fromRole: t('role'), toRole: '', min: 0, subnet: t('sub') }];
  doc.assets = [t('asset')];
  doc.customFields = [t('field')];
  doc.interfaces = [t('iface')];
  (doc as Record<string, unknown>).addedNextYear = t('future');
  return doc;
}

describe('redactDocument', () => {
  it('nothing private survives, wherever it was', () => {
    const { doc } = redactDocument(secret(), { hideHardware: true }, NOW);
    const text = JSON.stringify(doc);
    expect(text).not.toContain(MARK);
    for (const s of ['10.20.30', '2031-07-07']) expect(text).not.toContain(s);
  });

  it('every text field of the original was in fact marked', () => {
    // Guards the test above: a new string field must be added to secret(), or named here.
    const plain = new Set(['firewall', 'switch', 'device', 'link', 'shape', 'image', 'text', 'rect', 'site', 'px', 'paragraph', 'placement', 'Gi0/1', '10G', '#', '']);
    const loose: string[] = [];
    const walk = (v: unknown, path: string) => {
      if (typeof v === 'string') {
        if (!v.includes(MARK) && !plain.has(v) && !/^\d|T00:00|^#/.test(v) && !/(layerId|\.id|appVersion|madeWith|layers.*)$/.test(path)) loose.push(`${path}=${v}`);
      } else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
    };
    walk(secret(), '');
    expect(loose).toEqual([]);
  });

  it('keeps the shape: wiring, VLAN numbers, zones, racks and cables', () => {
    const r = redactDocument(secret(), { hideHardware: true }, NOW);
    const { doc } = r;
    expect(doc.devices.map((d) => d.name)).toEqual(['Firewall 1', 'Switch 1']);
    expect(doc.devices[0]!.interfaces!.map((i) => i.name)).toEqual(['Gi0/1', 'port 2']);
    expect(doc.links[0]).toMatchObject({ sourceId: doc.devices[0]!.id, targetId: doc.devices[1]!.id, bandwidth: '10G' });
    expect(doc.links[0]!.sourceIfaceId).toBe(doc.devices[0]!.interfaces![0]!.id);
    expect(doc.vlans[0]!.vlanId).toBe(10);
    expect(doc.devices[0]!.rackId).toBe(doc.racks[0]!.id);
    expect(doc.rackCables).toHaveLength(1);
    expect(doc.objects.map((o) => o.kind)).toEqual(['shape']);
    expect(r.dropped).toEqual({ notes: 1, images: 1, rules: 2 });
  });

  it('opens as an ordinary project without repairs, and has no more problems than the original', () => {
    const { doc } = redactDocument(secret(), { hideHardware: false }, NOW);
    const back = loadDocument(JSON.stringify(doc));
    expect(back.ok && !back.repairs && !back.warnings?.length).toBe(true);
    const codes = (d: NexMapDocument) => validate(d).map((i) => i.code).sort();
    for (const c of codes(doc)) expect(codes(secret())).toContain(c);
  });

  it('keeps maker and model only when told to', () => {
    expect(redactDocument(secret(), { hideHardware: false }, NOW).doc.devices[0]!.vendor).toBe(`${MARK} vendor`);
    expect(redactDocument(secret(), { hideHardware: true }, NOW).doc.devices[0]!.vendor).toBeUndefined();
  });
});

describe('addressMapper', () => {
  it('keeps every "is in this subnet", for any prefix length', () => {
    for (let round = 0; round < 40; round++) {
      const map = addressMapper();
      const r = () => Math.floor(Math.random() * 256);
      const ips = Array.from({ length: 12 }, () => [`10.${r() % 4}.${r()}.${r()}`, `192.168.${r() % 8}.${r()}`, `203.0.${r() % 4}.${r()}`, `172.${16 + (r() % 16)}.${r()}.${r()}`]).flat();
      const nets = ['10.0.0.0/8', '10.1.0.0/16', '10.2.128.0/17', '10.3.4.0/22', '10.3.4.64/26', '192.168.0.0/16', '192.168.4.0/23', '192.168.5.128/25', '203.0.0.0/22', '203.0.2.0/24', '172.16.0.0/12', '172.20.0.0/14', '0.0.0.0/0'];
      for (const net of nets) {
        const [base, len] = map(net)!.split('/');
        expect(ipInCidr(base!, `${base}/${len}`)).toBe(true);
        for (const ip of ips) expect(ipInCidr(map(ip)!, map(net)!), `${ip} in ${net}`).toBe(ipInCidr(ip, net));
      }
      expect(new Set(ips.map((i) => map(i))).size).toBe(new Set(ips).size); // no two become one
    }
  });

  it('private stays private, public never turns into a special address, and it really changes', () => {
    const map = addressMapper(() => 1);
    expect(map('10.20.30.1')).toMatch(/^10\.\d+\.\d+\.1$/);
    expect(map('192.168.7.1/24')).toMatch(/^192\.168\.\d+\.1\/24$/);
    expect(map('10.20.30.1')).not.toContain('10.20.30');
    for (let i = 0; i < 200; i++) expect(addressMapper()('8.8.8.8')).toMatch(/^(?!10\.|127\.|0\.|172\.|192\.|169\.|100\.|22[4-9]\.|2[3-5]\d\.)/);
    expect(map('0.0.0.0/0')).toBe('0.0.0.0/0');
  });

  it('IPv6: subnets hold together and hardware addresses go', () => {
    const map = addressMapper();
    const net = map('2a02:1234:5678:9abc::/64')!;
    const host = map('2a02:1234:5678:9abc:021a:2bff:fe3c:4d5e')!;
    expect(net).toMatch(/^2001:db8:.*\/64$/);
    expect(host.startsWith(net.replace(/::\/64$/, '')), `${host} in ${net}`).toBe(true);
    expect(host).not.toMatch(/2bff:fe3c/);
    expect(map('fe80::1')).toBe('fe80::1');
    expect(map('2a02:1234:5678:9abc::1/64')).toMatch(/:1\/64$/);
  });

  it('is not an address: null', () => {
    const map = addressMapper();
    for (const v of ['bank-hq', '', null, 7, '10.0.0.1/99', '10.0.0.1/24/3', '1.2.3']) expect(map(v)).toBeNull();
  });
});
