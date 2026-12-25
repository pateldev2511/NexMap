/**
 * Every field of a .nexmap, set one at a time to something hostile, then through the
 * public load path, the store and every export. A field added to the format without a
 * check in the loader or an escape in an exporter fails here without anyone having to
 * think of it: add new fields to `rich()`.
 */
import { describe, expect, it } from 'vitest';
import type { SpriteData } from '@/canvas/sprites';
import { diffDocuments, diffToCsv } from '@/model/designDiff';
import { parseCsv } from '@/lib/csv';
import { flattenTree } from '@/model/location';
import { loadDocument } from '@/model/migrate';
import { createEmptyDocument } from '@/model/schema';
import type { NexMapDocument, TextObject } from '@/model/types';
import {
  buildConnectionsTableSvg,
  buildPowerCordsTableSvg,
  buildPowerStripsTableSvg,
  buildRackRowFacesSvg,
  cableScheduleCsv,
  cableScheduleRows,
  powerCordRows,
} from '@/rack/buildRackSvg';
import { powerCordCsv, powerStripCsv } from '@/rack/powerCords';
import { bomCsv } from '@/rack/rackBom';
import { useProjectStore } from '@/store/projectStore';
import { COLOUR_BY, computeColourView } from '@/model/colourBy';
import { buildLabels, DEFAULT_FIELDS, labelIndex } from '@/labels/labelContent';
import { planJob } from '@/labels/labelLayout';
import { pageSvg } from '@/labels/labelRender';
import { SHEETS } from '@/labels/labelStock';
import { buildSvg } from './buildSvg';
import { exportRulesCsv } from './csvExport';
import { buildStandaloneHtml, VIEWER_SCRIPT } from './html';
import { buildRulesReport, documentRules } from './rulesReport';
import { packageTextFiles } from './zip';

type Json = Record<string, unknown>;
type Path = (string | number)[];
const NOW = '2026-01-01T00:00:00.000Z';
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const EVIL = '"/><script>alert(1)</script><image href="https://evil.example/x.png" onerror="a()"/>';

/** One document that fills in every field the format has. */
function rich(): Json {
  const doc = createEmptyDocument(NOW) as unknown as Json;
  const L = (doc.layers as { id: string }[])[0]!.id;
  const dev = (id: string, type: string, x: number, more: object = {}) => ({ id, kind: 'device', type, name: id, x, y: 0, width: 56, height: 40, layerId: L, interfaces: [{ id: 'p1', name: 'Gi0/1', kind: 'eth', speed: '1G', vlan: 10, side: 'front', ip: '10.0.0.2', notes: 'n', throughTo: 'p2' }, { id: 'p2', name: 'Gi0/2' }], ...more });
  const full = { vendor: 'Cisco', model: 'Catalyst', role: 'core', location: 'HQ', locationId: 'loc1', managementIp: '10.0.0.1/24', notes: 'n', descriptionHtml: '<b>x</b>', iconScale: 1, labelHeight: 10, fill: '#fff', rackId: 'r1', ru: 3, ruSpan: 1, mount: 'rack', side: 'front', bay: 'full', watts: 100, weightKg: 5, depthMm: 300, priceUsd: 10, airflow: 'side', powerFeed: 'A', ratedAmps: 16, ratedVolts: 230, ratedPhases: 1, ratedWatts: 2000, status: 'planned', serial: 's', assetTag: 'a', owner: 'o', warrantyExpiry: '2027-01-01', locked: false, z: 1, groupId: 'g', topologyRole: 'logical', extra: { rackPhotoDataUri: PNG } };
  const noPhoto = { ...full, extra: {} };
  doc.devices = [dev('a', 'switch', 0, noPhoto), dev('b', 'ups', 200, { ...full, extra: {}, mount: 'rail', ru: 1, ruSpan: 10, vendor: 'APC' }), dev('c', 'patch-panel', 300, { rackId: 'r1', ru: 5, ruSpan: 1, vendor: 'Panduit', side: 'front' }), dev('d', 'server', 400, { ...full, ru: 7, ruSpan: 2, side: 'rear' }), dev('m', 'patch-panel', 500, { rackId: 'r1', ru: 1, ruSpan: 10, mount: 'rail', bay: 'left', rackAccessory: 'cable-manager' }), dev('u', 'ups', 600, { ...noPhoto, ru: 10, ruSpan: 2, vendor: 'APC', model: 'smart ups' })];
  const composed = (id: string, ru: number) => dev(id, 'server', 700, {
    ...noPhoto, ru, side: 'front', redundancy: 'n+1',
    parts: [{ id: 'g', kind: 'ports', name: 'LAN', side: 'front', x: 100, y: 5, rows: 1, pattern: 'e{n}' }, { id: 's1', kind: 'supply', name: 'PSU 1', side: 'rear', watts: 800, feed: 'A', hotSwap: true }, { id: 'b', kind: 'bay', name: 'Slot 1', side: 'rear' }, { id: 'n', kind: 'network-card', name: 'Slot 2', side: 'rear' }],
    interfaces: [{ id: 'q1', name: 'e1', kind: 'SFP+', module: '10gbase-t', partId: 'g' }, { id: 'q2', name: 'PSU 1', kind: 'C14', side: 'rear', partId: 's1' }, { id: 'q3', name: 'f1', kind: 'QSFP28', side: 'rear', partId: 'n', speed: '100G' }],
  });
  (doc.devices as object[]).push(composed('x', 6), composed('y', 9));
  doc.portLayouts = [{ id: 'pl', name: 'Mine', type: 'server', ruSpan: 1, redundancy: 'none', parts: [{ id: 'g', kind: 'ports', name: 'LAN' }], interfaces: [{ id: 'q', name: 'e1', kind: 'RJ45', partId: 'g' }] }];
  doc.joinChoices = { 'cage-jack': 'copper-1g' };
  doc.links = [{ id: 'l', kind: 'link', name: 'n', sourceId: 'a', targetId: 'c', sourceIfaceId: 'p1', targetIfaceId: 'p1', sourceInterface: 'e0', targetInterface: 'e1', linkType: 'eth', bandwidth: '10G', mode: 'trunk', inferred: false, layerId: L, waypoints: [{ x: 1, y: 2 }], arrow: 'both', style: 'dashed', color: '#fff', width: 2, routing: 'straight', splitVlans: true, labelAt: 0.4, vlan: '10,20', nativeVlan: '1', lacp: 'x', circuitId: 'c', asIs: true }];
  const t = (id: string, more: object) => ({ id, kind: 'text', x: 1, y: 1, width: 100, height: 30, layerId: L, z: 1, fontSize: 14, color: '#000', blocks: [{ kind: 'heading', spans: [{ text: 'T', marks: ['bold'] }], align: 'center' }, { kind: 'bullets', items: [[{ text: 'i' }]], align: 'left' }, { kind: 'code', text: 'c' }], leader: { color: '#000', dash: 'dashed', width: 1 }, anchor: { type: 'device', id: 'a' }, ...more });
  doc.objects = [t('t1', {}), t('t2', { rackScope: 'r1', anchor: { type: 'point', x: 1, y: 2 } }), { id: 's', kind: 'shape', shape: 'rect', x: 0, y: 0, width: 10, height: 10, layerId: L, label: 'z', fill: '#fff', stroke: '#000' }, { id: 'i', kind: 'image', x: 0, y: 0, width: 10, height: 10, layerId: L, href: PNG, opacity: 1 }];
  doc.vlans = [{ id: 'v', vlanId: 10, name: 'V', color: '#fff', zone: 'z', notes: 'n' }];
  doc.subnets = [{ id: 'sn', cidr: '10.0.0.0/24', name: 'S', gateway: '10.0.0.1', vlanId: 10, zone: 'z', notes: 'n' }];
  doc.racks = [{ id: 'r1', name: 'R', ruHeight: 12, site: 'HQ', locationId: 'loc1', notes: 'n', postType: 'four-post', widthIn: 19, presetId: 'p', maxWatts: 100, maxWeightKg: 10, depthMm: 800, order: 0, hideFaceplateText: false }];
  doc.rackCables = [{ id: 'k', aEnd: { deviceId: 'a', ifaceId: 'p1' }, bEnd: { deviceId: 'c', ifaceId: 'p1' }, color: '#fff', label: 'x', lengthFt: 3 }, { id: 'k2', aEnd: { deviceId: 'x', ifaceId: 'q1' }, bEnd: { deviceId: 'y', ifaceId: 'q1' }, color: '#fff', label: 'y', lengthFt: 90, kind: 'cat6', asIs: true }];
  doc.locations = [{ id: 'loc1', name: 'HQ', kind: 'site', code: 'H', notes: 'n' }, { id: 'loc2', name: 'B', kind: 'building', parentId: 'loc1' }];
  doc.views = [{ id: 'w', name: 'V', hiddenLayers: ['x'], camera: { tx: 0, ty: 0, scale: 1 }, projection: 'flat' }];
  doc.invariants = ['no-spof']; doc.enforcedRules = ['no-spof'];
  doc.customRules = [{ id: 'c1', kind: 'connectivity', fromRole: 'core', toRole: 'core', min: 2 }, { id: 'c2', kind: 'naming', fromRole: 'switch', toRole: '', min: 0, pattern: 'FW-#' }, { id: 'c3', kind: 'placement', fromRole: 'core', toRole: '', min: 0, subnet: 'S' }];
  return doc;
}

/** Every path in a value: containers as well as leaves. */
function paths(v: unknown, at: Path = []): Path[] {
  const kids = Array.isArray(v)
    ? v.flatMap((x, i) => paths(x, [...at, i]))
    : v && typeof v === 'object'
      ? Object.entries(v).flatMap(([k, x]) => paths(x, [...at, k]))
      : [];
  return at.length ? [at, ...kids] : kids;
}

/** Everything that leaves the app, by file name. */
function exportAll(d: NexMapDocument): Record<string, string> {
  // As the export dialog does it: one picture per type, keyed by the file's own text.
  const sprites = new Map(d.devices.map((x) => [x.type, PNG])) as SpriteData;
  const o = { background: '#fff', includeLabels: true, objects: d.objects, title: 't', date: NOW };
  const callouts = d.objects.filter((x): x is TextObject => x.kind === 'text' && !!x.rackScope);
  const schedule = { racks: d.racks, locations: d.locations };
  const flat = buildSvg(d.devices, d.links, { ...o, sprites });
  return {
    'flat.svg': flat,
    'modern.svg': buildSvg(d.devices, d.links, { ...o, modern: true }),
    'iso.svg': buildSvg(d.devices, d.links, { ...o, sprites, projection: 'iso', modern: true }),
    'blueprint.svg': buildSvg(d.devices, d.links, { ...o, projection: 'blueprint' }),
    'racks.svg': buildRackRowFacesSvg(d.racks, d.devices, d.rackCables, { showRear: true, callouts }),
    ...Object.fromEntries(
      COLOUR_BY.map(({ key }) => [
        `by-${key}.svg`,
        buildSvg(d.devices, d.links, { ...o, sprites, colour: computeColourView({ ...d }, key) }),
      ]),
    ),
    ...Object.fromEntries(
      (['cables', 'devices', 'ports'] as const).map((kind) => {
        const items = buildLabels(
          labelIndex({ racks: d.racks, devices: d.devices, cables: d.rackCables, locations: d.locations }),
          kind, { kind: 'all' }, { ...DEFAULT_FIELDS, qr: true, kind: true },
        );
        const job = planJob(items, {
          stock: SHEETS[0]!, style: 'flat', cableDia: 6, copies: 1, start: 1, tapeLength: 'auto', nudgeX: 0, nudgeY: 0,
        });
        return [`labels-${kind}.svg`, job.pages > 0 ? pageSvg(job.page(0)) : ''];
      }),
    ),
    'cables.svg': buildConnectionsTableSvg(cableScheduleRows(d.devices, d.rackCables, schedule)),
    'cords.svg': buildPowerCordsTableSvg(powerCordRows(d.racks, d.devices)),
    'strips.svg': buildPowerStripsTableSvg(d.racks, d.devices) ?? '',
    'cables.csv': cableScheduleCsv(d.devices, d.rackCables, schedule),
    'cords.csv': powerCordCsv(d.racks, d.devices),
    'strips.csv': powerStripCsv(d.racks, d.devices),
    'bom.csv': bomCsv(d.devices, d.rackCables),
    'rules.csv': exportRulesCsv(documentRules(d)),
    'viewer.html': buildStandaloneHtml(flat, {
      projectName: d.project.name,
      deviceCount: d.devices.length,
      linkCount: d.links.length,
      rules: buildRulesReport(documentRules(d)),
    }).replace(`<script>${VIEWER_SCRIPT}</script>`, ''),
    ...packageTextFiles({ doc: d, projectName: d.project.name }, flat),
  };
}

/** Load the document with one field replaced; null when the loader refuses the file. */
function loadWith(at: Path, value: unknown): NexMapDocument | null {
  const raw = rich();
  let owner = raw as Record<string | number, unknown>;
  for (const k of at.slice(0, -1)) owner = owner[k] as Record<string | number, unknown>;
  owner[at[at.length - 1]!] = value;
  const r = loadDocument(JSON.stringify(raw));
  return r.ok ? r.doc : null;
}

/** Run `check` over every field set to `value`; returns what went wrong, by field. */
function sweep(value: unknown, check: (file: string, text: string) => boolean): string[] {
  const clean = loadDocument(JSON.stringify(rich()));
  if (!clean.ok) throw new Error(clean.message);
  const bad: string[] = [];
  for (const at of paths(rich())) {
    const doc = loadWith(at, value);
    if (!doc) continue;
    try {
      useProjectStore.getState().loadDoc(doc);
      flattenTree(doc.locations);
      const files = { ...exportAll(doc), 'changes.csv': diffToCsv(diffDocuments(clean.doc, doc)) };
      for (const [name, text] of Object.entries(files)) {
        if (name !== 'project.nexmap' && !check(name, text)) bad.push(`${at.join('.')} → ${name}`);
      }
    } catch (e) {
      bad.push(`${at.join('.')} threw ${(e as Error).message}`);
    }
  }
  return bad;
}

const noMarkup = (name: string, text: string) =>
  name.endsWith('.csv') || name.endsWith('.txt') || !/<script|<image href="https|<[a-z][^<>]*\sonerror="/i.test(text);
/** No cell starts a formula, as a spreadsheet would read the file. */
const noFormula = (name: string, text: string) =>
  !name.endsWith('.csv') || !parseCsv(text).rows.some((r) => Object.values(r).some((c) => c.startsWith('=cmd')));

describe('one hostile field at a time', () => {
  it('markup in any field stays text in every export', () => {
    expect(sweep(EVIL, noMarkup)).toEqual([]);
  }, 60_000);

  it('a formula in any field stays text in every CSV', () => {
    expect(sweep('=cmd|calc', noFormula)).toEqual([]);
  }, 60_000);

  it.each([
    ['an object', {}],
    ['a list', []],
    ['null', null],
    ['a small number', 7],
    ['a name every object has', 'constructor'],
  ])('%s in any field neither breaks the load nor an export', (_, value) => {
    expect(sweep(value, () => true)).toEqual([]);
  }, 60_000);

  it('control characters and lone surrogates leave every SVG well formed', () => {
    const parser = new DOMParser();
    const doc = loadWith(['devices', 0, 'name'], 'a\u0001b\ud800c')!;
    for (const d of doc.devices) d.vendor = `x${'&'.repeat(200)}`; // cut inside an entity
    for (const [name, text] of Object.entries(exportAll(doc))) {
      if (!name.endsWith('.svg') || !text) continue;
      expect(parser.parseFromString(text, 'image/svg+xml').querySelector('parsererror'), name).toBeNull();
      expect(() => encodeURIComponent(text), name).not.toThrow(); // the 3D textures do this
    }
  });
});

describe('sizes that would freeze the tab', () => {
  it.each([
    ['ruSpan', 1e12],
    ['ru', 1e300], // adding 1 never changes it, so a loop over U never ends
    ['ruSpan', 1e300],
  ])('%s = %s loads and exports promptly', (field, value) => {
    for (const i of [0, 1, 4]) {
      const doc = loadWith(['devices', i, field], value)!;
      const t0 = performance.now();
      exportAll(doc);
      expect(performance.now() - t0).toBeLessThan(3000);
    }
  });
});
