/**
 * "Network documentation": the as-built document an IT person hands to a client, an
 * auditor or the next admin. ONE section model (`buildNetworkDoc`) feeds two renderers
 * (Markdown, standalone HTML), so the two can never disagree about what the design holds.
 *
 * Pure and deterministic: same input, byte-identical output (the caller passes the date;
 * ids are slugified titles). Nothing here touches the network: the HTML carries inline CSS
 * only, no script and no external reference, in keeping with NexMap's local-only promise.
 * Analysis is never re-implemented; health, SPOFs, IP usage, validation and rules are all
 * read from the modules that own them.
 */
import { analyzeHealth, soundness } from '@/lib/health';
import { isParked } from '@/model/parked';
import { subnetUsage, usableHostRange } from '@/lib/ipam';
import { parseCidr, parseIpv4, stripPrefix } from '@/lib/ipcidr';
import { parseVlanList } from '@/model/colourBy';
import type { Brand } from '@/model/logo';
import { defaultDeviceName } from '@/model/schema';
import { projectSides } from '@/model/projectKind';
import type {
  Device,
  DeviceType,
  Interface,
  NexMapDocument,
  Rack,
  Subnet,
} from '@/model/types';
import { severityRank, validate } from '@/model/validate';
import { areaFacts, factLines, rackAreas, runsOut, type AreaIndex, type RackArea } from '@/rack/areas';
import { moduleName } from '@/model/modules';
import { cableScheduleRows, LENGTH_UNKNOWN } from '@/rack/buildRackSvg';
import { slotOf, topU } from '@/rack/rackModel';
import { isBracket, isOnWall, whereItIs } from '@/rack/wall';
import { findSpofs } from '@/sim/resilience';
import {
  buildRulesReport,
  documentRules,
  hasDeclaredRules,
  rulesVerdict,
} from './rulesReport';
import type { RulesReportInput } from './rulesReport';
import { logoForPage } from './logoArt';
import { leaveOut, leftOutText, shownPairs, withoutFindings, type LeftOut } from './leftOut';

/** The slice of a validation issue the document reads (so callers can pass their own). */
export interface ValidationIssueLike {
  severity: 'info' | 'warn' | 'error' | 'critical';
  message: string;
  objectIds: readonly string[];
}

export interface NetworkDocInput {
  doc: NexMapDocument;
  /** Validation issues already computed by the app; if omitted, computed via `validate`. */
  issues?: readonly ValidationIssueLike[];
  /** Declared rules; defaults to the document's own when omitted. */
  rules?: RulesReportInput;
  /** Layers to leave out. What is on them isn't named, and the document says that it is missing. */
  hiddenLayers?: ReadonlySet<string>;
  /** ISO date string shown in the header; the caller passes it so output is deterministic. */
  date: string;
  /**
   * Inline SVG of the diagram. It is embedded by `networkDocToHtml` (via its `opts`), never
   * stored in the section model, so Markdown can't carry it. Accepted here so one object
   * can describe the whole export.
   */
  diagramSvg?: string;
}

export interface DocTable {
  columns: string[];
  rows: string[][];
}

export interface DocSection {
  id: string;
  title: string;
  intro?: string;
  paragraphs?: string[];
  bullets?: string[];
  table?: DocTable;
  subsections?: DocSection[];
}

export interface NetworkDoc {
  title: string;
  subtitle: string;
  sections: DocSection[];
}

/** The port map lists at most this many devices; the rest are counted in a note. */
const PORT_MAP_DEVICE_CAP = 200;

// Fixed locale so ordering never depends on the viewer's machine (determinism).
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const cmp = (a: string, b: string): number => collator.compare(a, b);

const plural = (n: number, word: string, many = `${word}s`): string =>
  `${n} ${n === 1 ? word : many}`;

// ---------------------------------------------------------------------------------------
// Section model
// ---------------------------------------------------------------------------------------

/** Mints slug ids, de-duplicated with -2, -3 across the whole document. */
function createIdMint(): (title: string) => string {
  const used = new Set<string>();
  return (title) => {
    const base =
      title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'section';
    let id = base;
    for (let n = 2; used.has(id); n += 1) id = `${base}-${n}`;
    used.add(id);
    return id;
  };
}

const CATEGORY_OF: Partial<Record<DeviceType, string>> = {
  router: 'Network',
  switch: 'Network',
  firewall: 'Network',
  'access-point': 'Network',
  'wireless-controller': 'Network',
  'load-balancer': 'Network',
  modem: 'Network',
  isp: 'Network',
  'internet-gateway': 'Network',
  'nat-gateway': 'Network',
  'vpn-gateway': 'Network',
  server: 'Compute',
  vm: 'Compute',
  container: 'Compute',
  k8s: 'Compute',
  storage: 'Storage',
  nas: 'Storage',
  'managed-db': 'Storage',
  'object-storage': 'Storage',
  'end-user': 'Endpoints',
  laptop: 'Endpoints',
  'ip-phone': 'Endpoints',
  mobile: 'Endpoints',
  printer: 'Endpoints',
  camera: 'Endpoints',
  iot: 'Endpoints',
  cloud: 'Cloud',
  vpc: 'Cloud',
  'cloud-subnet': 'Cloud',
  'route-table': 'Cloud',
  'security-group': 'Cloud',
  rack: 'Rack and power',
  'patch-panel': 'Rack and power',
  ups: 'Rack and power',
};
const CATEGORY_ORDER = [
  'Network',
  'Compute',
  'Storage',
  'Endpoints',
  'Cloud',
  'Rack and power',
  'Other',
];

/** An address bound to a device: its management IP, or one interface's IP. */
interface AddressUse {
  ip: string;
  /** Unsigned int, or null when the text isn't a valid IPv4 address. */
  value: number | null;
  device: string;
  port: string;
}

function collectAddresses(devices: readonly Device[]): AddressUse[] {
  const out: AddressUse[] = [];
  const add = (raw: string | undefined, device: string, port: string) => {
    const ip = raw ? stripPrefix(raw) : '';
    if (!ip) return;
    out.push({ ip, value: parseIpv4(ip), device, port });
  };
  for (const d of devices) {
    add(d.managementIp, d.name, 'Management');
    for (const i of d.interfaces ?? []) add(i.ip, d.name, i.name);
  }
  return out;
}

const byAddress = (a: AddressUse, b: AddressUse): number => {
  if (a.value !== null && b.value !== null && a.value !== b.value)
    return a.value - b.value;
  if ((a.value === null) !== (b.value === null)) return a.value === null ? 1 : -1;
  if (a.value === null) {
    const c = cmp(a.ip, b.ip);
    if (c) return c;
  }
  return cmp(a.device, b.device) || cmp(a.port, b.port);
};

const addressRows = (list: readonly AddressUse[]): string[][] =>
  [...list].sort(byAddress).map((a) => [a.ip, a.device, a.port]);

interface ParsedSubnet {
  subnet: Subnet;
  network: number;
  prefix: number;
  mask: number;
}

/** The most specific subnet containing the address, if any. */
function subnetFor(
  value: number,
  subnets: readonly ParsedSubnet[],
): ParsedSubnet | undefined {
  let best: ParsedSubnet | undefined;
  for (const s of subnets) {
    if ((value & s.mask) >>> 0 !== s.network) continue;
    if (!best || s.prefix > best.prefix) best = s;
  }
  return best;
}

/** Two sentences for the summary, when something was left out. */
const leftOutNote = (left: LeftOut): string =>
  `Left out: ${leftOutText(left)} on hidden layers. The lists and counts are without them. The space, power and addresses that they take are counted, and the design is judged with them.`;

function summarySection(
  { doc, date, left }: { doc: NexMapDocument; date: string; left: LeftOut | null },
  mint: (t: string) => string,
  facts: {
    sites: number;
    /** There is a diagram, so weak points can be spoken of. */
    topology: boolean;
    spofCount: number;
    errors: number;
    warnings: number;
    infos: number;
    empty: boolean;
  },
): DocSection {
  const name = doc.project.name.trim() || 'Untitled project';
  const section: DocSection = { id: mint('Summary'), title: 'Summary' };
  const bullets = [`Project: ${name}`, `Date: ${date}`];
  if (facts.empty) {
    section.paragraphs = [
      left
        ? 'Everything in this design is on hidden layers.'
        : 'This design is empty: no devices, links, subnets, VLANs or racks have been added yet.',
      ...(left ? [leftOutNote(left)] : []),
    ];
    section.bullets = bullets;
    return section;
  }
  const lead: string[] = [];
  const devicePart = plural(doc.devices.length, 'device');
  lead.push(
    facts.sites > 0 ? `${devicePart} across ${plural(facts.sites, 'site')}` : devicePart,
  );
  if (doc.links.length) lead.push(plural(doc.links.length, 'link'));
  if (doc.subnets.length) lead.push(plural(doc.subnets.length, 'subnet'));
  if (doc.vlans.length) lead.push(plural(doc.vlans.length, 'VLAN'));
  if (doc.racks.length) lead.push(plural(doc.racks.length, 'rack'));
  const sentences = [`${lead.join(', ')}.`];
  if (facts.topology) sentences.push(
    facts.spofCount > 0
      ? `${plural(facts.spofCount, 'single point of failure', 'single points of failure')}.`
      : left
        ? 'No single points of failure found in what is shown.'
        : 'No single points of failure found.',
  );
  const review: string[] = [];
  if (facts.errors) review.push(plural(facts.errors, 'error'));
  if (facts.warnings) review.push(plural(facts.warnings, 'warning'));
  if (facts.infos) review.push(plural(facts.infos, 'note'));
  sentences.push(
    review.length ? `${review.join(' and ')} to review.` : left ? 'No validation issues in what is shown.' : 'No validation issues.',
  );
  section.paragraphs = [sentences.join(' '), ...(left ? [leftOutNote(left)] : [])];

  bullets.push(`Devices: ${doc.devices.length}`, `Links: ${doc.links.length}`);
  bullets.push(
    `Subnets: ${doc.subnets.length}`,
    `VLANs: ${doc.vlans.length}`,
    `Racks: ${doc.racks.length}`,
  );
  section.bullets = bullets;

  if (doc.devices.length) {
    const counts = new Map<string, number>();
    for (const d of doc.devices) {
      const c = CATEGORY_OF[d.type] ?? 'Other';
      counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    section.table = {
      columns: ['Device category', 'Count'],
      rows: CATEGORY_ORDER.filter((c) => counts.has(c)).map((c) => [
        c,
        String(counts.get(c)),
      ]),
    };
  }
  return section;
}

/** Judged on the whole design; what is on hidden layers is not named. */
function healthSection(
  whole: NexMapDocument,
  doc: NexMapDocument,
  mint: (t: string) => string,
): { section: DocSection; spofs: number } {
  const health = analyzeHealth(whole.devices, whole.links);
  const said = soundness(health.score, whole.devices.filter((d) => !isParked(d)), whole.links);
  const all = findSpofs(whole.devices, whole.links);
  const section: DocSection = { id: mint('Health and risks'), title: 'Health and risks' };
  const nameOf = new Map(doc.devices.map((d) => [d.id, d]));
  const spofs = all.filter((s) => nameOf.has(s.deviceId));
  section.paragraphs = [
    `Network health score: ${health.score} out of 100 (100 means no topology problems found). ${said.word}. ${said.says ?? ''}`.trim(),
  ];
  if (doc !== whole) section.paragraphs.push('Judged with everything in the design. Weak points on hidden layers are not listed.');
  const critical = doc === whole ? health.criticalLinkPairs : shownPairs(health.criticalLinkPairs, doc.links);
  const bullets: string[] = [];
  if (health.componentCount > 1) {
    bullets.push(
      `The connected devices form ${health.componentCount} separate groups with no path between them.`,
    );
  }
  if (critical.length) {
    bullets.push(
      `${plural(critical.length, 'link')} with no backup: losing any one of them splits the network.`,
    );
  }
  if (health.scanDerived) {
    bullets.push(
      'Some links were inferred from a scan rather than confirmed, so read these results with caution.',
    );
  }
  if (bullets.length) section.bullets = bullets;
  if (spofs.length === 0) {
    section.intro = all.length
      ? 'None of the devices shown here is a single point of failure.'
      : 'No single points of failure were found: no one device takes others off the network when it fails.';
  } else {
    section.intro = `${plural(spofs.length, 'single point of failure', 'single points of failure')}, worst first. Each is a device whose failure cuts other devices off.`;
    section.table = {
      columns: ['Device', 'Type', 'Devices isolated if it fails'],
      rows: spofs.map((s) => {
        const d = nameOf.get(s.deviceId);
        return [
          d?.name ?? s.deviceId,
          d ? defaultDeviceName(d.type) : '',
          String(s.isolates),
        ];
      }),
    };
  }
  return { section, spofs: spofs.length };
}

const INVENTORY_COLUMNS = [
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
];

function inventorySection(
  devices: readonly Device[],
  mint: (t: string) => string,
): DocSection {
  const section: DocSection = { id: mint('Device inventory'), title: 'Device inventory' };
  const row = (d: Device): string[] => [
    d.name,
    defaultDeviceName(d.type),
    d.vendor ?? '',
    d.model ?? '',
    d.role ?? '',
    d.location ?? '',
    d.managementIp ?? '',
    d.status ?? 'active',
    d.serial ?? '',
    d.assetTag ?? '',
  ];
  const sorted = [...devices].sort(
    (a, b) => cmp(a.location ?? '', b.location ?? '') || cmp(a.name, b.name),
  );
  const locations = new Set(sorted.map((d) => (d.location ?? '').trim()));
  section.intro = `${plural(devices.length, 'device')}, sorted by location and then name.`;
  if (locations.size < 2) {
    section.table = { columns: INVENTORY_COLUMNS, rows: sorted.map(row) };
    return section;
  }
  const groups = new Map<string, Device[]>();
  for (const d of sorted) {
    const key = (d.location ?? '').trim();
    const list = groups.get(key);
    if (list) list.push(d);
    else groups.set(key, [d]);
  }
  // The unplaced group goes last so named sites lead.
  const keys = [...groups.keys()].sort((a, b) =>
    a === '' ? 1 : b === '' ? -1 : cmp(a, b),
  );
  section.subsections = keys.map((k) => {
    const list = groups.get(k)!;
    const title = k === '' ? 'No location' : k;
    return {
      id: mint(`Inventory ${title}`),
      title,
      intro: plural(list.length, 'device'),
      table: { columns: INVENTORY_COLUMNS, rows: list.map(row) },
    };
  });
  return section;
}

function ipPlanSection(
  whole: NexMapDocument,
  doc: NexMapDocument,
  mint: (t: string) => string,
): DocSection | null {
  const addresses = collectAddresses(doc.devices);
  if (doc.subnets.length === 0 && addresses.length === 0) return null;
  // Taken all the same: nobody should be told that an address is free when it isn't.
  const shown = new Set(doc.devices.map((d) => d.id));
  const unlisted = collectAddresses(whole.devices.filter((d) => !shown.has(d.id)));
  const parsed: ParsedSubnet[] = [];
  const unparsed: Subnet[] = [];
  for (const s of doc.subnets) {
    const p = parseCidr(s.cidr);
    if (!p) {
      unparsed.push(s);
      continue;
    }
    const mask = p.prefix === 0 ? 0 : (0xffffffff << (32 - p.prefix)) >>> 0;
    parsed.push({ subnet: s, network: p.network, prefix: p.prefix, mask });
  }
  parsed.sort(
    (a, b) =>
      a.network - b.network || a.prefix - b.prefix || cmp(a.subnet.cidr, b.subnet.cidr),
  );

  const taken = new Map<ParsedSubnet, string[]>();
  for (const a of unlisted) {
    const s = a.value === null ? undefined : subnetFor(a.value, parsed);
    if (s) taken.set(s, [...(taken.get(s) ?? []), a.ip]);
  }
  const inSubnet = new Map<ParsedSubnet, AddressUse[]>();
  const outside: AddressUse[] = [];
  for (const a of addresses) {
    const s = a.value === null ? undefined : subnetFor(a.value, parsed);
    if (!s) {
      outside.push(a);
      continue;
    }
    const list = inSubnet.get(s);
    if (list) list.push(a);
    else inSubnet.set(s, [a]);
  }

  const vlanName = new Map(doc.vlans.map((v) => [v.vlanId, v.name]));
  const section: DocSection = { id: mint('IP plan'), title: 'IP plan' };
  const ordered = [...parsed.map((p) => p.subnet), ...unparsed];
  if (ordered.length) {
    section.intro =
      'Each subnet with its capacity. Usable hosts exclude the network and broadcast addresses.';
    if (taken.size) section.paragraphs = ['Used and free count the addresses on hidden layers too. The lists leave them out.'];
    section.table = {
      columns: [
        'Name',
        'CIDR',
        'Gateway',
        'VLAN',
        'Usable hosts',
        'Used',
        'Free',
        '% used',
      ],
      rows: ordered.map((s) => {
        const p = parsed.find((x) => x.subnet === s);
        const used = p ? [...(inSubnet.get(p) ?? []).map((a) => a.ip), ...(taken.get(p) ?? [])] : [];
        const usage = subnetUsage(s.cidr, used, { gateway: s.gateway });
        const range = usableHostRange(s.cidr);
        const vn = s.vlanId === undefined ? '' : vlanName.get(s.vlanId);
        const vlan =
          s.vlanId === undefined ? '' : vn ? `${s.vlanId} (${vn})` : String(s.vlanId);
        return [
          s.name ?? '',
          s.cidr,
          s.gateway ?? '',
          vlan,
          range ? String(range.count) : 'invalid CIDR',
          usage ? String(usage.used) : '',
          usage ? String(usage.free) : '',
          usage ? `${Math.round(usage.utilization * 100)}%` : '',
        ];
      }),
    };
  }

  const subs: DocSection[] = [];
  for (const p of parsed) {
    const list = inSubnet.get(p);
    if (!list?.length) continue;
    const label = p.subnet.name ? `${p.subnet.name} (${p.subnet.cidr})` : p.subnet.cidr;
    subs.push({
      id: mint(`Addresses ${label}`),
      title: label,
      intro: `${plural(list.length, 'address', 'addresses')} in use${taken.has(p) ? `, and ${taken.get(p)!.length} on hidden layers` : ''}.`,
      table: { columns: ['IP address', 'Device', 'Port'], rows: addressRows(list) },
    });
  }
  if (outside.length) {
    subs.push({
      id: mint('Outside any subnet'),
      title: 'Outside any subnet',
      intro:
        'These addresses fall in no declared subnet (or are not valid IPv4 addresses).',
      table: { columns: ['IP address', 'Device', 'Port'], rows: addressRows(outside) },
    });
  }
  if (subs.length) section.subsections = subs;
  return section;
}

function vlanSection(
  doc: NexMapDocument,
  mint: (t: string) => string,
): DocSection | null {
  if (doc.vlans.length === 0) return null;
  const tagged = new Map<number, number>();
  for (const d of doc.devices) {
    for (const i of d.interfaces ?? []) {
      if (i.vlan !== undefined) tagged.set(i.vlan, (tagged.get(i.vlan) ?? 0) + 1);
    }
  }
  const known = new Set(doc.vlans.map((v) => v.vlanId));
  const carried = new Map<number, number>();
  for (const l of doc.links) {
    const ids = new Set([...parseVlanList(l.vlan, known), ...parseVlanList(l.nativeVlan, known)]);
    for (const id of ids) carried.set(id, (carried.get(id) ?? 0) + 1);
  }
  const vlans = [...doc.vlans].sort((a, b) => a.vlanId - b.vlanId || cmp(a.name, b.name));
  return {
    id: mint('VLANs'),
    title: 'VLANs',
    table: {
      columns: ['ID', 'Name', 'Subnets', 'Ports', 'Connections'],
      rows: vlans.map((v) => [
        String(v.vlanId),
        v.name,
        doc.subnets
          .filter((s) => s.vlanId === v.vlanId)
          .map((s) => (s.name ? `${s.name} (${s.cidr})` : s.cidr))
          .join(', '),
        String(tagged.get(v.vlanId) ?? 0),
        String(carried.get(v.vlanId) ?? 0),
      ]),
    },
  };
}

/** Resolves a link's endpoint to a device name and port label. */
function createEndpointResolver(devices: readonly Device[]) {
  const byId = new Map(devices.map((d) => [d.id, d]));
  const ifaces = new Map<string, Interface>();
  for (const d of devices)
    for (const i of d.interfaces ?? []) ifaces.set(`${d.id}\u0000${i.id}`, i);
  return {
    byId,
    ifaceOf: (deviceId: string, ifaceId?: string): Interface | undefined =>
      ifaceId ? ifaces.get(`${deviceId}\u0000${ifaceId}`) : undefined,
    deviceName: (id: string): string => byId.get(id)?.name ?? '(missing device)',
  };
}

function connectionsSection(
  doc: NexMapDocument,
  mint: (t: string) => string,
): DocSection | null {
  if (doc.links.length === 0) return null;
  const r = createEndpointResolver(doc.devices);
  const rows = doc.links.map((l) => {
    const si = r.ifaceOf(l.sourceId, l.sourceIfaceId);
    const ti = r.ifaceOf(l.targetId, l.targetIfaceId);
    const vlan = [l.vlan, l.nativeVlan ? `native ${l.nativeVlan}` : '']
      .filter(Boolean)
      .join(', ');
    return [
      r.deviceName(l.sourceId),
      si?.name ?? l.sourceInterface ?? '',
      r.deviceName(l.targetId),
      ti?.name ?? l.targetInterface ?? '',
      l.bandwidth || si?.speed || ti?.speed || '',
      l.linkType ?? '',
      l.mode ?? '',
      vlan,
      l.circuitId ?? '',
    ];
  });
  rows.sort(
    (a, b) =>
      cmp(a[0]!, b[0]!) || cmp(a[1]!, b[1]!) || cmp(a[2]!, b[2]!) || cmp(a[3]!, b[3]!),
  );
  return {
    id: mint('Connections'),
    title: 'Connections',
    intro: `${plural(rows.length, 'link')}, sorted by the device they start from.`,
    table: {
      columns: [
        'From device',
        'From port',
        'To device',
        'To port',
        'Speed',
        'Type',
        'Mode',
        'VLAN',
        'Circuit ID',
      ],
      rows,
    },
  };
}

function portMapSection(
  doc: NexMapDocument,
  mint: (t: string) => string,
): DocSection | null {
  const withPorts = doc.devices.filter((d) => (d.interfaces?.length ?? 0) > 0);
  if (withPorts.length === 0) return null;
  const r = createEndpointResolver(doc.devices);

  // Far-end descriptions per near-end port, keyed by interface id, plus a label fallback
  // for links that only carry free-text port names.
  const peers = new Map<string, string[]>();
  const push = (key: string, text: string) => {
    const list = peers.get(key);
    if (list) list.push(text);
    else peers.set(key, [text]);
  };
  const portLabel = (deviceId: string, ifaceId?: string, label?: string): string =>
    r.ifaceOf(deviceId, ifaceId)?.name ?? label ?? '';
  const describe = (
    deviceId: string,
    ifaceId?: string,
    label?: string,
    suffix = '',
  ): string => {
    const port = portLabel(deviceId, ifaceId, label);
    return `${r.deviceName(deviceId)}${port ? ` ${port}` : ''}${suffix}`;
  };
  const endKey = (deviceId: string, ifaceId?: string, label?: string): string | null => {
    if (r.ifaceOf(deviceId, ifaceId)) return `${deviceId}\u0000i\u0000${ifaceId}`;
    return label ? `${deviceId}\u0000n\u0000${label.toLowerCase()}` : null;
  };
  for (const l of doc.links) {
    const a = endKey(l.sourceId, l.sourceIfaceId, l.sourceInterface);
    const b = endKey(l.targetId, l.targetIfaceId, l.targetInterface);
    if (a) push(a, describe(l.targetId, l.targetIfaceId, l.targetInterface));
    if (b) push(b, describe(l.sourceId, l.sourceIfaceId, l.sourceInterface));
  }
  for (const c of doc.rackCables ?? []) {
    const a = endKey(c.aEnd.deviceId, c.aEnd.ifaceId);
    const b = endKey(c.bEnd.deviceId, c.bEnd.ifaceId);
    if (a)
      push(a, describe(c.bEnd.deviceId, c.bEnd.ifaceId, undefined, ' (patch cable)'));
    if (b)
      push(b, describe(c.aEnd.deviceId, c.aEnd.ifaceId, undefined, ' (patch cable)'));
  }

  const sorted = [...withPorts].sort((a, b) => cmp(a.name, b.name));
  const shown = sorted.slice(0, PORT_MAP_DEVICE_CAP);
  const section: DocSection = { id: mint('Port map'), title: 'Port map' };
  section.intro = 'Every port on each device, with what it connects to.';
  if (sorted.length > shown.length) {
    section.paragraphs = [
      `Showing the first ${shown.length} of ${sorted.length} devices with ports; ${sorted.length - shown.length} omitted.`,
    ];
  }
  /** What a port is, only where a design says so. */
  const socket = (i: Interface) => [i.kind, moduleName(i)].filter(Boolean).join(', with ');
  section.subsections = shown.map((d) => {
    const said = (d.interfaces ?? []).some(socket);
    return {
    id: mint(`Ports ${d.name}`),
    title: d.name,
    table: {
      columns: ['Port', ...(said ? ['Connector'] : []), 'Speed', 'VLAN', 'IP address', 'Connected to'],
      rows: (d.interfaces ?? []).map((i) => {
        const far = [
          ...(peers.get(`${d.id}\u0000i\u0000${i.id}`) ?? []),
          ...(peers.get(`${d.id}\u0000n\u0000${i.name.toLowerCase()}`) ?? []),
        ];
        return [
          i.name,
          ...(said ? [socket(i)] : []),
          i.speed ?? '',
          i.vlan === undefined ? '' : String(i.vlan),
          i.ip ?? '',
          far.join('; '),
        ];
      }),
    },
    };
  });
  return section;
}

function faceLabel(d: Device): string {
  const s = slotOf(d);
  if (s.mount === 'rail') return `Rail (${s.bay === 'right' ? 'right' : 'left'})`;
  const face = s.side === 'rear' ? 'Rear' : 'Front';
  return s.bay === 'full' ? face : `${face} (${s.bay} half)`;
}

function rackSubsection(
  rack: Rack,
  whole: readonly Device[],
  shown: ReadonlySet<string>,
  mint: (t: string) => string,
): DocSection {
  // Hidden gear takes its space, power and weight all the same.
  const inside = whole.filter((d) => d.rackId === rack.id);
  const mounted = inside.filter((d) => shown.has(d.id));
  const sub: DocSection = { id: mint(`Rack ${rack.name}`), title: rack.name };
  const occupied = new Set<number>();
  let watts = 0;
  let weight = 0;
  let hasWatts = false;
  let hasWeight = false;
  for (const d of inside) {
    const s = slotOf(d);
    if (s.mount !== 'rail') for (let u = s.ru; u <= topU(s); u += 1) occupied.add(u);
    if (d.watts !== undefined) {
      watts += d.watts;
      hasWatts = true;
    }
    if (d.weightKg !== undefined) {
      weight += d.weightKg;
      hasWeight = true;
    }
  }
  const facts = [`${rack.ruHeight} U`, `${occupied.size} U in use`];
  if (isOnWall(rack)) facts.push(whereItIs(rack));
  if (rack.site) facts.push(`site ${rack.site}`);
  sub.intro = `${facts.join(', ')}.`;
  const bullets: string[] = [];
  if (hasWatts) {
    bullets.push(
      `Power draw: ${Math.round(watts * 10) / 10} W${rack.maxWatts ? ` of ${rack.maxWatts} W maximum` : ''}`,
    );
  }
  if (hasWeight) {
    bullets.push(
      `Weight: ${Math.round(weight * 10) / 10} kg${rack.maxWeightKg ? ` of ${rack.maxWeightKg} kg maximum` : ''}`,
    );
  }
  if (isBracket(rack)) bullets.unshift('Its gear hangs upright, ports up. U1 is at the wall.');
  if (bullets.length) sub.bullets = bullets;
  if (inside.length > mounted.length) sub.paragraphs = ['Some of its gear is on hidden layers. It is counted here and not listed.'];
  if (mounted.length === 0) {
    sub.paragraphs ??= ['No devices are mounted in this rack.'];
    return sub;
  }
  // Top of the rack first, as an elevation reads; in a bracket, the unit at the wall. Rail units trail.
  const down = isBracket(rack) ? -1 : 1;
  const ranked = mounted
    .map((d) => ({ d, s: slotOf(d) }))
    .sort(
      (a, b) =>
        Number(a.s.mount === 'rail') - Number(b.s.mount === 'rail') ||
        down * (topU(b.s) - topU(a.s)) ||
        cmp(a.d.name, b.d.name),
    );
  sub.table = {
    columns: ['U', 'Device', 'Face', 'Height (U)'],
    rows: ranked.map(({ d, s }) => [
      s.mount === 'rail' ? 'Rail' : s.ruSpan > 1 ? `${topU(s)}-${s.ru}` : String(s.ru),
      d.name,
      faceLabel(d),
      String(s.ruSpan),
    ]),
  };
  return sub;
}

function racksSection(
  whole: NexMapDocument,
  doc: NexMapDocument,
  mint: (t: string) => string,
): DocSection | null {
  if (doc.racks.length === 0) return null;
  const section: DocSection = { id: mint('Racks'), title: 'Racks' };
  section.intro = 'Elevations read top-down: the highest unit first.';
  const index = rackAreas(doc.racks, doc.locations ?? []);
  const shown = new Set(doc.devices.map((d) => d.id));
  section.subsections = index.areas.length > 0
    ? index.areas.map((a) => areaSubsection(a, index, whole, doc, shown, mint))
    : index.racks.map((r) => rackSubsection(r, whole.devices, shown, mint));
  return section;
}

/** One room with its racks: what it holds, the cables that leave it, then each rack. */
function areaSubsection(
  area: RackArea,
  index: AreaIndex,
  whole: NexMapDocument,
  doc: NexMapDocument,
  shown: ReadonlySet<string>,
  mint: (t: string) => string,
): DocSection {
  const ids = new Set(area.racks.map((r) => r.id));
  const runs = [...new Set(runsOut(index, ids, doc.devices, doc.rackCables ?? []).map((r) => r.cable))];
  const rows = cableScheduleRows(doc.devices, runs, { racks: index.racks, areas: index, homeRackIds: ids });
  const known = rows.filter((r) => r.lengthFt && r.lengthFt !== LENGTH_UNKNOWN).length;
  return {
    id: mint(`Room ${area.name}`),
    title: area.name,
    intro: `${[area.within && `In ${area.within}`, ...factLines(areaFacts(index, area, whole.devices, doc.rackCables ?? []))].filter(Boolean).join(', ')}.`,
    ...(area.note ? { paragraphs: [area.note] } : {}),
    ...(rows.length > 0
      ? {
          bullets: [
            `The table lists the ${plural(rows.length, 'cable')} to other rooms.${known < rows.length ? ' Where the length is not known, measure the way the cable takes.' : ''}`,
          ],
          table: {
            columns: ['Cable', 'Kind', 'From', 'To', 'In', 'Length'],
            rows: rows.map((r) => [r.label, [r.kind, r.modules].filter(Boolean).join('; '), r.from, r.to, [r.toRack, r.toArea].filter(Boolean).join(', '), /^\d/.test(r.lengthFt) ? `${r.lengthFt} ft` : r.lengthFt]),
          },
        }
      : {}),
    subsections: area.racks.map((r) => rackSubsection(r, whole.devices, shown, mint)),
  };
}

const SEVERITY_LABEL: Record<ValidationIssueLike['severity'], string> = {
  critical: 'Critical',
  error: 'Error',
  warn: 'Warning',
  info: 'Note',
};

function findingsSection(
  doc: NexMapDocument,
  issues: readonly ValidationIssueLike[],
  unlisted: number,
  mint: (t: string) => string,
): DocSection {
  const section: DocSection = {
    id: mint('Validation findings'),
    title: 'Validation findings',
  };
  const more = `${plural(unlisted, 'finding')} about things on hidden layers ${unlisted === 1 ? 'is' : 'are'} not listed.`;
  if (issues.length === 0) {
    section.paragraphs = unlisted ? ['No issues found in what is shown.', more] : ['No issues found.'];
    return section;
  }
  if (unlisted) section.paragraphs = [more];
  const names = new Map<string, string>();
  for (const d of doc.devices) names.set(d.id, d.name);
  for (const s of doc.subnets) names.set(s.id, s.name || s.cidr);
  for (const v of doc.vlans) names.set(v.id, v.name || `VLAN ${v.vlanId}`);
  for (const r of doc.racks) names.set(r.id, r.name);
  for (const l of doc.links) {
    names.set(
      l.id,
      l.name || `${names.get(l.sourceId) ?? '?'} to ${names.get(l.targetId) ?? '?'}`,
    );
  }
  const sorted = [...issues].sort(
    (a, b) => severityRank(b.severity) - severityRank(a.severity),
  );
  section.intro = `${plural(issues.length, 'finding')}, most serious first.`;
  section.table = {
    columns: ['Severity', 'Finding', 'Object'],
    rows: sorted.map((i) => [
      SEVERITY_LABEL[i.severity],
      i.message,
      i.objectIds
        .map((id) => names.get(id) ?? '')
        .filter(Boolean)
        .join(', '),
    ]),
  };
  return section;
}

function rulesSection(
  rules: RulesReportInput | undefined,
  mint: (t: string) => string,
): DocSection | null {
  if (!hasDeclaredRules(rules)) return null;
  const entries = buildRulesReport(rules);
  if (entries.length === 0) return null;
  return {
    id: mint('Declared rules'),
    title: 'Declared rules',
    intro: `${rulesVerdict(entries)}.`,
    table: {
      columns: ['Rule', 'Status', 'Detail'],
      rows: entries.map((e) => {
        const status =
          e.status === 'met' ? 'Met' : e.status === 'broken' ? 'Broken' : 'Not checked';
        const detail =
          e.status === 'not checked'
            ? 'Rule from a newer NexMap.'
            : [e.detail ?? '', ...e.offenders.map((o) => `${o.name}: ${o.reason}`)]
                .filter(Boolean)
                .join('; ');
        return [e.label, status, detail];
      }),
    },
  };
}

function notesSection(
  doc: NexMapDocument,
  mint: (t: string) => string,
): DocSection | null {
  const lines = (doc.project.description ?? '')
    .split(/\r\n|\r|\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;
  return { id: mint('Document notes'), title: 'Document notes', paragraphs: lines };
}

export function buildNetworkDoc(input: NetworkDocInput): NetworkDoc {
  const { date, doc: whole } = input;
  const { doc, left } = leaveOut(whole, input.hiddenLayers);
  const mint = createIdMint();
  const empty =
    doc.devices.length +
      doc.links.length +
      doc.subnets.length +
      doc.vlans.length +
      doc.racks.length ===
    0;
  const name = doc.project.name.trim() || 'Untitled project';
  // Racks without a diagram have no topology to judge: no score, and no "weak points" either way.
  const racksOnly = doc.racks.length > 0 && !projectSides(doc).network;
  const out: NetworkDoc = {
    title: `${racksOnly ? 'Rack' : 'Network'} documentation: ${name}`,
    subtitle: `As-built ${racksOnly ? 'rack' : 'network'} document, ${date}`,
    sections: [],
  };

  const all = empty
    ? []
    : (input.issues ??
      validate({
        devices: whole.devices,
        links: whole.links,
        vlans: whole.vlans,
        subnets: whole.subnets,
        racks: whole.racks,
        rackCables: whole.rackCables,
      }));
  const issues = withoutFindings(all, left);
  const sites = new Set(doc.devices.map((d) => (d.location ?? '').trim()).filter(Boolean))
    .size;
  const health = empty || racksOnly || doc.devices.length === 0 ? null : healthSection(whole, doc, mint);
  const facts = {
    sites,
    topology: !racksOnly,
    spofCount: health?.spofs ?? 0,
    errors: issues.filter((i) => i.severity === 'error' || i.severity === 'critical')
      .length,
    warnings: issues.filter((i) => i.severity === 'warn').length,
    infos: issues.filter((i) => i.severity === 'info').length,
    empty,
  };
  // The summary mints its id first so it is always "summary"; health was only built early
  // to learn the SPOF count, so re-mint its id in reading order below.
  const summary = summarySection({ doc, date, left }, createIdMint(), facts);
  const parts: (DocSection | null)[] = [];
  if (!empty) {
    parts.push(
      health?.section ?? null,
      doc.devices.length ? inventorySection(doc.devices, mint) : null,
      ipPlanSection(whole, doc, mint),
      vlanSection(doc, mint),
      connectionsSection(doc, mint),
      portMapSection(doc, mint),
      racksSection(whole, doc, mint),
      findingsSection(doc, issues, all.length - issues.length, mint),
      rulesSection(input.rules ?? documentRules(whole, input.hiddenLayers), mint),
    );
  }
  parts.push(notesSection(doc, mint));
  out.sections = [summary, ...parts.filter((s): s is DocSection => s !== null)];
  return reassignIds(out);
}

/**
 * Ids are minted while sections are built, which is not reading order (health is built
 * before the summary is). A final pass re-mints every id in document order so anchors are
 * stable, readable and de-duplicated across the whole document.
 */
function reassignIds(doc: NetworkDoc): NetworkDoc {
  const mint = createIdMint();
  const walk = (s: DocSection): DocSection => {
    const id = mint(s.title);
    return s.subsections
      ? { ...s, id, subsections: s.subsections.map(walk) }
      : { ...s, id };
  };
  return { ...doc, sections: doc.sections.map(walk) };
}

// ---------------------------------------------------------------------------------------
// Markdown
// ---------------------------------------------------------------------------------------

/**
 * Text that is safe in running Markdown AND inside a table cell. User strings are
 * HTML-escaped (so `<script>` can never become markup) and every Markdown control
 * character is backslash-escaped, including ones that only matter at the start of a line
 * (heading, list, quote, ordered list), so a device named "# Hello" stays text.
 */
function mdText(s: string): string {
  const flat = s
    .replace(/[\r\n\t\u2028\u2029]+/g, ' ')
    .trim()
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/([\\`*_[\]|~])/g, '\\$1');
  return flat.replace(/^([#+\-=])/, '\\$1').replace(/^(\d+)([.)])/, '$1\\$2');
}

function mdTable(t: DocTable): string[] {
  const width = t.columns.length;
  const line = (cells: readonly string[]): string => {
    const padded = Array.from({ length: width }, (_, i) => mdText(cells[i] ?? ''));
    return `| ${padded.join(' | ')} |`;
  };
  return [
    line(t.columns),
    `| ${t.columns.map(() => '---').join(' | ')} |`,
    ...t.rows.map(line),
  ];
}

function mdSection(s: DocSection, depth: number, out: string[]): void {
  const hashes = '#'.repeat(Math.min(depth, 6));
  // An explicit anchor, because GitHub's own heading anchors differ from our slugs.
  out.push(`<a id="${s.id}"></a>`, '', `${hashes} ${mdText(s.title)}`, '');
  if (s.intro) out.push(mdText(s.intro), '');
  for (const p of s.paragraphs ?? []) out.push(mdText(p), '');
  if (s.bullets?.length) out.push(...s.bullets.map((b) => `- ${mdText(b)}`), '');
  if (s.table && s.table.rows.length) out.push(...mdTable(s.table), '');
  for (const sub of s.subsections ?? []) mdSection(sub, depth + 1, out);
}

/** Markdown has no place for a picture that would work everywhere, so only the name goes in. */
export function networkDocToMarkdown(doc: NetworkDoc, brand?: Brand | null): string {
  const out: string[] = [`# ${mdText(doc.title)}`, '', mdText(doc.subtitle), ''];
  if (brand?.organisation) out.push(`Organisation: ${mdText(brand.organisation)}`, '');
  if (doc.sections.length > 1) {
    out.push('## Contents', '');
    const toc = (list: readonly DocSection[], indent: number) => {
      for (const s of list) {
        out.push(`${'  '.repeat(indent)}- [${mdText(s.title)}](#${s.id})`);
        // Per-device and per-subnet subsections would swamp the contents; list one level.
        if (indent === 0 && s.subsections && s.subsections.length <= 12)
          toc(s.subsections, indent + 1);
      }
    };
    toc(doc.sections, 0);
    out.push('');
  }
  for (const s of doc.sections) mdSection(s, 2, out);
  while (out[out.length - 1] === '') out.pop();
  return `${out.join('\n')}\n`;
}

// ---------------------------------------------------------------------------------------
// HTML
// ---------------------------------------------------------------------------------------

const HTML_ESC: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => HTML_ESC[c]!);

const EXTERNAL_URL = /^\s*(?:https?:|\/\/)/i;
const EXTERNAL_CSS = /url\(\s*["']?\s*(?:https?:|\/\/)|@import/i;

/** Markup-level check, for runtimes without DOMParser. Text content can false-positive. */
function isSafeBySource(svg: string): boolean {
  return !(
    /<\s*(script|iframe|object|embed|foreignObject|animate|set|meta|link|base)\b/i.test(svg) ||
    // Comments, CDATA and processing instructions can hide markup from a text check.
    /<!--|<!\[CDATA\[|<\?(?!xml\s)/i.test(svg) ||
    /j\s*a\s*v\s*a\s*s\s*c\s*r\s*i\s*p\s*t\s*:/i.test(svg) ||
    /&#/.test(svg) ||
    /[\s"'/]on[a-z]+\s*=/i.test(svg) ||
    /(?:href|src)\s*=\s*["']?\s*(?:https?:|\/\/)/i.test(svg) ||
    EXTERNAL_CSS.test(svg)
  );
}

/** Every element a NexMap diagram is drawn with. Anything else (script, animation, HTML) is refused. */
const SVG_ELEMENTS = new Set(
  (
    'svg g defs symbol use path rect circle ellipse line polyline polygon text tspan textPath ' +
    'title desc style linearGradient radialGradient stop pattern clipPath mask marker image filter a switch'
  )
    .split(' ')
    .map((n) => n.toLowerCase()),
);
const isDiagramElement = (name: string): boolean =>
  SVG_ELEMENTS.has(name.toLowerCase()) || /^fe[A-Z]/.test(name);

/** Browsers ignore tabs, newlines and control characters inside a URL scheme; so must the check. */
const SCRIPT_URL = /^(?:javascript|vbscript):/i;
const urlScheme = (value: string): string => Array.from(value).filter((c) => c > ' ').join('');

const COMMENT_NODE = 8;
const PI_NODE = 7;
const CDATA_NODE = 4;

/**
 * Defence in depth for the embedded diagram. The app's own exporter produced (and
 * sanitised) it; this refuses anything that could run code or fetch from the network,
 * and returns the markup that is safe to place inside the HTML page (null = leave it out).
 *
 * Where a DOM parser exists the SVG is inspected structurally (elements, attributes,
 * style), so namespace declarations (xmlns, xmlns:xlink) and label text that merely
 * looks like markup are never mistaken for references. What is returned is the checked
 * tree written back out, never the input string: an XML parser and the HTML parser that
 * later reads the page disagree about comments and CDATA, so text the XML parser saw as
 * an inert comment could otherwise become live markup in the page.
 */
export function safeDiagramSvg(svg: string): string | null {
  if (typeof DOMParser === 'undefined' || typeof XMLSerializer === 'undefined') {
    return isSafeBySource(svg) ? svg : null;
  }
  const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const root = parsed.documentElement;
  if (!root || root.nodeName.toLowerCase() !== 'svg' || parsed.getElementsByTagName('parsererror').length) {
    return null;
  }
  for (const el of Array.from(root.querySelectorAll('*')).concat(root)) {
    if (!isDiagramElement(el.localName)) return null;
    if (/^style$/i.test(el.localName) && EXTERNAL_CSS.test(el.textContent ?? '')) return null;
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const value = attr.value;
      if (/^on/.test(name)) return null;
      if (SCRIPT_URL.test(urlScheme(value))) return null;
      if ((name === 'href' || name.endsWith(':href') || name === 'src') && EXTERNAL_URL.test(value)) return null;
      if (EXTERNAL_CSS.test(value)) return null;
    }
    for (const node of Array.from(el.childNodes)) {
      if (node.nodeType === COMMENT_NODE || node.nodeType === PI_NODE) el.removeChild(node);
      // CDATA means nothing to an HTML parser; keep its text as ordinary (escaped) text.
      else if (node.nodeType === CDATA_NODE) el.replaceChild(parsed.createTextNode(node.nodeValue ?? ''), node);
    }
  }
  return new XMLSerializer().serializeToString(root);
}

/** True when {@link safeDiagramSvg} would embed this diagram. */
export function isSafeDiagramSvg(svg: string): boolean {
  return safeDiagramSvg(svg) !== null;
}

const CSS = `:root{--bg:#fff;--fg:#1c2330;--muted:#5b6678;--line:#d9dee7;--zebra:#f4f6fa;--head:#e8ecf3;--accent:#1d5fd6}
@media (prefers-color-scheme:dark){:root{--bg:#12161d;--fg:#e4e8ef;--muted:#9aa6b8;--line:#2b3340;--zebra:#1a2029;--head:#232b37;--accent:#7aa7ff}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif}
header,nav,main,footer{max-width:72rem;margin:0 auto;padding:0 1.25rem}
header{padding-top:2rem}
h1{margin:0 0 .25rem;font-size:1.9rem;line-height:1.2}
h2{margin:2.2rem 0 .6rem;font-size:1.4rem;border-bottom:1px solid var(--line);padding-bottom:.25rem;break-after:avoid}
h3{margin:1.6rem 0 .5rem;font-size:1.1rem;break-after:avoid}
h4,h5,h6{margin:1.2rem 0 .4rem;break-after:avoid}
.subtitle,.intro,footer{color:var(--muted)}
nav{margin-top:1rem}
nav h2{font-size:1.1rem;border:0;margin:.5rem 0}
nav ol{margin:0;padding-left:1.3rem;columns:2 16rem}
nav li{break-inside:avoid}
a{color:var(--accent)}
table{border-collapse:collapse;width:100%;font-size:.9rem}
th,td{padding:.35rem .6rem;border:1px solid var(--line);text-align:left;vertical-align:top;overflow-wrap:break-word}
td.long{overflow-wrap:anywhere}
thead th{background:var(--head);position:sticky;top:0}
tbody tr:nth-child(even){background:var(--zebra)}
.wrap{margin:.6rem 0 1rem}
figure.diagram{margin:1.2rem 0;padding:.5rem;border:1px solid var(--line);border-radius:6px;overflow:auto;background:#fff}
figure.diagram svg{max-width:100%;height:auto}
footer{padding-top:2rem;padding-bottom:2rem;font-size:.85rem}
@media (max-width:800px){.wrap{overflow-x:auto}table{min-width:36rem}}
@page{margin:16mm}
@page wide{size:landscape;margin:12mm}
@media print{
body{background:#fff;color:#000;font-size:11pt}
:root{--bg:#fff;--fg:#000;--muted:#444;--line:#999;--zebra:#f2f2f2;--head:#e4e4e4;--accent:#000}
header,nav,main,footer{max-width:none;padding:0}
section.top{break-before:auto}
.intro{break-after:avoid}
.wide{page:wide}
.wide table{font-size:.75rem}
tr{page-break-inside:avoid;break-inside:avoid}
thead{display:table-header-group}
thead th{position:static}
.wrap{overflow:visible}
figure.diagram{break-inside:avoid}
a{text-decoration:none}
}`;

/** More columns than an upright page has room for. */
const WIDE_COLUMNS = 6;
/** A word this long may break anywhere; shorter ones never do. */
const LONG_WORD = /\S{25}/;

/** The table without the columns nothing is recorded in. */
function filledColumns(t: DocTable): DocTable {
  const keep = t.columns.map((_, i) => i === 0 || t.rows.some((r) => r[i]));
  const pick = (cells: string[]) => cells.filter((_, i) => keep[i]);
  return { ...t, columns: pick(t.columns), rows: t.rows.map((r) => pick(t.columns.map((_, i) => r[i] ?? ''))) };
}

function htmlTable(t: DocTable): string {
  const head = `<thead><tr>${t.columns.map((c) => `<th scope="col">${esc(c)}</th>`).join('')}</tr></thead>`;
  const body = t.rows
    .map(
      (r) =>
        `<tr>${t.columns.map((_, i) => `<td${LONG_WORD.test(r[i] ?? '') ? ' class="long"' : ''}>${esc(r[i] ?? '')}</td>`).join('')}</tr>`,
    )
    .join('\n');
  return `<div class="wrap"><table>${head}<tbody>\n${body}\n</tbody></table></div>`;
}

function htmlSection(s: DocSection, depth: number, out: string[]): void {
  const h = Math.min(depth, 6);
  const table = s.table?.rows.length ? filledColumns(s.table) : null;
  const wide = table && table.columns.length > WIDE_COLUMNS ? ' wide' : '';
  out.push(
    `<section id="${s.id}" class="${depth === 2 ? 'top' : 'sub'}${wide}">`,
    `<h${h}>${esc(s.title)}</h${h}>`,
  );
  if (s.intro) out.push(`<p class="intro">${esc(s.intro)}</p>`);
  for (const p of s.paragraphs ?? []) out.push(`<p>${esc(p)}</p>`);
  if (s.bullets?.length)
    out.push(`<ul>${s.bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>`);
  if (table) out.push(htmlTable(table));
  for (const sub of s.subsections ?? []) htmlSection(sub, depth + 1, out);
  out.push('</section>');
}

export function networkDocToHtml(
  doc: NetworkDoc,
  opts: { diagramSvg?: string; brand?: Brand | null } = {},
): string {
  const logo = logoForPage(opts.brand, '#ffffff', '#12161d');
  const whose = opts.brand?.organisation;
  const toc = (list: readonly DocSection[], top: boolean): string =>
    `<ol>${list
      .map((s) => {
        const kids =
          top && s.subsections && s.subsections.length <= 12
            ? toc(s.subsections, false)
            : '';
        return `<li><a href="#${s.id}">${esc(s.title)}</a>${kids}</li>`;
      })
      .join('')}</ol>`;
  const out: string[] = [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    // The page has no script and loads nothing; say so, so nothing smuggled in could.
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">`,
    `<title>${esc(doc.title)}</title>`,
    `<style>${CSS}${logo.css && `.nx-logo{margin:0 0 .9rem}${logo.css}`}</style>`,
    '</head>',
    '<body>',
    `<header>${logo.html}<h1>${esc(doc.title)}</h1><p class="subtitle">${whose ? `${esc(whose)} · ` : ''}${esc(doc.subtitle)}</p></header>`,
  ];
  if (doc.sections.length > 1) {
    out.push(
      `<nav aria-label="Contents"><h2>Contents</h2>${toc(doc.sections, true)}</nav>`,
    );
  }
  out.push('<main>');
  const svg = (opts.diagramSvg && safeDiagramSvg(opts.diagramSvg)) || '';
  doc.sections.forEach((s, i) => {
    htmlSection(s, 2, out);
    // The diagram follows the summary, as the checked tree written back out.
    if (i === 0 && svg)
      out.push(`<figure class="diagram" aria-label="Network diagram">${svg}</figure>`);
  });
  out.push(
    '</main>',
    '<footer>Generated locally by NexMap. Nothing was uploaded.</footer>',
    '</body>',
    '</html>',
  );
  return `${out.join('\n')}\n`;
}
