/**
 * A design by site: which devices stand together, and what joins one place to the next. The
 * person chooses what counts as a place (a site, building, floor or room). Pure.
 *
 * A device is where Locations says, else where its rack is, else where its free-text location
 * or its rack's old site name points. That is the same answer "Color by: Site" gives.
 */
import { placeFinder } from './colourBy';
import { LOCATION_KINDS, indexLocations, locationChain } from './location';
import { isParked } from './parked';
import type { CanvasObject, Device, Link, Location, LocationKind, NexMapDocument, Severity, ValidationIssue } from './types';

export type SiteLevel = Exclude<LocationKind, 'row'>;

export const SITE_LEVELS: readonly { key: SiteLevel; one: string; many: string; none: string }[] = [
  { key: 'site', one: 'Site', many: 'Sites', none: 'No site' },
  { key: 'building', one: 'Building', many: 'Buildings', none: 'No building' },
  { key: 'floor', one: 'Floor', many: 'Floors', none: 'No floor' },
  { key: 'room', one: 'Room', many: 'Rooms', none: 'No room' },
];
export const levelInfo = (level: SiteLevel) => SITE_LEVELS.find((l) => l.key === level)!;

/** The key of the devices that are in no place at all. */
export const NO_SITE = '';

export interface Site {
  key: string;
  /** Unambiguous: two floors called "Floor 1" also say which building. */
  name: string;
  /** The place in Locations; absent when only free text names it. */
  locationId?: string;
  /** On the network diagram. */
  devices: Device[];
  /** In its racks and not on the diagram. */
  racked: Device[];
}

export type SiteScene = Pick<NexMapDocument, 'devices' | 'racks' | 'locations'>;

export interface SitePlan {
  /** By name; the devices without a place come last. */
  sites: Site[];
  /** Device id → the key of its site. Every device has one. */
  siteOf: Map<string, string>;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
export const byName = (a: { name: string }, b: { name: string }): number => collator.compare(a.name, b.name);

/** The place a device counts under: the deepest one no finer than asked, else the outermost. */
const pickAt = (level: SiteLevel) => {
  const rank = LOCATION_KINDS.indexOf(level);
  return (chain: readonly Location[]) =>
    [...chain].reverse().find((l) => LOCATION_KINDS.indexOf(l.kind) <= rank) ?? chain[0];
};

export function sitesOf(scene: SiteScene, level: SiteLevel): SitePlan {
  const find = placeFinder(scene, pickAt(level));
  const byId = indexLocations(scene.locations);
  const made = new Map<string, Site>();
  const siteOf = new Map<string, string>();
  const none: Site = { key: NO_SITE, name: levelInfo(level).none, devices: [], racked: [] };
  for (const d of scene.devices) {
    const at = find(d)[0];
    let site = at ? made.get(at.key) : none;
    if (!site) {
      const id = at!.key.startsWith('loc:') ? at!.key.slice(4) : undefined;
      site = { key: at!.key, name: at!.label, ...(id ? { locationId: id } : {}), devices: [], racked: [] };
      made.set(at!.key, site);
    }
    (isParked(d) ? site.racked : site.devices).push(d);
    siteOf.set(d.id, site.key);
  }
  const sites = [...made.values()];
  // The same name twice: say where each is. If that doesn't tell them apart either, number them.
  const twice = (of: readonly Site[]) => {
    const n = new Map<string, number>();
    for (const s of of) n.set(s.name.toLowerCase(), (n.get(s.name.toLowerCase()) ?? 0) + 1);
    return (s: Site) => n.get(s.name.toLowerCase())! > 1;
  };
  const shared = twice(sites);
  for (const s of sites.filter(shared)) {
    const { chain } = locationChain(scene.locations, s.locationId, byId);
    if (chain.length > 1) s.name = chain.map((l) => l.name.trim() || 'Unnamed').join(', ');
  }
  const still = twice(sites);
  const seen = new Map<string, number>();
  for (const s of sites.filter(still)) {
    const k = s.name.toLowerCase();
    const n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    if (n > 1) s.name = `${s.name} (${n})`;
  }
  sites.sort(byName);
  if (none.devices.length + none.racked.length > 0) sites.push(none);
  return { sites, siteOf };
}

/** The level that says most: the first that tells at least two places apart, else sites. */
export function usefulLevel(scene: SiteScene): SiteLevel {
  return SITE_LEVELS.find((l) => sitesOf(scene, l.key).sites.filter((s) => s.key !== NO_SITE).length > 1)?.key ?? 'site';
}

export interface SiteCard extends Site {
  /** Everything found about its devices and the links that touch it. */
  findings: number;
  worst: { severity: Severity; message: string } | null;
  /** Other places its links go to, most links first. */
  links: { key: string; name: string; count: number }[];
}

const RANK: Record<Severity, number> = { info: 0, warn: 1, error: 2, critical: 3 };

/** Each site as one card: how many devices, the worst finding, and what it is linked to. */
export function siteCards({ sites, siteOf }: SitePlan, links: readonly Link[], issues: readonly ValidationIssue[]): SiteCard[] {
  const cards = new Map(sites.map((s): [string, SiteCard] => [s.key, { ...s, findings: 0, worst: null, links: [] }]));
  const linkEnds = new Map<string, [string, string]>();
  const counts = new Map<string, Map<string, number>>();
  for (const l of links) {
    const [a, b] = [siteOf.get(l.sourceId), siteOf.get(l.targetId)];
    if (a === undefined || b === undefined) continue;
    linkEnds.set(l.id, [a, b]);
    if (a === b) continue;
    for (const [from, to] of [[a, b], [b, a]] as const) {
      const m = counts.get(from) ?? counts.set(from, new Map()).get(from)!;
      m.set(to, (m.get(to) ?? 0) + 1);
    }
  }
  for (const issue of issues) {
    const at = new Set(issue.objectIds.flatMap((id) => siteOf.get(id) ?? linkEnds.get(id) ?? []));
    for (const key of at) {
      const card = cards.get(key);
      if (!card) continue;
      card.findings++;
      if (!card.worst || RANK[issue.severity] > RANK[card.worst.severity]) card.worst = { severity: issue.severity, message: issue.message };
    }
  }
  for (const [key, to] of counts)
    cards.get(key)!.links = [...to]
      .map(([k, count]) => ({ key: k, name: cards.get(k)!.name, count }))
      .sort((a, b) => b.count - a.count || byName(a, b));
  return [...cards.values()];
}

/** The links that leave a site, with both ends, for "where does this go on". */
export function linksOut(plan: SitePlan, links: readonly Link[], key: string): { link: Link; here: string; there: string; site: string }[] {
  return links.flatMap((link) => {
    const [a, b] = [plan.siteOf.get(link.sourceId), plan.siteOf.get(link.targetId)];
    if (a === undefined || b === undefined || a === b) return [];
    if (a === key) return [{ link, here: link.sourceId, there: link.targetId, site: b }];
    if (b === key) return [{ link, here: link.targetId, there: link.sourceId, site: a }];
    return [];
  });
}

const middle = (b: { x: number; y: number; width: number; height: number }) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
const holds = (z: { x: number; y: number; width: number; height: number }, p: { x: number; y: number }, by = 0) =>
  p.x >= z.x - by && p.x <= z.x + z.width + by && p.y >= z.y - by && p.y <= z.y + z.height + by;

/** The site whose frame a zone is, when tidying by site drew it. */
export const frameOf = (o: CanvasObject): string | null => (o.kind === 'shape' && typeof o.extra?.siteFrame === 'string' ? o.extra.siteFrame : null);

/** The notes, zones and pictures that go with these devices: round them, about them, or among them. */
export function objectsWith(devices: readonly Device[], objects: readonly CanvasObject[], key: string): CanvasObject[] {
  if (devices.length === 0) return [];
  const ids = new Set(devices.map((d) => d.id));
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const d of devices) {
    x0 = Math.min(x0, d.x);
    y0 = Math.min(y0, d.y);
    x1 = Math.max(x1, d.x + d.width);
    y1 = Math.max(y1, d.y + d.height);
  }
  const box = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  return objects.filter((o) => {
    const frame = frameOf(o);
    if (frame !== null) return frame === key;
    if (o.kind === 'text') {
      if (o.rackScope) return false;
      if (o.anchor?.type === 'device') return ids.has(o.anchor.id);
      return holds(box, middle(o), 80);
    }
    if (o.kind === 'shape') return devices.some((d) => holds(o, middle(d)));
    return holds(o, middle(box)) || holds(box, middle(o));
  });
}
