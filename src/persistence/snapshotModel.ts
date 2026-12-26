/**
 * Version history: the pure half. What a stored version is, how it is labelled and
 * grouped, its miniature, and which versions are dropped when space runs short.
 * The IndexedDB glue is in snapshotDb.ts, the operations in snapshots.ts.
 */
import type { NexMapDocument } from '@/model/types';
import { designerFor } from '@/model/projectKind';
import { PICTURE_KIND } from '@/pictures/stored';
import { describeWork } from './draft';

/** Why a version was taken. `named` = the user asked for it. */
export type SnapshotReason =
  | 'named'
  | 'auto'
  | 'opened'
  | 'before-import'
  | 'before-nextext'
  | 'before-template'
  | 'before-fixes'
  | 'before-restore';

const REASON_LABEL: Record<SnapshotReason, string> = {
  named: 'Saved version',
  auto: 'While editing',
  opened: 'When opened',
  'before-import': 'Before an import',
  'before-nextext': 'Before applying NexText',
  'before-template': 'Before adding a template',
  'before-fixes': 'Before automatic fixes',
  'before-restore': 'Before a restore',
};

/** A drawing small enough to keep with the list: rounded canvas coordinates only. */
export interface Miniature {
  /** x, y, width, height */
  view: [number, number, number, number];
  /** Zones and shapes, or rack outlines: x, y, w, h */
  frames: [number, number, number, number][];
  lines: [number, number, number, number][];
  /** Devices: x, y, w, h */
  nodes: [number, number, number, number][];
}

/** Everything the list needs, stored apart from the (much larger) document. */
export interface SnapshotMeta {
  id: string;
  projectId: string;
  createdAt: string;
  reason: SnapshotReason;
  /** Set once the user names it. Named versions are never dropped automatically. */
  name?: string;
  /** "12 devices · 14 links" */
  holds: string;
  /** Compressed bytes. */
  size: number;
  /** Fingerprint of the stored bytes: an unchanged design isn't stored twice. */
  hash: string;
  /** Pictures of the project's logo, stored once for all versions that have them. */
  pictures?: { key: string; size: number }[];
  mini: Miniature;
  /** Cached "what changed", valid only while `since` is still the version before it. */
  changes?: { since: string; text: string };
}

export const isNamed = (m: SnapshotMeta): boolean => !!m.name;

export const MAX_NAME = 80;
/** One line, no control characters, bounded. Empty means "no name". */
export function cleanName(raw: string): string {
  return [...raw]
    .map((c) => (c.charCodeAt(0) < 32 ? ' ' : c))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_NAME);
}

export function versionTitle(m: SnapshotMeta): string {
  return m.name || REASON_LABEL[m.reason] || 'Version';
}

export function newestFirst(all: readonly SnapshotMeta[]): SnapshotMeta[] {
  return [...all].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

// ---------- fingerprint ----------

/** FNV-1a over the bytes, plus the length. Only ever compared with this device's own versions. */
export function fingerprint(bytes: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i]!, 0x01000193);
  return `${(h >>> 0).toString(16)}-${bytes.length}`;
}

// ---------- pictures ----------

/** Keys of pictures begin with this, so they can't be mistaken for a version's document. */
export const PICTURE_KEY = 'picture:';
/** Shorter ones aren't worth the trouble. */
const WORTH_SHARING = 2000;
const keys = new WeakMap<object, string>();

function keyOf(href: string): string {
  let [a, b] = [0x811c9dc5, 0x5bd1e995];
  for (let i = 0; i < href.length; i++) {
    const c = href.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x0100019d);
  }
  return `${PICTURE_KEY}${(a >>> 0).toString(16)}-${(b >>> 0).toString(16)}-${href.length}`;
}

/**
 * The design without the pictures of its logo, and those pictures: fifty versions of a project
 * then hold its logo once, not fifty times.
 */
export function setPicturesAside(doc: NexMapDocument): { doc: NexMapDocument; pictures: Map<string, string> } {
  const pictures = new Map<string, string>();
  if (!Array.isArray(doc.assets)) return { doc, pictures };
  const assets = doc.assets.map((a) => {
    const entry = a as { kind?: unknown; href?: unknown } | null;
    if (entry?.kind !== PICTURE_KIND || typeof entry.href !== 'string' || entry.href.length < WORTH_SHARING) return a;
    let key = keys.get(entry);
    if (!key) keys.set(entry, (key = keyOf(entry.href)));
    pictures.set(key, entry.href);
    return { ...entry, href: key };
  });
  return pictures.size > 0 ? { doc: { ...doc, assets }, pictures } : { doc, pictures };
}

/** The pictures a stored version names, as they stand in its text. */
export const picturesNamed = (text: string): string[] => [...new Set([...text.matchAll(/"(picture:[0-9a-f]+-[0-9a-f]+-\d+)"/g)].map((m) => m[1]!))];

// ---------- retention ----------

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export interface Limits {
  /** Automatic versions kept per project. */
  maxAutomatic: number;
  /** Compressed bytes across every project. */
  maxBytes: number;
  /** The newest automatic versions of the open project that survive the size cap. */
  keepNewest: number;
}

export const LIMITS: Limits = {
  maxAutomatic: 50,
  maxBytes: 60 * 1024 * 1024,
  keepNewest: 3,
};

/** Named versions a project may hold. They're never dropped, so the user decides. */
export const MAX_NAMED = 100;

/**
 * Which versions to drop, given everything stored. Named ones never go. Automatic
 * ones thin out with age (all of the last day, then one an hour for a week, then
 * one a day), then by count, then oldest-first across projects by total size.
 */
export function planPrune(
  all: readonly SnapshotMeta[],
  projectId: string,
  now: number,
  limits: Limits = LIMITS,
): string[] {
  const drop = new Set<string>();
  const autos = newestFirst(all.filter((m) => !isNamed(m)));

  const slots = new Set<string>();
  const perProject = new Map<string, number>();
  for (const m of autos) {
    const at = Date.parse(m.createdAt);
    const age = now - at;
    const n = perProject.get(m.projectId) ?? 0;
    if (age > DAY) {
      const slot = `${m.projectId}|${age > 7 * DAY ? `d${Math.floor(at / DAY)}` : `h${Math.floor(at / HOUR)}`}`;
      if (slots.has(slot)) {
        drop.add(m.id);
        continue;
      }
      slots.add(slot);
    }
    if (n >= limits.maxAutomatic) drop.add(m.id);
    else perProject.set(m.projectId, n + 1);
  }

  // A picture counts once, and until the last version that has it goes.
  const pictures = new Map(all.flatMap((m) => (m.pictures ?? []).map((p) => [p.key, p.size] as const)));
  let total = all.reduce((sum, m) => sum + (drop.has(m.id) ? 0 : m.size), 0) + [...pictures.values()].reduce((a, b) => a + b, 0);
  if (total > limits.maxBytes) {
    const left = autos.filter((m) => !drop.has(m.id));
    const safe = new Set(
      left
        .filter((m) => m.projectId === projectId)
        .slice(0, limits.keepNewest)
        .map((m) => m.id),
    );
    for (const m of left.reverse()) {
      if (total <= limits.maxBytes) break;
      if (safe.has(m.id)) continue;
      drop.add(m.id);
      total -= m.size;
    }
  }
  return [...drop];
}

/** The older half of the automatic versions: what goes when the browser is out of space. */
export function oldestHalf(all: readonly SnapshotMeta[]): string[] {
  const autos = newestFirst(all.filter((m) => !isNamed(m)));
  return autos.slice(Math.floor(autos.length / 2)).map((m) => m.id);
}

// ---------- miniature ----------

const MAX_MARKS = 300;
/** At most `max` items, evenly spread, so a big design keeps its overall shape. */
function sample<T>(list: readonly T[], max: number): readonly T[] {
  if (list.length <= max) return list;
  // The golden-ratio offset keeps a grid from collapsing into stripes.
  return Array.from(
    { length: max },
    (_, i) => list[Math.floor(((i + ((i * 0.618034) % 1)) * list.length) / max)]!,
  );
}
const r = (n: number) => (Number.isFinite(n) ? Math.round(n) : 0);

/** Reduce a design to a few hundred boxes and lines for the version list. */
export function miniature(doc: NexMapDocument): Miniature {
  const frames: Miniature['frames'] = [];
  const lines: Miniature['lines'] = [];
  const nodes: Miniature['nodes'] = [];

  if (designerFor(doc) === 'rack') {
    // Racks side by side, one unit = 10 tall, standing on the same floor.
    const racks = doc.racks.slice(0, 8);
    const tallest = Math.max(1, ...racks.map((k) => k.ruHeight));
    racks.forEach((rack, i) => {
      const x = i * 230;
      const floor = tallest * 10;
      frames.push([x, r(floor - rack.ruHeight * 10), 190, r(rack.ruHeight * 10)]);
      for (const d of doc.devices) {
        if (d.rackId !== rack.id || d.ru == null || nodes.length >= MAX_MARKS) continue;
        const h = Math.max(1, d.ruSpan ?? 1) * 10;
        nodes.push([x + 10, r(floor - (d.ru - 1) * 10 - h + 1), 170, r(h - 2)]);
      }
    });
  } else {
    const centre = new Map<string, [number, number]>();
    for (const d of doc.devices) centre.set(d.id, [d.x + d.width / 2, d.y + d.height / 2]);
    for (const o of doc.objects ?? []) {
      if (frames.length >= MAX_MARKS || (o.kind === 'text' && o.rackScope)) continue;
      frames.push([r(o.x), r(o.y), r(o.width), r(o.height)]);
    }
    for (const l of sample(doc.links, MAX_MARKS)) {
      const a = centre.get(l.sourceId);
      const b = centre.get(l.targetId);
      if (a && b) lines.push([r(a[0]), r(a[1]), r(b[0]), r(b[1])]);
    }
    for (const d of sample(doc.devices, MAX_MARKS))
      nodes.push([r(d.x), r(d.y), r(d.width), r(d.height)]);
  }

  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const [x, y, w, h] of [...frames, ...nodes]) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x + w);
    y1 = Math.max(y1, y + h);
  }
  if (x0 === Infinity) return { view: [0, 0, 100, 66], frames, lines, nodes };
  const pad = Math.max(10, Math.max(x1 - x0, y1 - y0) * 0.06);
  return {
    view: [r(x0 - pad), r(y0 - pad), r(x1 - x0 + pad * 2), r(y1 - y0 + pad * 2)],
    frames,
    lines,
    nodes,
  };
}

// ---------- describing ----------

export function makeMeta(
  doc: NexMapDocument,
  bytes: Uint8Array,
  opts: { id: string; reason: SnapshotReason; name?: string; createdAt: string },
): SnapshotMeta {
  return {
    id: opts.id,
    projectId: doc.project.id,
    createdAt: opts.createdAt,
    reason: opts.reason,
    ...(opts.name ? { name: opts.name } : {}),
    holds: describeWork(doc) || 'Empty design',
    size: bytes.length,
    hash: fingerprint(bytes),
    mini: miniature(doc),
  };
}

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

/** Day headings for a newest-first list: Today, Yesterday, then the date. */
export function groupByDay(
  list: readonly SnapshotMeta[],
  now: Date = new Date(),
): { label: string; items: SnapshotMeta[] }[] {
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const groups: { key: string; label: string; items: SnapshotMeta[] }[] = [];
  for (const m of list) {
    const d = new Date(m.createdAt);
    const key = dayKey(d);
    const last = groups[groups.length - 1];
    if (last?.key === key) {
      last.items.push(m);
      continue;
    }
    const label =
      key === dayKey(now)
        ? 'Today'
        : key === dayKey(yesterday)
          ? 'Yesterday'
          : d.toLocaleDateString([], {
              weekday: 'short',
              day: 'numeric',
              month: 'short',
              ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
            });
    groups.push({ key, label, items: [m] });
  }
  return groups.map(({ label, items }) => ({ label, items }));
}

export function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
