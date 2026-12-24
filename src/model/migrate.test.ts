import { describe, it, expect } from 'vitest';
import { loadDocument, stripDangerousKeys } from './migrate';
import { createEmptyDocument, SCHEMA_VERSION } from './schema';

const NOW = '2026-01-01T00:00:00.000Z';

describe('loadDocument', () => {
  it('loads a current-version document round-trip', () => {
    const doc = createEmptyDocument(NOW);
    const result = loadDocument(JSON.stringify(doc));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.doc.schemaVersion).toBe(SCHEMA_VERSION);
      expect(result.doc.project.name).toBe('Untitled NexMap Project');
    }
  });

  it('preserves unknown future fields on a known object', () => {
    const doc = createEmptyDocument(NOW) as unknown as Record<string, unknown>;
    (doc.project as Record<string, unknown>).futureField = { nested: true };
    const result = loadDocument(JSON.stringify(doc));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(
        (result.doc.project as unknown as Record<string, unknown>).futureField,
      ).toEqual({ nested: true });
    }
  });

  it('preserves reserved top-level arrays verbatim (forward-compat)', () => {
    const doc = createEmptyDocument(NOW) as unknown as Record<string, unknown>;
    doc.customFields = [{ id: 'cf1', whatever: 42 }];
    const result = loadDocument(JSON.stringify(doc));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.doc.customFields).toEqual([{ id: 'cf1', whatever: 42 }]);
    }
  });

  it('strips prototype-pollution keys from a hostile file (security)', () => {
    const doc = createEmptyDocument(NOW) as unknown as Record<string, unknown>;
    const hostile = JSON.stringify(doc).replace(
      '"devices":[]',
      '"devices":[{"id":"x","type":"router","name":"R","x":0,"y":0,"width":56,"height":40,"__proto__":{"polluted":true}}]',
    );
    const result = loadDocument(hostile);
    // It loads (sanitized), and Object prototype is NOT polluted.
    expect(result.ok).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('stripDangerousKeys removes __proto__/constructor/prototype recursively', () => {
    const cleaned = stripDangerousKeys({
      a: 1,
      __proto__: { x: 1 },
      nested: { constructor: 2, ok: 3, prototype: 4 },
    } as Record<string, unknown>);
    expect(Object.keys(cleaned)).toEqual(['a', 'nested']);
    expect(Object.keys(cleaned.nested as object)).toEqual(['ok']);
  });

  it('REFUSES a newer-than-supported schema (data safety)', () => {
    const doc = createEmptyDocument(NOW);
    doc.schemaVersion = SCHEMA_VERSION + 1;
    const result = loadDocument(JSON.stringify(doc));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('too-new');
    }
  });

  it('rejects corrupt JSON without throwing', () => {
    const result = loadDocument('{ not json ');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('corrupt');
  });

  it('rejects a document missing required fields', () => {
    const result = loadDocument(JSON.stringify({ schemaVersion: SCHEMA_VERSION }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('invalid');
  });

  it('rejects missing/invalid schemaVersion', () => {
    const result = loadDocument(JSON.stringify({ project: {}, devices: [], links: [] }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('invalid');
  });
});

// CRITICAL (eng-review IRON RULE): the v1→v2 interfaces migration is a one-way door on
// user data. These tests guard it.
describe('migration v1 → v2 (first-class interfaces)', () => {
  const v1Doc = () => ({
    schemaVersion: 1,
    appVersion: '0.1.0',
    project: { id: 'p', name: 'Legacy', createdAt: NOW, updatedAt: NOW, description: '', units: 'px' },
    layers: [{ id: 'L', name: 'Default', visible: true, locked: false, order: 0 }],
    devices: [
      { id: 'd1', kind: 'device', type: 'router', name: 'R1', x: 0, y: 0, width: 56, height: 40, layerId: 'L' },
      { id: 'd2', kind: 'device', type: 'switch', name: 'SW1', x: 0, y: 0, width: 56, height: 40, layerId: 'L' },
    ],
    links: [{ id: 'k1', kind: 'link', sourceId: 'd1', targetId: 'd2', layerId: 'L' }],
    objects: [],
    vlans: [],
    subnets: [],
    racks: [],
    views: [],
    interfaces: [],
    assets: [],
    customFields: [],
  });

  it('loads a v1 document and gives every device an interfaces array', () => {
    const result = loadDocument(JSON.stringify(v1Doc()));
    expect(result.ok).toBe(true);
    if (result.ok) {
      // loadDocument always migrates to the current version (v1 → v2 → v3); the
      // interfaces assertion below proves the v1 → v2 step ran along the way.
      expect(result.doc.schemaVersion).toBe(SCHEMA_VERSION);
      expect(result.doc.devices.every((d) => Array.isArray(d.interfaces))).toBe(true);
      expect(result.doc.devices[0]!.interfaces).toEqual([]);
    }
  });

  it('is non-destructive — names, links, and other fields survive', () => {
    const result = loadDocument(JSON.stringify(v1Doc()));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.doc.devices.map((d) => d.name)).toEqual(['R1', 'SW1']);
      expect(result.doc.links).toHaveLength(1);
      expect(result.doc.links[0]!.sourceId).toBe('d1');
    }
  });

  it('preserves interfaces a device already has (idempotent-safe)', () => {
    const doc = v1Doc() as Record<string, unknown>;
    (doc.devices as Record<string, unknown>[])[0]!.interfaces = [{ id: 'i1', name: 'Gi0/1' }];
    const result = loadDocument(JSON.stringify(doc));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.doc.devices[0]!.interfaces).toEqual([{ id: 'i1', name: 'Gi0/1' }]);
    }
  });

  it('reports migratedFrom so the UI can warn about the upgrade', () => {
    const result = loadDocument(JSON.stringify(v1Doc()));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.migratedFrom).toBe(1);
  });

  it('does not set migratedFrom when no migration was needed', () => {
    const result = loadDocument(JSON.stringify(createEmptyDocument(NOW)));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.migratedFrom).toBeUndefined();
  });

  it('a fresh document carries the current schema version + rackCables', () => {
    const doc = createEmptyDocument(NOW);
    expect(doc.schemaVersion).toBe(SCHEMA_VERSION);
    const result = loadDocument(JSON.stringify(doc));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.doc.rackCables).toEqual([]);
  });
});

describe('migration v4 → v5 (per-port IPs)', () => {
  // A v4 doc with a device carrying an interface — but no `ip` field yet.
  const v4Doc = () => ({
    schemaVersion: 4,
    appVersion: '0.1.0',
    project: { id: 'p', name: 'Ports', createdAt: NOW, updatedAt: NOW, description: '', units: 'px' },
    layers: [{ id: 'L', name: 'Default', visible: true, locked: false, order: 0 }],
    devices: [
      {
        id: 'd1', kind: 'device', type: 'switch', name: 'SW1', x: 0, y: 0, width: 56, height: 40,
        layerId: 'L', interfaces: [{ id: 'i1', name: 'Gi0/1' }],
      },
    ],
    links: [],
    objects: [],
    vlans: [],
    subnets: [],
    racks: [],
    rackCables: [],
    views: [],
    assets: [],
    customFields: [],
  });

  it('stamps v5 and preserves interfaces unchanged (purely additive)', () => {
    const result = loadDocument(JSON.stringify(v4Doc()));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.doc.schemaVersion).toBe(SCHEMA_VERSION);
      expect(result.doc.devices[0]!.interfaces).toEqual([{ id: 'i1', name: 'Gi0/1' }]);
    }
  });

  it('reports migratedFrom: 4 for a v4 file', () => {
    const result = loadDocument(JSON.stringify(v4Doc()));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.migratedFrom).toBe(4);
  });

  it('preserves a port IP that is already present (forward-compat)', () => {
    const doc = v4Doc() as Record<string, unknown>;
    (doc.devices as Record<string, unknown>[])[0]!.interfaces = [{ id: 'i1', name: 'Gi0/1', ip: '10.0.0.2' }];
    const result = loadDocument(JSON.stringify(doc));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.doc.devices[0]!.interfaces![0]!.ip).toBe('10.0.0.2');
    }
  });
});

describe('migration v5 → v6 (declarative invariants)', () => {
  const v5Doc = () => ({
    schemaVersion: 5,
    appVersion: '0.1.0',
    project: { id: 'p', name: 'Rules', createdAt: NOW, updatedAt: NOW, description: '', units: 'px' },
    layers: [{ id: 'L', name: 'Default', visible: true, locked: false, order: 0 }],
    devices: [],
    links: [],
    objects: [],
    vlans: [],
    subnets: [],
    racks: [],
    rackCables: [],
    views: [],
    assets: [],
    customFields: [],
  });

  it('stamps v6 and adds an empty invariants list (purely additive)', () => {
    const result = loadDocument(JSON.stringify(v5Doc()));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.doc.schemaVersion).toBe(SCHEMA_VERSION);
      expect(result.doc.invariants).toEqual([]);
    }
  });

  it('reports migratedFrom: 5 for a v5 file', () => {
    const result = loadDocument(JSON.stringify(v5Doc()));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.migratedFrom).toBe(5);
  });

  it('preserves declared invariants already present, unknown ids included (forward-compat)', () => {
    const doc = { ...v5Doc(), schemaVersion: 6, invariants: ['no-single-point-of-failure', 'future-rule'] };
    const result = loadDocument(JSON.stringify(doc));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.doc.invariants).toEqual(['no-single-point-of-failure', 'future-rule']);
    }
  });

  it('migrates v5 all the way to current, adding both invariants and customRules', () => {
    const result = loadDocument(JSON.stringify(v5Doc()));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.doc.schemaVersion).toBe(SCHEMA_VERSION);
      expect(result.doc.invariants).toEqual([]);
      expect(result.doc.customRules).toEqual([]);
    }
  });

  it('preserves authored custom rules already present (forward-compat)', () => {
    const rule = { id: 'r1', kind: 'connectivity', fromRole: 'access', toRole: 'core', min: 2 };
    const doc = { ...v5Doc(), schemaVersion: 7, invariants: [], customRules: [rule] };
    const result = loadDocument(JSON.stringify(doc));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.doc.customRules).toEqual([rule]);
  });
});

// CRITICAL: v3→v4 folds the flat text/heading/subheading fields of a text object
// into an ordered `blocks` array and DELETES the old fields. One-way door on user
// annotations — these guard the conversion end-to-end.
describe('migration v3 → v4 (rich callouts)', () => {
  // A v2-era doc so the whole chain v2→v3→v4 runs over the same text objects.
  const v2DocWithNotes = () => ({
    schemaVersion: 2,
    appVersion: '0.1.0',
    project: { id: 'p', name: 'Notes', createdAt: NOW, updatedAt: NOW, description: '', units: 'px' },
    layers: [{ id: 'L', name: 'Default', visible: true, locked: false, order: 0 }],
    devices: [],
    links: [],
    objects: [
      // full annotation card
      { id: 't1', kind: 'text', x: 0, y: 0, width: 160, height: 28, layerId: 'L',
        heading: 'Core', subheading: 'site A', text: 'rack 1', fontSize: 14, color: '#111' },
      // body only (no heading/subheading)
      { id: 't2', kind: 'text', x: 0, y: 0, width: 160, height: 28, layerId: 'L', text: 'just body' },
      // multi-line body → multiple paragraph blocks
      { id: 't3', kind: 'text', x: 0, y: 0, width: 160, height: 28, layerId: 'L', text: 'line1\nline2' },
      // a shape must pass through untouched
      { id: 's1', kind: 'shape', shape: 'rect', x: 0, y: 0, width: 40, height: 40, layerId: 'L', label: 'zone' },
    ],
    vlans: [], subnets: [], racks: [], views: [], interfaces: [], assets: [], customFields: [],
  });

  const loadNotes = () => {
    const result = loadDocument(JSON.stringify(v2DocWithNotes()));
    if (!result.ok) throw new Error('expected ok load');
    return result.doc;
  };

  it('migrates all the way to the current version', () => {
    expect(loadNotes().schemaVersion).toBe(SCHEMA_VERSION);
  });

  it('folds heading/subheading/body into ordered blocks', () => {
    const t1 = loadNotes().objects.find((o) => o.id === 't1')!;
    expect(t1.kind).toBe('text');
    if (t1.kind === 'text') {
      expect(t1.blocks).toEqual([
        { kind: 'heading', spans: [{ text: 'Core' }] },
        { kind: 'subheading', spans: [{ text: 'site A' }] },
        { kind: 'paragraph', spans: [{ text: 'rack 1' }] },
      ]);
      // fontSize/color survive; old flat fields are gone.
      expect(t1.fontSize).toBe(14);
      expect(t1.color).toBe('#111');
      expect((t1 as unknown as Record<string, unknown>).heading).toBeUndefined();
      expect((t1 as unknown as Record<string, unknown>).text).toBeUndefined();
    }
  });

  it('body-only note becomes a single paragraph', () => {
    const t2 = loadNotes().objects.find((o) => o.id === 't2')!;
    if (t2.kind === 'text') {
      expect(t2.blocks).toEqual([{ kind: 'paragraph', spans: [{ text: 'just body' }] }]);
    }
  });

  it('splits a multi-line body into one paragraph per line', () => {
    const t3 = loadNotes().objects.find((o) => o.id === 't3')!;
    if (t3.kind === 'text') {
      expect(t3.blocks).toEqual([
        { kind: 'paragraph', spans: [{ text: 'line1' }] },
        { kind: 'paragraph', spans: [{ text: 'line2' }] },
      ]);
    }
  });

  it('leaves non-text objects untouched', () => {
    const s1 = loadNotes().objects.find((o) => o.id === 's1')!;
    expect(s1.kind).toBe('shape');
    if (s1.kind === 'shape') expect(s1.label).toBe('zone');
  });

  it('is idempotent — re-loading an already-migrated doc keeps one blocks field', () => {
    const once = loadNotes();
    const twice = loadDocument(JSON.stringify(once));
    expect(twice.ok).toBe(true);
    if (twice.ok) {
      const t1 = twice.doc.objects.find((o) => o.id === 't1')!;
      if (t1.kind === 'text') {
        expect(t1.blocks).toHaveLength(3);
        expect((t1 as unknown as Record<string, unknown>).heading).toBeUndefined();
      }
    }
  });
});

// CRITICAL (IRON RULE): v7→v8 adds the location hierarchy. Purely ADDITIVE — it must
// add `locations: []` and change NOTHING else. The legacy free-text `Rack.site` /
// `Device.location` must survive UNCONVERTED: inventing a hierarchy from free text
// would silently restructure the user's data.
describe('migration v7 → v8 (location hierarchy)', () => {
  const v4Doc = () => ({
    schemaVersion: 4,
    appVersion: '0.1.0',
    project: { id: 'p', name: 'Sites', createdAt: NOW, updatedAt: NOW, description: '', units: 'px' },
    layers: [{ id: 'L', name: 'Default', visible: true, locked: false, order: 0 }],
    devices: [
      // Carries the legacy free-text `location` AND rack placement.
      { id: 'sw1', kind: 'device', type: 'switch', name: 'SW1', x: 0, y: 0, width: 56, height: 40,
        layerId: 'L', location: 'HQ floor 2', rackId: 'r1', ru: 10, ruSpan: 1,
        mount: 'rack', side: 'front', bay: 'full', interfaces: [{ id: 'p1', name: 'Gi0/1' }] },
    ],
    links: [],
    objects: [
      { id: 't1', kind: 'text', x: 0, y: 0, width: 160, height: 28, layerId: 'L',
        blocks: [{ kind: 'paragraph', spans: [{ text: 'already v4' }] }] },
    ],
    vlans: [], subnets: [],
    // Legacy free-text site label — must NOT become a Location.
    racks: [{ id: 'r1', name: 'RK001', ruHeight: 42, site: 'HQ' }],
    rackCables: [],
    views: [], interfaces: [], assets: [], customFields: [],
  });

  const load = (doc: object = v4Doc()) => {
    const result = loadDocument(JSON.stringify(doc));
    if (!result.ok) throw new Error(`expected ok load, got ${result.reason}`);
    return result.doc;
  };

  it('loads a v4 document and gives it an empty locations collection', () => {
    const doc = load();
    expect(doc.schemaVersion).toBe(SCHEMA_VERSION);
    expect(doc.locations).toEqual([]);
  });

  it('reports migratedFrom 4 so the UI can warn about the upgrade', () => {
    const result = loadDocument(JSON.stringify(v4Doc()));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.migratedFrom).toBe(4);
  });

  it('is non-destructive — devices, racks, interfaces and callout blocks survive', () => {
    const doc = load();
    const sw1 = doc.devices.find((d) => d.id === 'sw1')!;
    expect(sw1.name).toBe('SW1');
    expect(sw1.ru).toBe(10);
    expect(sw1.side).toBe('front');
    expect(sw1.interfaces).toEqual([{ id: 'p1', name: 'Gi0/1' }]);
    expect(doc.racks[0]!.ruHeight).toBe(42);
    const t1 = doc.objects.find((o) => o.id === 't1')!;
    if (t1.kind === 'text') expect(t1.blocks).toHaveLength(1);
  });

  it('RETAINS legacy free-text site/location and does NOT auto-convert them', () => {
    const doc = load();
    // The whole point of OQ-1: no silent hierarchy invention.
    expect(doc.racks[0]!.site).toBe('HQ');
    expect(doc.devices[0]!.location).toBe('HQ floor 2');
    expect(doc.locations).toEqual([]);
    // …and nothing gained a locationId it didn't ask for.
    expect(doc.racks[0]!.locationId).toBeUndefined();
    expect(doc.devices[0]!.locationId).toBeUndefined();
  });

  it('preserves locations that are already present (idempotent-safe)', () => {
    const seeded = { ...v4Doc(), locations: [{ id: 'l1', name: 'HQ', kind: 'site' }] };
    expect(load(seeded).locations).toEqual([{ id: 'l1', name: 'HQ', kind: 'site' }]);
  });

  it('is idempotent — re-loading an already-migrated doc keeps one locations array', () => {
    const once = load();
    const twice = loadDocument(JSON.stringify(once));
    expect(twice.ok).toBe(true);
    if (twice.ok) {
      expect(twice.doc.locations).toEqual([]);
      expect(twice.doc.racks[0]!.site).toBe('HQ');
      // Already current → no second migration reported.
      expect(twice.migratedFrom).toBeUndefined();
    }
  });

  it('preserves unknown fields on a location through load→save (extra bag)', () => {
    const seeded = {
      ...v4Doc(),
      locations: [{ id: 'l1', name: 'HQ', kind: 'site', futureField: 42 }],
    };
    const roundTripped = load(seeded).locations[0]! as unknown as Record<string, unknown>;
    expect(roundTripped.futureField).toBe(42);
  });

  it('migrates the whole chain v1 → current in one load', () => {
    const v1 = {
      schemaVersion: 1,
      appVersion: '0.1.0',
      project: { id: 'p', name: 'Old', createdAt: NOW, updatedAt: NOW, description: '', units: 'px' },
      layers: [{ id: 'L', name: 'Default', visible: true, locked: false, order: 0 }],
      devices: [{ id: 'd1', kind: 'device', type: 'router', name: 'R1', x: 0, y: 0, width: 56, height: 40, layerId: 'L' }],
      links: [], objects: [], vlans: [], subnets: [], racks: [], views: [],
      interfaces: [], assets: [], customFields: [],
    };
    const doc = load(v1);
    expect(doc.schemaVersion).toBe(SCHEMA_VERSION);
    expect(doc.devices[0]!.interfaces).toEqual([]); // v1→v2
    expect(doc.rackCables).toEqual([]); // v2→v3
    expect(doc.locations).toEqual([]); // v7→v8
    expect(doc.devices[0]!.name).toBe('R1');
  });

  it('keeps the locations of a v5 file written by the unreleased branch', () => {
    // Two builds once stamped v5: this one had `locations`, the released one per-port IPs.
    const doc = load({ ...v4Doc(), schemaVersion: 5, locations: [{ id: 'l1', name: 'HQ', kind: 'site' }] });
    expect(doc.schemaVersion).toBe(SCHEMA_VERSION);
    expect(doc.locations).toHaveLength(1);
    expect(doc.invariants).toEqual([]);
  });

  it('keeps the declared rules and port IPs of a released v7 file', () => {
    const v7 = { ...v4Doc(), schemaVersion: 7, invariants: ['no-single-point-of-failure'], customRules: [] };
    (v7.devices[0]!.interfaces[0] as { ip?: string }).ip = '10.0.0.2/24';
    const doc = load(v7);
    expect(doc.invariants).toEqual(['no-single-point-of-failure']);
    expect(doc.devices[0]!.interfaces![0]!.ip).toBe('10.0.0.2/24');
    expect(doc.locations).toEqual([]);
  });

  it('REFUSES the next version — the too-new boundary moved with the bump (data safety)', () => {
    expect(SCHEMA_VERSION).toBe(8);
    const result = loadDocument(JSON.stringify({ ...v4Doc(), schemaVersion: 9 }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('too-new');
  });

  it('a fresh document starts with an empty locations collection', () => {
    expect(createEmptyDocument(NOW).locations).toEqual([]);
  });
});

describe('stripDangerousKeys', () => {
  it('removes prototype-pollution keys recursively', () => {
    const evil = JSON.parse(
      '{"a":1,"__proto__":{"polluted":true},"nested":{"constructor":2,"ok":3}}',
    );
    const clean = stripDangerousKeys(evil) as Record<string, unknown>;
    const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
    expect(clean.a).toBe(1);
    expect(has(clean, '__proto__')).toBe(false);
    expect((clean.nested as Record<string, unknown>).ok).toBe(3);
    expect(has(clean.nested as object, 'constructor')).toBe(false);
  });

  it('loadDocument strips dangerous keys before use', () => {
    const doc = createEmptyDocument(NOW) as unknown as Record<string, unknown>;
    const raw = JSON.stringify(doc).replace(
      '"devices":[]',
      '"devices":[],"__proto__":{"x":1}',
    );
    const result = loadDocument(raw);
    expect(result.ok).toBe(true);
    expect(({} as Record<string, unknown>).x).toBeUndefined(); // global proto not polluted
  });
});
