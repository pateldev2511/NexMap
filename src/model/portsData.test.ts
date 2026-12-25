/** Connectors, modules and parts in files: read from others, repaired, compared and made safe. */
import { parseNetboxJson, parseTopologyJson } from '@/io/import/graphImport';
import { exportLinksCsv } from '@/io/export/csvExport';
import { diffDocuments } from './designDiff';
import { loadDocument } from './migrate';
import { readMedia } from './modules';
import { redactDocument, type RedactOptions } from './redact';
import { createDevice, createEmptyDocument, createLink, createRackCable } from './schema';
import type { NexMapDocument } from './types';

describe('what others say a port is', () => {
  it.each([
    ['10/100/1000BaseTX', 1, { kind: 'RJ45' }],
    ['1000BaseSX SFP', 1, { kind: 'SFP', module: '1000base-sx' }],
    ['SFP-10GBase-SR', 10, { kind: 'SFP+', module: '10gbase-sr' }],
    ['10Gbase-LR', 10, { kind: 'SFP+', module: '10gbase-lr' }],
    ['Not Present', 10, { kind: 'SFP+' }],
    ['10gbase-x-sfpp', 0, { kind: 'SFP+' }],
    ['100gbase-x-qsfp28', 0, { kind: 'QSFP28' }],
    ['1000base-t', 0, { kind: 'RJ45' }],
    ['iec-60320-c20', 0, { kind: 'C20' }],
    ['cisco-stackwise-480', 0, { kind: 'StackWise-480' }],
    ['unknown', 0, undefined],
    ['', 0, undefined],
  ])('%s', (text, gig, is) => expect(readMedia(text, gig)).toEqual(is));

  it('comes in from NetBox and from plain JSON', () => {
    const box = parseNetboxJson(JSON.stringify({ results: [{ name: 'sw', interfaces: [{ name: 'xe-0', type: { value: '10gbase-x-sfpp' }, speed: 10_000_000 }], power_ports: [{ name: 'PSU 1', type: { value: 'iec-60320-c14' } }] }] }), 'l').devices[0]!;
    expect(box.interfaces!.map((i) => [i.name, i.kind, i.speed])).toEqual([['xe-0', 'SFP+', '10G'], ['PSU 1', 'C14', undefined]]);
    const own = parseTopologyJson(JSON.stringify({ devices: [{ name: 'a', type: 'switch', interfaces: [{ name: 'p1', kind: 'LC single-mode' }, { name: 'p2', kind: 'odd' }, null, { kind: 'x' }] }] }), 'l').devices[0]!;
    expect(own.interfaces!.map((i) => [i.name, i.kind])).toEqual([['p1', 'LC single-mode'], ['p2', undefined]]);
    expect(parseTopologyJson(JSON.stringify({ devices: [{ name: 'a' }] }), 'l').devices[0]!.interfaces).toEqual([]);
  });
});

function design(): NexMapDocument {
  const doc = createEmptyDocument('2026-01-01T00:00:00.000Z');
  const l = doc.layers[0]!.id;
  const make = (id: string) => createDevice('server', 0, 0, l, { id, name: `secret-${id}`, redundancy: 'n+1', parts: [{ id: 'part', kind: 'supply', name: 'Secret bay', side: 'rear', watts: 800, feed: 'B' }, { id: 'ports', kind: 'ports', name: 'Vault' }], interfaces: [{ id: `${id}1`, name: 'p1', kind: 'SFP+', module: '10gbase-t', partId: 'ports' }, { id: `${id}2`, name: 'PSU', kind: 'C14', module: 'my own words', side: 'rear', partId: 'part' }] });
  doc.devices = [make('a'), make('b')];
  doc.links = [createLink('a', 'b', l, { id: 'l', sourceIfaceId: 'a1', targetIfaceId: 'b1', asIs: true })];
  doc.rackCables = [createRackCable({ deviceId: 'a', ifaceId: 'a1' }, { deviceId: 'b', ifaceId: 'b1' }, '#fff', { id: 'c', kind: 'cat6a', asIs: true })];
  doc.portLayouts = [{ id: 'x', name: 'Secret layout', type: 'server', parts: [], interfaces: [] }];
  doc.joinChoices = { 'cage-jack': 'copper-1g' };
  return doc;
}
const load = (doc: unknown) => {
  const r = loadDocument(JSON.stringify(doc));
  if (!r.ok) throw new Error('refused');
  return r;
};

it('opens what it wrote, unchanged', () => {
  const doc = design();
  expect(load(doc).doc).toEqual(JSON.parse(JSON.stringify(doc)));
  expect(load(doc).repairs ?? 0).toBe(0);
});

it('repairs what is not what it should be, and keeps the rest', () => {
  const doc = JSON.parse(JSON.stringify(design())) as Record<string, unknown>;
  const [a, b] = doc.devices as Record<string, unknown>[];
  a!.parts = [{ id: 'part', kind: 7, x: 'far', rows: 1e9, watts: '800', hotSwap: 'yes' }, 'junk', { kind: 'supply' }];
  a!.redundancy = 2;
  b!.parts = 'none';
  (doc.rackCables as Record<string, unknown>[])[0]!.asIs = 'true';
  doc.portLayouts = [{ id: 'x', type: '<b>', interfaces: 'no' }, 5];
  doc.joinChoices = { 'cage-jack': 3, 'wide-cage': 'breakout' };
  const got = load(doc).doc;
  expect(got.devices[0]!.parts).toHaveLength(1);
  expect(got.devices[0]!.parts![0]).toMatchObject({ id: 'part', kind: '7', watts: 800 });
  expect(got.devices[0]!.interfaces![0]!.partId).toBe('ports');
  expect(got.devices[1]!.parts).toBeUndefined();
  expect(got.rackCables[0]!.asIs).toBeUndefined();
  expect(got.portLayouts).toEqual([{ id: 'x', name: '', type: 'generic', interfaces: [], parts: [] }]);
  expect(got.joinChoices).toEqual({ 'wide-cage': 'breakout' });
});

it('a safe copy keeps the build and none of the words', () => {
  const { doc } = redactDocument(design(), { hideHardware: false } as RedactOptions, '2026-01-01T00:00:00.000Z');
  expect(JSON.stringify(doc)).not.toMatch(/secret|vault|my own words/i);
  expect(doc.devices[0]!.parts!.map((p) => [p.kind, p.watts, p.feed])).toEqual([['supply', 800, 'B'], ['ports', undefined, undefined]]);
  expect(doc.devices[0]!.interfaces![0]).toMatchObject({ module: '10gbase-t', partId: doc.devices[0]!.parts![1]!.id });
  expect(doc.rackCables[0]).toMatchObject({ kind: 'cat6a', asIs: true });
});

it('a comparison names what changed in words', () => {
  const [before, after] = [design(), design()];
  after.devices[0]!.interfaces![0]!.module = undefined;
  after.devices[0]!.parts = after.devices[0]!.parts!.slice(1);
  after.rackCables[0]!.kind = 'om4';
  const text = JSON.stringify(diffDocuments(before, after));
  for (const w of ['SFP+ copper module, 10G (10GBASE-T)', 'Power supply, Ports', 'Cat 6A', 'OM4 fibre']) expect(text).toContain(w);
});

it('the links sheet carries connectors when there are any', () => {
  const doc = design();
  expect(exportLinksCsv(doc.links, doc.devices).split('\n')[0]).toContain('source_connector,target_connector');
  expect(exportLinksCsv(doc.links, doc.devices)).toContain('SFP+ with SFP+ copper module, 10G (10GBASE-T)');
  for (const d of doc.devices) for (const i of d.interfaces!) { delete i.kind; delete i.module; }
  expect(exportLinksCsv(doc.links, doc.devices).split('\n')[0]).not.toContain('connector');
});
