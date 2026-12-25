/**
 * Schema migration + safe load (eng review DA-D1, a data-safety hard requirement).
 *
 * Rules:
 *  - Older schema → migrate forward through the registry, one version at a time.
 *  - Newer schema than this app supports → REFUSE. Never load-and-resave, which
 *    would silently drop the newer fields and destroy the user's data.
 *  - Made by the desktop app → REFUSE: the two apps' projects are separate.
 *  - Strip prototype-pollution keys (__proto__/constructor/prototype) from any
 *    parsed JSON before it touches the model (DA-S3).
 *  - After migration, validate the structure the editor indexes (required lists,
 *    entry shapes, unique ids) before the document is adopted (#26).
 */
import { legacyToBlocks } from './callout';
import { DESKTOP_FILE_MESSAGE, isDesktopFile, MADE_WITH } from './origin';
import {
  isRemoteHref,
  isSafeColor,
  isSafeImageHref,
  MAX_COORD,
  MAX_RACK_UNITS,
  SCHEMA_VERSION,
} from './schema';

export { MAX_RACK_UNITS };
import type { NexMapDocument } from './types';

/** Each migration takes a doc at version N and returns a doc at version N+1. */
type Migration = (doc: Record<string, unknown>) => Record<string, unknown>;

/** Keyed by the FROM version. Add an entry whenever SCHEMA_VERSION increases. */
export const MIGRATIONS: Record<number, Migration> = {
  // 0: (doc) => ({ ...doc, schemaVersion: 1, newField: [] }),  // example
  //
  // v1 → v2: first-class interfaces. Purely ADDITIVE — give every device an empty
  // `interfaces` array (preserving any that already exist). No data is dropped, so this
  // is a safe forward-only step; the version stamp + the too-new guard keep older builds
  // from silently re-saving and losing the new field.
  1: (doc) => ({
    ...doc,
    schemaVersion: 2,
    devices: (Array.isArray(doc.devices) ? doc.devices : []).map((d) =>
      typeof d === 'object' && d !== null
        ? { interfaces: [], ...(d as Record<string, unknown>) }
        : d,
    ),
  }),
  // v2 → v3: rack designer. Purely ADDITIVE.
  //  - Add the `rackCables` collection (empty).
  //  - Give racked devices the default slot qualifiers (mount/side/bay). `ru`/`ruSpan`
  //    stay CANONICAL for vertical position; these only add the front face + full bay,
  //    so existing v2 racked devices keep their exact U positions.
  // Older builds refuse a v3 file (too-new guard) rather than re-save and drop rackCables.
  2: (doc) => ({
    ...doc,
    schemaVersion: 3,
    rackCables: Array.isArray(doc.rackCables) ? doc.rackCables : [],
    devices: (Array.isArray(doc.devices) ? doc.devices : []).map((d) => {
      if (typeof d !== 'object' || d === null) return d;
      const dev = d as Record<string, unknown>;
      // Only racked devices get slot qualifiers; free-canvas devices are untouched.
      if (dev.rackId == null) return dev;
      return { mount: 'rack', side: 'front', bay: 'full', ...dev };
    }),
  }),
  // v3 → v4: rich callouts. DESTRUCTIVE for text objects — the flat
  // `text`/`heading`/`subheading` fields are folded into an ordered `blocks`
  // array and removed. Non-text objects are untouched. Older builds refuse a v4
  // file (too-new guard) rather than re-save and drop `blocks`.
  3: (doc) => ({
    ...doc,
    schemaVersion: 4,
    objects: (Array.isArray(doc.objects) ? doc.objects : []).map((o) => {
      if (typeof o !== 'object' || o === null) return o;
      const obj = o as Record<string, unknown>;
      if (obj.kind !== 'text') return obj;
      // Already migrated (defensive against double-apply / hand-authored v4 shapes).
      if (Array.isArray(obj.blocks)) {
        const { text: _t, heading: _h, subheading: _s, ...rest } = obj;
        return rest;
      }
      const str = (v: unknown): string | undefined =>
        typeof v === 'string' && v.length > 0 ? v : undefined;
      const { text: _t, heading: _h, subheading: _s, ...rest } = obj;
      return {
        ...rest,
        blocks: legacyToBlocks(str(obj.heading), str(obj.subheading), str(obj.text)),
      };
    }),
  }),
  // v4 → v5: per-port IP addresses. Purely ADDITIVE — `Interface.ip` is a new
  // optional field (absent = unaddressed), so nothing on disk changes beyond the
  // version stamp. Older builds refuse a v5 file (too-new guard) rather than
  // re-save and silently drop port IPs.
  4: (doc) => ({ ...doc, schemaVersion: 5 }),
  // v5 → v6: declarative invariants. Purely ADDITIVE — add the `invariants` list
  // of declared rule ids (empty: a pre-v6 design declared none). Older builds
  // refuse a v6 file (too-new guard) rather than re-save and drop the rules.
  5: (doc) => ({ ...doc, schemaVersion: 6, invariants: [] }),
  // v6 → v7: authored role-based rules. Purely ADDITIVE — add the `customRules`
  // list (empty: a pre-v7 design authored none). Older builds refuse a v7 file.
  6: (doc) => ({ ...doc, schemaVersion: 7, customRules: [] }),
  // v7 → v8: location hierarchy. Purely ADDITIVE — adds the empty `locations`
  // collection and nothing else. Every other v8 field (Rack.locationId,
  // Device.locationId) is OPTIONAL and absent means "unplaced", so existing racks
  // and devices are left byte-identical.
  //
  // Deliberately does NOT convert the legacy free-text `Rack.site` / `Device.location`
  // into Location nodes. Inventing a hierarchy from free text would be a silent,
  // surprising mutation of the user's data; an explicit undoable in-app action does
  // that conversion when the user asks for it. `site`/`location` are retained either
  // way — dropping a populated field is forbidden by the rules at the top of this file.
  //
  // An unreleased branch once stamped v5 on files that already had `locations`. They
  // pass through the steps above untouched, and the list is kept here as it is.
  //
  // Older builds refuse a v8 file (too-new guard) rather than re-save and drop `locations`.
  7: (doc) => ({
    ...doc,
    schemaVersion: 8,
    locations: Array.isArray(doc.locations) ? doc.locations : [],
  }),
};

export type LoadResult =
  | {
      ok: true;
      doc: NexMapDocument;
      migratedFrom?: number;
      /**
       * What the load had to repair to make the file safe to open and export, as
       * plain-language phrases ("1 rack height was limited to 1000U"). Absent when
       * nothing was. Show them with loadRepairSummary() — a repair the user is not
       * told about becomes permanent at the next autosave.
       */
      warnings?: string[];
      /** How many individual values the warnings cover. */
      repairs?: number;
    }
  | {
      ok: false;
      reason: 'corrupt' | 'too-new' | 'invalid' | 'desktop';
      message: string;
      /** For a structural refusal: the offending field, e.g. `devices[3].id`. */
      path?: string;
    };

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Deepest nesting a document may have. Real documents are ~10 deep; the cap turns
 * a crafted 200k-deep array into a clean refusal instead of a stack overflow.
 */
export const MAX_JSON_DEPTH = 256;

/**
 * Recursively strip prototype-pollution keys from parsed JSON (returns a deep
 * copy). THROWS on input nested deeper than MAX_JSON_DEPTH — callers that
 * promise not to throw (migrateDocument, the importers) catch it and refuse.
 */
export function stripDangerousKeys<T>(value: T, depth = 0): T {
  if (depth > MAX_JSON_DEPTH) throw new RangeError('Document is nested too deeply.');
  if (Array.isArray(value)) {
    return value.map((v) => stripDangerousKeys(v, depth + 1)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (DANGEROUS_KEYS.has(k)) continue;
      out[k] = stripDangerousKeys(v, depth + 1);
    }
    return out as T;
  }
  return value;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Parse and migrate a `.nexmap` JSON string into a current-version document.
 * Pure and total — never throws; returns a discriminated result.
 */
export function loadDocument(raw: string): LoadResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, reason: 'corrupt', message: 'File is not valid JSON.' };
  }
  return migrateDocument(parsed);
}

/**
 * Migrate and validate an already-parsed document (a file's JSON, or an autosave
 * draft read back from IndexedDB — a draft written by an older build is at an
 * older schema too). Pure and total, like loadDocument: ANY throw underneath — a
 * migration step tripping on malformed data, a document nested deeply enough to
 * overflow the stack — becomes a `corrupt` refusal, never an exception (#72).
 */
export function migrateDocument(parsed: unknown): LoadResult {
  try {
    return migrateUnsafe(parsed);
  } catch {
    return {
      ok: false,
      reason: 'corrupt',
      message: 'This file is damaged and could not be read.',
    };
  }
}

function migrateUnsafe(parsed: unknown): LoadResult {
  if (!isPlainObject(parsed)) {
    return { ok: false, reason: 'invalid', message: 'Document root is not an object.' };
  }
  // First: its schema number is the desktop app's own and says nothing here.
  if (isDesktopFile(parsed)) {
    return { ok: false, reason: 'desktop', message: DESKTOP_FILE_MESSAGE };
  }

  let doc = stripDangerousKeys(parsed);

  const version = doc.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 0) {
    return {
      ok: false,
      reason: 'invalid',
      message: 'Missing or invalid schemaVersion.',
    };
  }

  if (version > SCHEMA_VERSION) {
    return {
      ok: false,
      reason: 'too-new',
      message:
        `This file uses schema v${version}, but this app supports up to ` +
        `v${SCHEMA_VERSION}. Update NexMap to open it. Opening read-only would ` +
        `risk dropping newer data on save, so we won't.`,
    };
  }

  // Migrate forward one version at a time.
  const startVersion = version;
  let v = version;
  while (v < SCHEMA_VERSION) {
    const migration = MIGRATIONS[v];
    if (!migration) {
      return {
        ok: false,
        reason: 'invalid',
        message: `No migration path from schema v${v} to v${v + 1}.`,
      };
    }
    doc = migration(doc);
    v += 1;
  }

  if (
    !isPlainObject(doc.project) ||
    !Array.isArray(doc.devices) ||
    !Array.isArray(doc.links)
  ) {
    return {
      ok: false,
      reason: 'invalid',
      message: 'Document is missing required project/devices/links.',
    };
  }

  // Structure the editor relies on, checked BEFORE anything is adopted: a refusal
  // here leaves the open project, its history and its file untouched.
  const problem = structuralProblem(doc);
  if (problem) {
    return {
      ok: false,
      reason: 'invalid',
      message: `This file can't be opened: ${problem.path} ${problem.issue}.`,
      path: problem.path,
    };
  }

  // From here on it is ours, however it is written out again (a copy of an old version too).
  doc.madeWith = MADE_WITH;

  // `doc` is our own deep copy (stripDangerousKeys), so repairing in place is safe.
  const { warnings, repairs } = sanitizeDocumentCounted(doc);

  return {
    ok: true,
    doc: doc as unknown as NexMapDocument,
    ...(startVersion < SCHEMA_VERSION ? { migratedFrom: startVersion } : {}),
    ...(warnings.length > 0 ? { warnings, repairs } : {}),
  };
}

type FieldCheck = 'string' | 'number' | 'object';

/**
 * What each indexed collection's entries must carry: only the fields the editor
 * dereferences without a guard. Everything else (optional props, unknown future
 * fields) passes through untouched, so forward-compatible files still open.
 */
const ENTRY_SHAPES: Record<string, Record<string, FieldCheck>> = {
  layers: { id: 'string' },
  devices: {
    id: 'string',
    type: 'string',
    name: 'string',
    x: 'number',
    y: 'number',
    width: 'number',
    height: 'number',
  },
  links: { id: 'string', sourceId: 'string', targetId: 'string' },
  objects: { id: 'string', x: 'number', y: 'number', width: 'number', height: 'number' },
  vlans: { id: 'string', vlanId: 'number' },
  subnets: { id: 'string', cidr: 'string' },
  racks: { id: 'string', ruHeight: 'number' },
  rackCables: { id: 'string', aEnd: 'object', bEnd: 'object' },
  locations: { id: 'string' },
  views: { id: 'string' },
};

/** Collections that must be present. The rest may be absent (read as empty). */
const REQUIRED = new Set(['layers', 'devices', 'links']);

const EXPECTED: Record<FieldCheck, string> = {
  string: 'a string',
  number: 'a finite number',
  object: 'an object',
};

function fieldOk(v: unknown, check: FieldCheck): boolean {
  if (check === 'string') return typeof v === 'string';
  if (check === 'number') return typeof v === 'number' && Number.isFinite(v);
  return isPlainObject(v);
}

/** The first structural problem in a migrated doc, as a field path + what's wrong. */
export function structuralProblem(
  doc: Record<string, unknown>,
): { path: string; issue: string } | null {
  const project = doc.project as Record<string, unknown>;
  if (typeof project.id !== 'string' || project.id === '') {
    return { path: 'project.id', issue: 'must be a non-empty string' };
  }
  if (typeof project.name !== 'string') {
    return { path: 'project.name', issue: 'must be a string' };
  }

  for (const [collection, shape] of Object.entries(ENTRY_SHAPES)) {
    const list = doc[collection];
    if (list === undefined && !REQUIRED.has(collection)) continue;
    if (!Array.isArray(list)) {
      return {
        path: collection,
        issue: list === undefined ? 'is missing (expected a list)' : 'must be a list',
      };
    }
    // Ids are the editor's keys: a repeat would silently keep only the last entry,
    // and the next save would drop the others.
    const seen = new Map<string, number>();
    for (let i = 0; i < list.length; i++) {
      const entry: unknown = list[i];
      const at = `${collection}[${i}]`;
      if (!isPlainObject(entry)) return { path: at, issue: 'must be an object' };
      for (const [field, check] of Object.entries(shape)) {
        if (!fieldOk(entry[field], check)) {
          return { path: `${at}.${field}`, issue: `must be ${EXPECTED[check]}` };
        }
      }
      const id = entry.id as string;
      if (id === '') return { path: `${at}.id`, issue: 'must not be empty' };
      if (collection === 'objects' && entry.kind === 'text' && !Array.isArray(entry.blocks)) {
        return { path: `${at}.blocks`, issue: 'must be a list (the callout text)' };
      }
      if (collection === 'racks' && (entry.ruHeight as number) < 1) {
        return { path: `${at}.ruHeight`, issue: 'must be at least 1' };
      }
      const first = seen.get(id);
      if (first !== undefined) {
        return {
          path: `${at}.id`,
          issue: `repeats the id "${id}" already used by ${collection}[${first}]`,
        };
      }
      seen.set(id, i);
    }
  }
  return null;
}

/* ── Value sanitising ─────────────────────────────────────────────────────────
 * structuralProblem() REFUSES only what the editor cannot index (a missing id, a
 * non-finite coordinate). Everything else is REPAIRED here, and the user is told:
 * a file the app's own UI could have produced must always open. Repairs cover
 * what would hurt later — every numeric field an export interpolates must be a
 * finite number (a string there could break out of an SVG attribute), colours
 * must be plain paints (no `url(...)`), an image may only be embedded (a remote
 * one would make the export phone home), and absurd geometry is limited.
 */

type Range = readonly [min: number, max: number];
const ANY: Range = [-Number.MAX_VALUE, Number.MAX_VALUE];

/**
 * Optional numeric fields, by collection. ANY = "finite" only: the Inspector's
 * own inputs put no bounds on these (font size, U position, U height…), so the
 * loader must not either. The few ranges are wider than what the UI can make.
 * U position and height get ten times the tallest rack: art, budgets and reports loop
 * once per U, so a crafted 1e9 would freeze the tab on open.
 */
const U_RANGE: Range = [-10 * MAX_RACK_UNITS, 10 * MAX_RACK_UNITS];
const NUMERIC_FIELDS: Record<string, Record<string, Range>> = {
  layers: { order: ANY },
  devices: {
    iconScale: ANY,
    labelHeight: ANY,
    ru: U_RANGE,
    ruSpan: U_RANGE,
    watts: ANY,
    weightKg: ANY,
    depthMm: ANY,
    priceUsd: ANY,
    ratedAmps: ANY,
    ratedVolts: ANY,
    ratedPhases: ANY,
    ratedWatts: ANY,
    z: ANY,
  },
  links: { width: ANY, labelAt: [0, 1] },
  objects: { z: ANY, opacity: [0, 1], fontSize: ANY },
  subnets: { vlanId: ANY },
  racks: { maxWatts: ANY, maxWeightKg: ANY, depthMm: ANY, order: ANY },
  rackCables: { lengthFt: ANY },
};

/**
 * Optional text fields. The editor, the checks and every export call string methods on
 * them, so an object or a list there would throw — in the middle of a load, or later
 * in an export.
 */
const STRING_FIELDS: Record<string, readonly string[]> = {
  devices: [
    'layerId', 'vendor', 'model', 'role', 'location', 'locationId', 'managementIp', 'notes',
    'descriptionHtml', 'rackId', 'mount', 'side', 'bay', 'rackAccessory', 'topologyRole', 'airflow',
    'powerFeed', 'status', 'serial', 'assetTag', 'owner', 'warrantyExpiry', 'groupId',
  ],
  links: [
    'layerId', 'name', 'sourceIfaceId', 'targetIfaceId', 'sourceInterface', 'targetInterface',
    'linkType', 'bandwidth', 'mode', 'arrow', 'style', 'routing', 'vlan', 'nativeVlan', 'lacp', 'circuitId',
  ],
  objects: ['layerId', 'label', 'groupId', 'rackScope'],
  vlans: ['zone', 'notes'],
  subnets: ['name', 'gateway', 'zone', 'notes'],
  racks: ['site', 'locationId', 'notes', 'postType', 'presetId', 'portsFace'],
  rackCables: ['label', 'kind'],
  locations: ['kind', 'parentId', 'code', 'notes'],
};

/** Text fields that must be there; a missing or unusable one reads as "". */
const REQUIRED_STRING_FIELDS: Record<string, readonly string[]> = {
  layers: ['name'],
  vlans: ['name'],
  racks: ['name'],
  locations: ['name'],
  views: ['name'],
};

const INTERFACE_STRINGS = ['kind', 'speed', 'side', 'throughTo', 'ip', 'module', 'partId', 'notes'] as const;

/**
 * A device type is a short key. Types this build doesn't know are kept (they draw as
 * the generic device), but not free text, which has no business in an id, and not a
 * name every JS object answers to ("constructor"), which would defeat the lookups.
 */
const isTypeKey = (t: string) => /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(t) && !(t in Object.prototype);

/** Colour fields, by collection → the value a bad one is repaired to (undefined = remove). */
const COLOR_FIELDS: Record<string, Record<string, string | undefined>> = {
  devices: { fill: undefined },
  links: { color: undefined },
  objects: { color: undefined, fill: undefined, stroke: undefined },
  vlans: { color: undefined },
  rackCables: { color: '#64748b' },
};

/** A finite number from a number or a numeric string; otherwise undefined. */
function toFinite(v: unknown): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

/**
 * Make `entry[field]` a finite number in range. Absent/null stays as it is; a
 * numeric string is converted; anything else is removed (the field's default
 * applies). Returns whether it changed.
 */
function fixNumber(entry: Record<string, unknown>, field: string, [min, max]: Range): boolean {
  const v = entry[field];
  if (v === undefined || v === null) return false;
  const n = toFinite(v);
  if (n === undefined) {
    delete entry[field];
    return true;
  }
  const clamped = Math.min(max, Math.max(min, n));
  if (clamped === v) return false;
  entry[field] = clamped;
  return true;
}

/**
 * Make `entry[field]` a string. A number is converted, null reads as absent, anything
 * else is removed. `required` fields fall back to "". Returns whether a value was lost
 * or converted.
 */
function fixString(entry: Record<string, unknown>, field: string, required = false): boolean {
  const v = entry[field];
  if (typeof v === 'string' || (v === undefined && !required)) return false;
  if (typeof v === 'number') entry[field] = String(v);
  else if (required) entry[field] = '';
  else delete entry[field];
  return v !== undefined && v !== null;
}

/** Keep only the well-formed entries of a list, counting the rest through `drop`. */
function keepOnly<T>(list: unknown[], ok: (v: unknown) => v is T, drop: (n: number) => void): T[] {
  const kept = list.filter(ok);
  if (kept.length !== list.length) drop(list.length - kept.length);
  return kept;
}

const isString = (v: unknown): v is string => typeof v === 'string';
const isUnknownList = (v: unknown): v is unknown[] => Array.isArray(v);

/** A callout's blocks with every span holding text; what can't be drawn is dropped. */
function cleanBlocks(blocks: unknown[], drop: (n: number) => void): unknown[] {
  const spans = (list: unknown[]) => {
    const kept = keepOnly(list, isPlainObject, drop).filter((s) => {
      if (typeof s.text === 'string') return true;
      drop(1);
      return false;
    });
    for (const s of kept) {
      if (s.marks === undefined || Array.isArray(s.marks)) continue;
      delete s.marks;
      drop(1);
    }
    return kept;
  };
  return keepOnly(blocks, isPlainObject, drop).filter((b) => {
    if (b.kind === 'code') {
      if (typeof b.text === 'string') return true;
    } else if (b.kind === 'bullets' || b.kind === 'numbers') {
      if (Array.isArray(b.items)) {
        b.items = keepOnly(b.items, isUnknownList, drop).map(spans);
        return true;
      }
    } else if (Array.isArray(b.spans)) {
      b.spans = spans(b.spans);
      return true;
    }
    drop(1);
    return false;
  });
}

function finitePoint(p: unknown): p is { x: number; y: number } {
  return (
    isPlainObject(p) &&
    typeof p.x === 'number' &&
    typeof p.y === 'number' &&
    Number.isFinite(p.x) &&
    Number.isFinite(p.y)
  );
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Repair a structurally valid document in place; returns plain-language phrases
 * describing what was changed (empty when the file was clean).
 */
export function sanitizeDocument(doc: Record<string, unknown>): string[] {
  return sanitizeDocumentCounted(doc).warnings;
}

function sanitizeDocumentCounted(doc: Record<string, unknown>): {
  warnings: string[];
  repairs: number;
} {
  let remoteImages = 0;
  let badImages = 0;
  let rackHeights = 0;
  let geometry = 0;
  let colors = 0;
  let values = 0;
  const list = (name: string) =>
    Array.isArray(doc[name]) ? (doc[name] as Record<string, unknown>[]) : [];

  // Images: only an embedded source may stay; otherwise the whole object goes.
  if (Array.isArray(doc.objects)) {
    const kept = list('objects').filter((o) => {
      if (o.kind !== 'image' || isSafeImageHref(o.href)) return true;
      if (isRemoteHref(o.href)) remoteImages++;
      else badImages++;
      return false;
    });
    if (kept.length !== doc.objects.length) doc.objects = kept;
  }

  // Rack heights: whole-file refusal would lock the user out of their own work.
  for (const r of list('racks')) {
    if ((r.ruHeight as number) > MAX_RACK_UNITS) {
      r.ruHeight = MAX_RACK_UNITS;
      rackHeights++;
    }
  }

  // Geometry: finite (checked structurally) but absurd boxes are limited (#78).
  for (const name of ['devices', 'objects']) {
    for (const e of list(name)) {
      // Magnitude only: a negative size is odd but harmless, and the Inspector can make one.
      for (const f of ['x', 'y', 'width', 'height']) {
        if (fixNumber(e, f, [-MAX_COORD, MAX_COORD])) geometry++;
      }
    }
  }

  for (const [collection, fields] of Object.entries(NUMERIC_FIELDS)) {
    for (const entry of list(collection)) {
      for (const [field, range] of Object.entries(fields)) {
        if (fixNumber(entry, field, range)) values++;
      }
    }
  }
  for (const [collection, fields] of Object.entries(STRING_FIELDS)) {
    for (const entry of list(collection)) {
      for (const field of fields) {
        if (fixString(entry, field)) values++;
      }
    }
  }
  for (const [collection, fields] of Object.entries(REQUIRED_STRING_FIELDS)) {
    for (const entry of list(collection)) {
      for (const field of fields) if (fixString(entry, field, true)) values++;
    }
  }
  for (const [collection, fields] of Object.entries(COLOR_FIELDS)) {
    for (const entry of list(collection)) {
      for (const [field, fallback] of Object.entries(fields)) {
        const v = entry[field];
        if (v === undefined && fallback === undefined) continue;
        if (isSafeColor(v)) continue;
        if (fallback === undefined) delete entry[field];
        else entry[field] = fallback;
        colors++;
      }
    }
  }

  const lose = (n: number) => {
    values += n;
  };
  if (isPlainObject(doc.project)) {
    for (const f of ['description', 'createdAt', 'updatedAt']) if (fixString(doc.project, f)) values++;
  }
  for (const c of list('rackCables')) {
    for (const end of [c.aEnd, c.bEnd] as Record<string, unknown>[]) {
      for (const f of ['deviceId', 'ifaceId']) if (fixString(end, f, true)) values++;
    }
  }
  for (const name of ['rackCables', 'links'])
    for (const c of list(name)) {
      if (c.asIs === undefined || typeof c.asIs === 'boolean') continue;
      delete c.asIs;
      values++;
    }
  for (const v of list('views')) {
    if (v.hiddenLayers !== undefined) {
      if (!Array.isArray(v.hiddenLayers)) values++;
      v.hiddenLayers = keepOnly(Array.isArray(v.hiddenLayers) ? v.hiddenLayers : [], isString, lose);
    }
    const cam = v.camera;
    if (cam === undefined) continue;
    const fits = (n: unknown, max: number): n is number =>
      typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= max;
    if (!isPlainObject(cam) || !fits(cam.tx, 1e12) || !fits(cam.ty, 1e12) || !fits(cam.scale, 1e3) || cam.scale <= 0) {
      delete v.camera;
      values++;
    }
  }
  // Declared rules: lists of ids, and of rules whose text fields are text.
  for (const name of ['invariants', 'enforcedRules']) {
    if (doc[name] === undefined) continue;
    if (!Array.isArray(doc[name])) values++;
    doc[name] = keepOnly(Array.isArray(doc[name]) ? doc[name] : [], isString, lose);
  }
  if (doc.customRules !== undefined) {
    if (!Array.isArray(doc.customRules)) values++;
    const rules = keepOnly(Array.isArray(doc.customRules) ? doc.customRules : [], isPlainObject, lose);
    doc.customRules = rules.filter((r) => {
      if (typeof r.kind !== 'string' || typeof r.fromRole !== 'string') {
        values++;
        return false;
      }
      if (fixString(r, 'toRole', true)) values++;
      for (const f of ['subnet', 'pattern']) if (fixString(r, f)) values++;
      return true;
    });
  }

  const cleanPorts = (d: Record<string, unknown>) => {
    if (d.interfaces === undefined) return;
    if (!Array.isArray(d.interfaces)) {
      delete d.interfaces;
      values++;
      return;
    }
    const ports = keepOnly(d.interfaces, isPlainObject, lose).filter((i) => {
      if (typeof i.id === 'string') return true;
      values++; // nothing can refer to a port without an id
      return false;
    });
    if (ports.length !== d.interfaces.length) d.interfaces = ports;
    for (const iface of ports) {
      if (fixNumber(iface, 'vlan', ANY)) values++;
      if (fixString(iface, 'name', true)) values++;
      for (const f of INTERFACE_STRINGS) if (fixString(iface, f)) values++;
    }
  };
  const cleanParts = (d: Record<string, unknown>) => {
    if (fixString(d, 'redundancy')) values++;
    if (d.parts === undefined) return;
    if (!Array.isArray(d.parts)) {
      delete d.parts;
      values++;
      return;
    }
    const parts = keepOnly(d.parts, isPlainObject, lose).filter((p) => {
      if (typeof p.id === 'string') return true;
      values++;
      return false;
    });
    if (parts.length !== d.parts.length) d.parts = parts;
    for (const p of parts) {
      if (fixString(p, 'kind', true)) values++;
      for (const f of ['name', 'side', 'pattern', 'feed']) if (fixString(p, f)) values++;
      for (const [f, range] of [['x', [0, 10_000]], ['y', [0, 100_000]], ['rows', [1, 64]], ['watts', ANY]] as const) if (fixNumber(p, f, range as never)) values++;
      if (p.hotSwap !== undefined && typeof p.hotSwap !== 'boolean') {
        delete p.hotSwap;
        values++;
      }
    }
  };
  for (const d of list('devices')) {
    if (!isTypeKey(d.type as string)) {
      d.type = 'generic';
      values++;
    }
    cleanPorts(d);
    cleanParts(d);
  }
  if (doc.portLayouts !== undefined) {
    if (!Array.isArray(doc.portLayouts)) values++;
    doc.portLayouts = keepOnly(Array.isArray(doc.portLayouts) ? doc.portLayouts : [], isPlainObject, lose).filter((l) => typeof l.id === 'string');
    for (const l of list('portLayouts')) {
      if (fixString(l, 'name', true)) values++;
      if (typeof l.type !== 'string' || !isTypeKey(l.type)) {
        l.type = 'generic';
        values++;
      }
      cleanPorts(l);
      cleanParts(l);
      l.interfaces ??= [];
      l.parts ??= [];
    }
  }
  if (doc.joinChoices !== undefined) {
    const choices = isPlainObject(doc.joinChoices) ? Object.entries(doc.joinChoices) : [];
    const kept = choices.filter(([, v]) => typeof v === 'string');
    if (!isPlainObject(doc.joinChoices) || kept.length !== choices.length) values++;
    doc.joinChoices = Object.fromEntries(kept);
  }

  for (const l of list('links')) {
    if (l.waypoints === undefined) continue;
    if (!Array.isArray(l.waypoints)) {
      delete l.waypoints;
      values++;
      continue;
    }
    const pts = l.waypoints.filter(finitePoint);
    if (pts.length !== l.waypoints.length) {
      l.waypoints = pts;
      values++;
    }
    for (const p of pts as Record<string, unknown>[]) {
      for (const f of ['x', 'y']) if (fixNumber(p, f, [-MAX_COORD, MAX_COORD])) geometry++;
    }
  }

  for (const o of list('objects')) {
    if (o.kind !== 'text') continue;
    o.blocks = cleanBlocks(o.blocks as unknown[], lose);
    if (o.leader !== undefined) {
      const leader = o.leader;
      const ok =
        isPlainObject(leader) &&
        typeof leader.dash === 'string' &&
        toFinite(leader.width) !== undefined;
      if (!ok) {
        delete o.leader;
        values++;
      } else {
        if (fixNumber(leader, 'width', ANY)) values++;
        if (!isSafeColor(leader.color)) {
          leader.color = '#2563eb';
          colors++;
        }
      }
    }
    const anchor = o.anchor;
    if (anchor !== undefined && anchor !== null) {
      const ok =
        isPlainObject(anchor) &&
        ((anchor.type === 'device' && typeof anchor.id === 'string') ||
          (anchor.type === 'point' && finitePoint(anchor)));
      if (!ok) {
        o.anchor = null;
        values++;
      }
    }
  }

  const warnings: string[] = [];
  const say = (n: number, one: string, many: string, was: string, were = was) => {
    if (n > 0) warnings.push(`${plural(n, one, many)} ${n === 1 ? was : were}`);
  };
  say(remoteImages, 'image', 'images', 'linked to an outside address was removed', 'linked to an outside address were removed');
  say(badImages, 'image', 'images', 'that was not stored in the file was removed', 'that were not stored in the file were removed');
  say(rackHeights, 'rack height', 'rack heights', `was limited to ${MAX_RACK_UNITS}U`, `were limited to ${MAX_RACK_UNITS}U`);
  say(geometry, 'position or size', 'positions or sizes', 'was out of range and was limited', 'were out of range and were limited');
  say(colors, 'colour', 'colours', 'could not be used and was reset', 'could not be used and were reset');
  say(values, 'setting', 'settings', 'could not be read and was reset', 'could not be read and were reset');
  return {
    warnings,
    repairs: remoteImages + badImages + rackHeights + geometry + colors + values,
  };
}

/**
 * One plain sentence for the notice shown after a load that repaired something:
 * "Opened with 2 repairs: 1 image linked to an outside address was removed;
 * 1 rack height was limited to 1000U." Null when nothing was repaired.
 */
export function loadRepairSummary(
  result: { warnings?: string[]; repairs?: number },
  verb = 'Opened',
): string | null {
  const warnings = result.warnings ?? [];
  if (warnings.length === 0) return null;
  const n = result.repairs ?? warnings.length;
  const MAX = 3;
  const shown = warnings.slice(0, MAX);
  if (warnings.length > MAX) shown.push(`and ${warnings.length - MAX} more kinds of repair`);
  return `${verb} with ${plural(n, 'repair', 'repairs')}: ${shown.join('; ')}.`;
}
