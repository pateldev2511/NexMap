/**
 * "Paste your CLI output" import: the browser can't scan a network, so instead the
 * user pastes what their gear already knows — CDP/LLDP neighbour tables and ARP
 * caches — and we rebuild the topology from it. One paste may hold several commands
 * and several devices' sessions; a prompt line ("core-sw1#show cdp neighbors")
 * names the local device each block belongs to.
 *
 * The input is untrusted text of any size (up to tens of MB), so: every line is
 * clamped before any regex touches it, every regex is anchored/linear (no nested
 * quantifiers), totals are capped, and nothing here throws.
 *
 * Decisions worth knowing:
 *  - ARP-only hosts become `generic` devices named by IP (or by the `arp -a` host
 *    name). ARP can't tell a printer from a server, so we don't guess; the MAC and
 *    the interface it was seen on go in `notes`. Their link to the local device is
 *    `inferred: true` — reachability, not cabling.
 *  - Interface names are normalised to one short Cisco-style form (see
 *    `normalizeInterfaceName`) so "Gig 1/0/1", "Gi1/0/1" and "GigabitEthernet1/0/1"
 *    are one port and a link reported from both ends is one link.
 */
import { createDevice, createInterface, createLink } from '@/model/schema';
import type { Device, DeviceType, Interface, Link } from '@/model/types';
import { MAX_IMPORT_NAME, MAX_IMPORT_TEXT } from './graphImport';
import type { ImportResult } from './graphImport';

export type ShowKind = 'cdp-detail' | 'cdp-brief' | 'lldp-detail' | 'lldp-brief' | 'arp';

export const MAX_SHOW_DEVICES = 5_000;
export const MAX_SHOW_LINKS = 20_000;
/** ARP caches are noisy (a /16 can list thousands of hosts); keep the canvas usable. */
export const MAX_SHOW_ARP_HOSTS = 1_000;
const MAX_ARP_ENTRIES = 50_000;
const MAX_PORTS_PER_DEVICE = 1_024;
/** Longest line any regex sees; real CLI lines are far shorter. */
const MAX_LINE = 4_000;
/** detect/looksLike scan only this much of the text — they must stay cheap. */
const DETECT_CHARS = 1_000_000;
const DETECT_LINES = 20_000;

const COLS = 8;
const STEP = 130;
const ORIGIN = { x: 80, y: 80 };

// --------------------------------------------------------------------------------------
// Small text helpers
// --------------------------------------------------------------------------------------

function clip(v: string, max: number): string {
  return v.length > max ? v.slice(0, max) : v;
}

/** Strip control characters and pager noise ("--More--") from one raw line. */
function cleanLine(raw: string): string {
  let s = raw.length > MAX_LINE ? raw.slice(0, MAX_LINE) : raw;
  if (s.includes('--More--')) s = s.split('--More--').join('');
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
}

function unquote(v: string): string {
  const t = v.trim();
  return t.length >= 2 && t.startsWith('"') && t.endsWith('"')
    ? t.slice(1, -1).trim()
    : t;
}

function trimTrailPunct(s: string): string {
  let end = s.length;
  while (end > 0 && /[\s,;]/.test(s.charAt(end - 1))) end--;
  return s.slice(0, end);
}

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/** A syntactically valid, non-zero dotted IPv4, else undefined. */
function validIp(v: string | undefined): string | undefined {
  if (!v) return undefined;
  const m = IPV4.exec(v.trim());
  if (!m) return undefined;
  for (let i = 1; i <= 4; i++) if (Number(m[i]) > 255) return undefined;
  return m[0] === '0.0.0.0' ? undefined : m[0];
}

/** Hosts we'd actually draw: not loopback, not multicast / broadcast / reserved. */
function isHostIp(ip: string): boolean {
  const first = Number(ip.split('.')[0]);
  return first >= 1 && first < 224 && first !== 127;
}

/** Lower-case colon-separated MAC from colon, dash, dotted or macOS-short forms. */
function normalizeMac(tok: string): string | undefined {
  const t = tok.trim();
  if (t.length < 11 || t.length > 17) return undefined;
  if (/^[0-9a-f]{4}\.[0-9a-f]{4}\.[0-9a-f]{4}$/i.test(t)) {
    const h = t.replace(/\./g, '').toLowerCase();
    return h.replace(/(..)(?=.)/g, '$1:');
  }
  const parts = t.split(/[:-]/);
  if (parts.length !== 6 || !parts.every((p) => /^[0-9a-f]{1,2}$/i.test(p)))
    return undefined;
  return parts.map((p) => p.padStart(2, '0').toLowerCase()).join(':');
}

/** Multicast/broadcast (group bit set) and all-zero MACs never identify a host. */
function isUnicastMac(mac: string): boolean {
  if (mac === '00:00:00:00:00:00') return false;
  return (parseInt(mac.slice(0, 2), 16) & 1) === 0;
}

/** Arista prefixes each detail field with "- "; drop it (a dashed separator line is untouched). */
function unbullet(t: string): string {
  return t.startsWith('- ') ? t.slice(2).trim() : t;
}

/** "key: value" with a short, label-shaped key; null for anything else. */
function splitKv(line: string): { key: string; val: string } | null {
  const idx = line.indexOf(':');
  if (idx < 1 || idx > 40) return null;
  const key = line.slice(0, idx).trim().toLowerCase().replace(/\s+/g, ' ');
  if (!/^[a-z][a-z0-9 ()_/-]*$/.test(key)) return null;
  return { key, val: clip(line.slice(idx + 1).trim(), 400) };
}

// --------------------------------------------------------------------------------------
// Interface names
// --------------------------------------------------------------------------------------

const IFACE_PREFIX: Record<string, string> = {
  gigabitethernet: 'Gi',
  gigabit: 'Gi',
  gige: 'Gi',
  gig: 'Gi',
  gi: 'Gi',
  tengigabitethernet: 'Te',
  tengigabit: 'Te',
  tengigethernet: 'Te',
  tengige: 'Te',
  tengig: 'Te',
  ten: 'Te',
  te: 'Te',
  twentyfivegige: 'Twe',
  twentyfivegigabitethernet: 'Twe',
  twe: 'Twe',
  fortygigabitethernet: 'Fo',
  fortygige: 'Fo',
  fo: 'Fo',
  hundredgige: 'Hu',
  hundredgigabitethernet: 'Hu',
  hu: 'Hu',
  fastethernet: 'Fa',
  fas: 'Fa',
  fa: 'Fa',
  ethernet: 'Eth',
  eth: 'Eth',
  et: 'Eth',
  'port-channel': 'Po',
  portchannel: 'Po',
  po: 'Po',
  vlan: 'Vl',
  vl: 'Vl',
  loopback: 'Lo',
  lo: 'Lo',
  serial: 'Se',
  se: 'Se',
  tunnel: 'Tu',
  tu: 'Tu',
  'bundle-ether': 'BE',
  be: 'BE',
};

const IFACE_RE = /^([A-Za-z][A-Za-z-]*?)\s*(\d[\d/.:]*)$/;

/**
 * One canonical short name per port: Gi1/0/1, Te1/1/1, Twe1/0/1, Fo1/1/1, Hu1/0/1,
 * Fa0/1, Eth1/1 (NX-OS/Arista "Ethernet"), Po1, Vl10, Lo0, Se0/0/0, Tu0, BE1.
 * Linux-style lower-case `eth0` and anything unrecognised (ge-0/0/0, Management1,
 * a MAC used as a port id) are kept as written, with inner whitespace squeezed.
 * Returns undefined for blanks and implausibly long values.
 */
/** Own keys only: a port named "constructor1/1" must not read Object.prototype. */
function ifacePrefix(word: string): string | undefined {
  const key = word.toLowerCase();
  return Object.hasOwn(IFACE_PREFIX, key) ? IFACE_PREFIX[key] : undefined;
}

export function normalizeInterfaceName(raw: string): string | undefined {
  const s = unquote(clip(raw, 200)).trim();
  if (!s || s.length > 64) return undefined;
  const m = IFACE_RE.exec(s);
  if (m) {
    const prefix = m[1] ?? '';
    const num = m[2] ?? '';
    if (prefix === 'eth' && !num.includes('/')) return `eth${num}`;
    const short = ifacePrefix(prefix);
    if (short) return `${short}${num}`;
  }
  return s.replace(/\s+/g, ' ');
}

// --------------------------------------------------------------------------------------
// Capabilities, vendor, type
// --------------------------------------------------------------------------------------

interface Flags {
  router: boolean;
  switch: boolean;
  phone: boolean;
  ap: boolean;
  host: boolean;
  bridge: boolean;
}

const noFlags = (): Flags => ({
  router: false,
  switch: false,
  phone: false,
  ap: false,
  host: false,
  bridge: false,
});

type Proto = 'cdp' | 'lldp';

/**
 * CDP and LLDP use the same letters for different things (CDP S = Switch, LLDP
 * S = Station; CDP T = Trans-Bridge, LLDP T = Telephone), so the letter forms are
 * decoded per protocol. Word forms ("Router Switch IGMP", "Bridge, Router") are not.
 */
function parseCaps(raw: string | undefined, proto: Proto): Flags {
  const f = noFlags();
  if (!raw) return f;
  const tokens = raw.split(/[\s,]+/).filter(Boolean);
  if (tokens.length > 0 && tokens.every((t) => t.length === 1)) {
    for (const t of tokens) {
      if (proto === 'cdp') {
        if (t === 'R') f.router = true;
        else if (t === 'S') f.switch = true;
        else if (t === 'T' || t === 'B') f.bridge = true;
        else if (t === 'H') f.host = true;
        else if (t === 'P' || t === 'V') f.phone = true;
      } else if (t === 'R') f.router = true;
      else if (t === 'B') f.bridge = true;
      else if (t === 'W') f.ap = true;
      else if (t === 'T') f.phone = true;
      else if (t === 'S') f.host = true;
    }
    return f;
  }
  const l = raw.toLowerCase();
  if (/\brouter\b/.test(l)) f.router = true;
  if (/\bswitch\b/.test(l)) f.switch = true;
  if (/\bphone\b|telephone/.test(l)) f.phone = true;
  if (/\bwlan\b|access point/.test(l)) f.ap = true;
  if (/\bhost\b|\bstation\b/.test(l)) f.host = true;
  if (/bridge/.test(l)) f.bridge = true;
  return f;
}

const VENDORS: [RegExp, string][] = [
  [/\bcisco\b|catalyst|nexus|^ws-c|^c9\d{3}|^n[3579]k-|^air-|^isr|^asr|^cisco/, 'Cisco'],
  [/arista|^dcs-|^ceos/, 'Arista'],
  [/juniper|junos|\b(?:ex|qfx|mx|srx|ptx)\d{3,4}/, 'Juniper'],
  [/aruba|procurve|hewlett packard enterprise|\bhpe\b/, 'Aruba'],
  [/mikrotik|routeros/, 'MikroTik'],
  [/ubiquiti|unifi|edgeswitch|edgerouter|\buap\b/, 'Ubiquiti'],
  [/fortinet|fortigate|fortiswitch/, 'Fortinet'],
  [/palo alto|pan-os/, 'Palo Alto Networks'],
  [/huawei|\bvrp\b/, 'Huawei'],
  [/dell|force10|powerconnect/, 'Dell'],
  [/extreme|exos/, 'Extreme Networks'],
  [/netgear/, 'Netgear'],
  [/tp-link|tplink/, 'TP-Link'],
];

function detectVendor(text: string): string | undefined {
  const l = text.toLowerCase();
  for (const [re, name] of VENDORS) if (re.test(l)) return name;
  return undefined;
}

/** Name-shaped hints: "core-sw1", "edge-rtr", "fw-01", "SEP0011223344AA". */
function typeFromName(name: string): DeviceType | undefined {
  const n = name.toLowerCase();
  if (/^sep[0-9a-f]{12}$/.test(n)) return 'ip-phone';
  if (/(?:^|[-_.])(?:wlc|wism)\d*(?:$|[-_.])/.test(n)) return 'wireless-controller';
  if (/(?:^|[-_.])(?:fw|firewall|asa|ftd|pa)\d*(?:$|[-_.])/.test(n)) return 'firewall';
  if (/(?:^|[-_.])(?:ap|wap)\d*(?:$|[-_.])/.test(n)) return 'access-point';
  if (/(?:^|[-_.])(?:rtr|router|rt|gw|edge-?rt)\d*(?:$|[-_.])/.test(n)) return 'router';
  if (/(?:^|[-_.])(?:sw|switch|dsw|asw|csw|tor)\d*(?:$|[-_.])/.test(n)) return 'switch';
  if (/(?:^|[-_.])(?:srv|server|esx|vm)\d*(?:$|[-_.])/.test(n)) return 'server';
  if (/(?:^|[-_.])(?:pr|printer)\d*(?:$|[-_.])/.test(n)) return 'printer';
  return undefined;
}

function decideType(name: string, platform: string, desc: string, f: Flags): DeviceType {
  // Anchored model patterns (^ws-c, ^air-…) must not trip over a leading "cisco ".
  const text = `${platform.toLowerCase().replace(/^cisco\s+/, '')} ${desc.toLowerCase()}`;
  if (
    /firewall|\basa\d|firepower|fortigate|pan-os|palo alto|sophos|checkpoint/.test(text)
  ) {
    return 'firewall';
  }
  const p = text;
  if (/^air-ct|\bwlc\b|^c9800/.test(p)) return 'wireless-controller';
  if (
    f.ap ||
    /^air-(?:cap|lap|ap|sap)|aironet|^c91\d\dax|\bunifi ap|\buap\b/.test(text)
  ) {
    return 'access-point';
  }
  if (f.phone || /ip phone|^cp-\d{4}/.test(text)) return 'ip-phone';
  const sw = f.switch || f.bridge; // LLDP says "Bridge" where CDP says "Switch"
  if (f.router && sw) {
    return /router|\basr|\bisr|\bcsr|vyos|routeros|\bmx\d/.test(text)
      ? 'router'
      : 'switch';
  }
  if (f.router) return 'router';
  if (sw) return 'switch';
  if (f.host) {
    return /server|linux|vmware|\besx|ubuntu|debian|centos|windows server|proxmox|docker/.test(
      text,
    )
      ? 'server'
      : 'end-user';
  }
  if (
    /catalyst|nexus|^ws-c|^c9\d{3}|^n[3579]k-|\bex\d{4}|qfx|procurve|edgeswitch/.test(
      text,
    )
  ) {
    return 'switch';
  }
  if (/router|\bisr|\basr|\bcsr|routeros|vyos|\bmx\d|edgerouter/.test(text))
    return 'router';
  return typeFromName(name) ?? 'generic';
}

// --------------------------------------------------------------------------------------
// ARP lines
// --------------------------------------------------------------------------------------

interface ArpEntry {
  ip: string;
  mac: string;
  iface?: string;
  name?: string;
  /** Cisco lists the device's own addresses with age "-". */
  own: boolean;
}

/** An unusable entry we recognised as ARP (incomplete / broadcast / multicast). */
const ARP_IGNORED = 'ignored';

const ARP_PAREN = /^(\S{1,255})\s+\((\d{1,3}(?:\.\d{1,3}){3})\)\s+at\s+(.+)$/;

function ifaceAfter(tokens: string[], marker: string): string | undefined {
  const i = tokens.findIndex((t) => t.toLowerCase() === marker);
  return i >= 0 ? tokens[i + 1] : undefined;
}

/**
 * One ARP-table line from any of: Cisco IOS/NX-OS, Linux `arp -a` / `arp -n` /
 * `ip neigh`, macOS/BSD `arp -a`, Windows `arp -a`. null = not an ARP line.
 */
function parseArpLine(line: string): ArpEntry | typeof ARP_IGNORED | null {
  const t = line.trim();
  if (t.length < 8 || t.length > 300) return null;

  const paren = ARP_PAREN.exec(t);
  if (paren) {
    const ip = validIp(paren[2]);
    if (!ip) return null;
    const rest = (paren[3] ?? '').split(/\s+/);
    const macTok = rest[0] ?? '';
    const mac = normalizeMac(macTok);
    if (!mac) return /incomplete/i.test(macTok) ? ARP_IGNORED : null;
    if (!isUnicastMac(mac) || !isHostIp(ip)) return ARP_IGNORED;
    const host = paren[1] ?? '?';
    const entry: ArpEntry = { ip, mac, own: false };
    const iface = ifaceAfter(rest, 'on');
    if (iface) entry.iface = iface;
    if (host !== '?' && !validIp(host)) entry.name = host;
    return entry;
  }

  const tokens = t.split(/\s+/);
  if (tokens.length < 2 || tokens.length > 20) return null;
  const first = (tokens[0] ?? '').toLowerCase() === 'internet';
  const ip = validIp(first ? tokens[1] : tokens[0]);
  if (!ip) return null;
  const rest = tokens.slice(first ? 2 : 1);
  const macIdx = rest.findIndex((x) => normalizeMac(x) !== undefined);
  if (macIdx < 0) {
    return rest.some((x) => /^(?:incomplete|failed)$/i.test(x)) ? ARP_IGNORED : null;
  }
  const mac = normalizeMac(rest[macIdx] ?? '');
  if (!mac) return null;
  if (!isUnicastMac(mac) || !isHostIp(ip)) return ARP_IGNORED;

  let iface = ifaceAfter(rest, 'dev') ?? ifaceAfter(rest, 'arpa');
  if (!iface && macIdx >= 1 && (rest[macIdx - 1] ?? '').toLowerCase() === 'ether') {
    // `arp -n`: "10.0.0.1 ether aa:bb:.. C eth0" — the interface is the last column.
    iface = rest[rest.length - 1];
  } else if (!iface && macIdx >= 1) {
    // NX-OS: "10.0.0.5 00:00:12 aabb.ccdd.eeff Vlan10"
    const next = rest[macIdx + 1];
    if (next && !/^(?:dynamic|static|invalid|other)$/i.test(next)) iface = next;
  }
  const entry: ArpEntry = { ip, mac, own: rest[0] === '-' };
  if (iface && iface !== rest[macIdx]) entry.iface = iface;
  return entry;
}

// --------------------------------------------------------------------------------------
// Line classifiers shared by detect + parse
// --------------------------------------------------------------------------------------

const CDP_HEADER = /^\s*device[ -]?id\s+local\s+intrfce\b/i;
const LLDP_HEADER = /^\s*device[ -]?id\s+local\s+intf\b/i;
const OUTGOING = 'port id (outgoing port)';

/**
 * A shell/IOS/Junos prompt, optionally followed by a typed command. Only accepted
 * when the rest is empty or looks like a CLI command, so prose like "costs US$5"
 * doesn't rename the local device.
 */
const PROMPT =
  /^(?:[\w.-]{1,64}@)?([A-Za-z0-9][\w-]{0,62}(?:\.[\w-]{1,63}){0,6})(?::[^\s#>$]{0,64})?(?:\([^)\s]{1,40}\))?([#>$])\s*(.*)$/;
const COMMANDISH =
  /^(?:do\s+)?(?:sh(?:o|ow)?\b|arp\b|ip\b|ifconfig\b|lldpctl\b|display\b|get\b|term(?:inal)?\b|en(?:able)?\b|conf|exit|logout|end\b|ping\b|traceroute\b|cli\b|set\b|screen-length|write\b|copy\b|cdpr?\b)/i;

function matchPrompt(line: string): { host: string } | null {
  const m = PROMPT.exec(line);
  if (!m) return null;
  const host = m[1] ?? '';
  const sym = m[2] ?? '';
  const cmd = (m[3] ?? '').trim();
  if (host.length < 2) return null;
  if (cmd === '' ? sym === '$' : !COMMANDISH.test(cmd)) return null;
  return { host };
}

function splitLines(text: string, limitChars?: number): string[] {
  const t =
    limitChars !== undefined && text.length > limitChars
      ? text.slice(0, limitChars)
      : text;
  return t.split(/\r\n|\r|\n/);
}

// --------------------------------------------------------------------------------------
// Detection
// --------------------------------------------------------------------------------------

/** Which kinds of `show` output the first ~1 MB of `text` contains (empty = none). */
export function detectShowOutput(text: string): ShowKind[] {
  if (!text) return [];
  let cdpDev = false;
  let cdpOut = false;
  let lldpLocal = false;
  let chassis = false;
  let lldpAlt = false;
  let cdpBrief = false;
  let lldpBrief = false;
  let arp = false;
  const lines = splitLines(text, DETECT_CHARS);
  const n = Math.min(lines.length, DETECT_LINES);
  for (let i = 0; i < n; i++) {
    const line = cleanLine(lines[i] ?? '');
    if (!line.trim()) continue;
    if (CDP_HEADER.test(line)) {
      cdpBrief = true;
      continue;
    }
    if (LLDP_HEADER.test(line) && /hold-?time/i.test(line)) {
      lldpBrief = true;
      continue;
    }
    if (/^\s*interface\s+\S+\s+detected\s+\d+\s+lldp\s+neighbo/i.test(line))
      lldpAlt = true;
    if (/^\s*interface:\s*\S+,\s*via:/i.test(line)) lldpAlt = true;
    if (!arp && parseArpLine(line) !== null) arp = true;
    const kv = splitKv(unbullet(line.trim()));
    if (kv) {
      if (kv.key === 'device id') cdpDev = true;
      else if (kv.key === 'local intf' || kv.key === 'local port id') lldpLocal = true;
      else if (kv.key === 'chassis id') chassis = true;
    }
    if (line.toLowerCase().includes(OUTGOING)) cdpOut = true;
  }
  const out: ShowKind[] = [];
  if (cdpDev && cdpOut) out.push('cdp-detail');
  if (cdpBrief) out.push('cdp-brief');
  if ((lldpLocal && chassis) || lldpAlt) out.push('lldp-detail');
  if (lldpBrief) out.push('lldp-brief');
  if (arp) out.push('arp');
  return out;
}

/** Cheap routing check for the import dialog: does this text look like CLI show output? */
export function looksLikeShowOutput(text: string): boolean {
  return detectShowOutput(text).length > 0;
}

// --------------------------------------------------------------------------------------
// Graph builder
// --------------------------------------------------------------------------------------

interface NodeInfo {
  idx: number;
  device: Device;
  isLocal: boolean;
  arpOnly: boolean;
  /** Every spelling seen so far carried a domain ("sw1.corp.local", never bare "sw1"). */
  qualified: boolean;
  ip?: string;
  platform: string;
  desc: string;
  chassis?: string;
  flags: Flags;
  protocols: Set<string>;
  ports: Map<string, Interface>;
  notes: Set<string>;
}

const MAC_DOTTED = /^[0-9a-f]{4}\.[0-9a-f]{4}\.[0-9a-f]{4}$/;

/** "sw1.corp.local" → "sw1"; IPs and Cisco-dotted MACs are left whole. */
function shortOf(key: string): string {
  if (IPV4.test(key) || MAC_DOTTED.test(key)) return key;
  const i = key.indexOf('.');
  return i > 0 ? key.slice(0, i) : key;
}

/** Drop NX-OS/IOS serial suffixes ("sw1(FOC1234ABCD)") and clamp. */
function cleanName(raw: string | undefined): string {
  let n = unquote(raw ?? '').trim();
  if (n.endsWith(')')) {
    const open = n.lastIndexOf('(');
    const inner = open > 0 ? n.slice(open + 1, -1) : '';
    if (/^[A-Za-z0-9]{6,32}$/.test(inner) && /\d/.test(inner) && /[A-Za-z]/.test(inner)) {
      n = n.slice(0, open).trim();
    }
  }
  return clip(n, MAX_IMPORT_NAME);
}

class Builder {
  readonly nodes: NodeInfo[] = [];
  readonly links: Link[] = [];
  deviceCapHit = false;
  linkCapHit = false;
  private byFull = new Map<string, NodeInfo>();
  private byShort = new Map<string, NodeInfo>();
  private ipIndex = new Map<string, NodeInfo>();
  private linkKeys = new Set<string>();
  private pairKeys = new Set<string>();

  constructor(private layerId: string) {}

  find(rawName: string): NodeInfo | undefined {
    const name = cleanName(rawName);
    if (!name) return undefined;
    const key = name.toLowerCase();
    return this.byFull.get(key) ?? this.shortMatch(key);
  }

  /**
   * "sw1" and "sw1.corp.local" are one device, but "sw1.site-a.corp" and
   * "sw1.site-b.corp" are two: the short name only stands in for a full one when
   * one of the two spellings carries no domain at all.
   */
  private shortMatch(key: string): NodeInfo | undefined {
    const n = this.byShort.get(shortOf(key));
    if (!n) return undefined;
    const bare = shortOf(key) === key;
    return bare || !n.qualified ? n : undefined;
  }

  /** Existing node for this name (case-insensitive, domain-insensitive on a short-name collision) or a new one. */
  node(
    rawName: string,
    opts: { local?: boolean; arpOnly?: boolean } = {},
  ): NodeInfo | undefined {
    const name = cleanName(rawName);
    if (!name) return undefined;
    const key = name.toLowerCase();
    const short = shortOf(key);
    let n = this.byFull.get(key) ?? this.shortMatch(key);
    if (n) {
      // Once seen without a domain, the node answers to any spelling of its short name.
      if (short === key) n.qualified = false;
      // The shorter spelling is what people type at a prompt; prefer it for display.
      if (name.length < n.device.name.length) n.device.name = name;
    } else {
      if (this.nodes.length >= MAX_SHOW_DEVICES) {
        this.deviceCapHit = true;
        return undefined;
      }
      n = {
        idx: this.nodes.length,
        device: createDevice('generic', 0, 0, this.layerId, { name }),
        isLocal: false,
        arpOnly: !!opts.arpOnly,
        qualified: short !== key,
        platform: '',
        desc: '',
        flags: noFlags(),
        protocols: new Set(),
        ports: new Map(),
        notes: new Set(),
      };
      this.nodes.push(n);
    }
    this.byFull.set(key, n);
    if (!this.byShort.has(short)) this.byShort.set(short, n);
    if (opts.local) {
      n.isLocal = true;
      n.arpOnly = false;
    }
    return n;
  }

  byIp(ip: string): NodeInfo | undefined {
    return this.ipIndex.get(ip);
  }

  /** Remember that `ip` belongs to `n` without making it the management IP. */
  alias(ip: string, n: NodeInfo): void {
    if (!this.ipIndex.has(ip)) this.ipIndex.set(ip, n);
  }

  setIp(n: NodeInfo, ip: string | undefined): void {
    if (!ip) return;
    if (!n.ip && (this.ipIndex.get(ip) ?? n) === n) n.ip = ip;
    this.alias(ip, n);
  }

  port(n: NodeInfo, raw: string | undefined): Interface | undefined {
    const name = raw ? normalizeInterfaceName(raw) : undefined;
    if (!name) return undefined;
    const key = name.toLowerCase();
    let p = n.ports.get(key);
    if (!p) {
      if (n.ports.size >= MAX_PORTS_PER_DEVICE) return undefined;
      p = createInterface(name);
      n.ports.set(key, p);
      (n.device.interfaces ??= []).push(p);
    }
    return p;
  }

  linked(a: NodeInfo, b: NodeInfo): boolean {
    return this.pairKeys.has(a.idx < b.idx ? `${a.idx}|${b.idx}` : `${b.idx}|${a.idx}`);
  }

  link(
    a: NodeInfo,
    b: NodeInfo,
    ai: Interface | undefined,
    bi: Interface | undefined,
    inferred = false,
  ): boolean {
    if (a === b) return false;
    const ea = `${a.idx}:${ai ? ai.name.toLowerCase() : ''}`;
    const eb = `${b.idx}:${bi ? bi.name.toLowerCase() : ''}`;
    const key = ea < eb ? `${ea}|${eb}` : `${eb}|${ea}`;
    if (this.linkKeys.has(key)) return false;
    if (this.links.length >= MAX_SHOW_LINKS) {
      this.linkCapHit = true;
      return false;
    }
    this.linkKeys.add(key);
    this.pairKeys.add(a.idx < b.idx ? `${a.idx}|${b.idx}` : `${b.idx}|${a.idx}`);
    const partial: Partial<Link> = {};
    if (ai) {
      partial.sourceIfaceId = ai.id;
      partial.sourceInterface = ai.name;
    }
    if (bi) {
      partial.targetIfaceId = bi.id;
      partial.targetInterface = bi.name;
    }
    if (inferred) partial.inferred = true;
    this.links.push(createLink(a.device.id, b.device.id, this.layerId, partial));
    return true;
  }
}

// --------------------------------------------------------------------------------------
// Parsing
// --------------------------------------------------------------------------------------

interface Draft {
  proto: Proto;
  devId?: string;
  sysName?: string;
  chassis?: string;
  localIf?: string;
  remoteIf?: string;
  ip?: string;
  ipFromMgmt: boolean;
  mgmtMode: boolean;
  platform?: string;
  capsSys?: string;
  capsEn?: string;
  desc?: string;
  wantDesc: boolean;
}

interface Row {
  name: string;
  localIf: string;
  remoteIf: string;
  platform: string;
  caps: string;
}

const ALPHA_ONLY = /^[A-Za-z]+$/;
const PORT_NUM = /^\d+(?:[/.:]\d+)+$/;
const CAPS_TOKEN = /^[A-Za-z](?:,[A-Za-z])*,?$/;

/** One `show cdp neighbors` / `show lldp neighbors` table row (already split on whitespace). */
function parseTableRow(tokens: string[]): Row | null {
  const name = tokens[0];
  if (!name || tokens.length < 4) return null;
  let i = 1;
  let localIf = tokens[i] ?? '';
  // IOS prints "Gig 1/0/1" as two columns.
  if (ALPHA_ONLY.test(localIf) && PORT_NUM.test(tokens[i + 1] ?? '')) {
    localIf += tokens[i + 1] ?? '';
    i += 2;
  } else i += 1;
  if (!/^\d{1,6}$/.test(tokens[i] ?? '')) return null; // hold time
  i += 1;
  const rest = tokens.slice(i);
  if (rest.length === 0) return null;
  let remoteIf = rest[rest.length - 1] ?? '';
  let end = rest.length - 1;
  const prev = rest[end - 1] ?? '';
  if (end >= 1 && ALPHA_ONLY.test(prev) && PORT_NUM.test(remoteIf)) {
    remoteIf = prev + remoteIf;
    end -= 1;
  } else if (
    end >= 1 &&
    /^\d{1,4}$/.test(remoteIf) &&
    (prev.toLowerCase() === 'port' || ifacePrefix(prev) !== undefined)
  ) {
    // "Port 1" (a phone's PC port) or a bare "Gig 0" (an AP's radio-side port).
    remoteIf = `${prev} ${remoteIf}`;
    end -= 1;
  }
  const middle = rest.slice(0, end);
  let c = 0;
  while (c < middle.length && CAPS_TOKEN.test(middle[c] ?? '')) c++;
  return {
    name,
    localIf,
    remoteIf,
    caps: middle.slice(0, c).join(' '),
    platform: middle.slice(c).join(' '),
  };
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * Build devices and links from pasted `show cdp/lldp neighbors [detail]` and ARP
 * output. `localName` names the device that ran commands which have no prompt line
 * (default "This device"). Never throws.
 */
export function parseShowOutput(
  text: string,
  layerId: string,
  opts: { localName?: string } = {},
): ImportResult {
  const b = new Builder(layerId);
  const fallbackLocal = clip(opts.localName?.trim() || 'This device', MAX_IMPORT_NAME);
  let localName = fallbackLocal;
  let sawPrompt = false;
  let usedFallback = false;

  let cur: Draft | null = null;
  let table: Proto | null = null;
  let pendingId: string | undefined;
  let arpIface: string | undefined;
  let arista: string | undefined;
  let unparsed = 0;
  let arpIgnored = 0;
  let arpDropped = 0;
  let arpOverflow = 0;
  let inferredLinks = 0;
  const arpEntries: { local: NodeInfo; e: ArpEntry; via?: string }[] = [];

  const local = (): NodeInfo | undefined => {
    if (!sawPrompt) usedFallback = true;
    return b.node(localName, { local: true });
  };

  const startBlock = (proto: Proto): Draft => {
    flush();
    cur = { proto, ipFromMgmt: false, mgmtMode: false, wantDesc: false };
    return cur;
  };

  /** A neighbour seen from the local device, whatever format it came from. */
  const record = (
    proto: Proto,
    nameRaw: string,
    info: {
      localIf?: string;
      remoteIf?: string;
      ip?: string;
      platform?: string;
      desc?: string;
      chassis?: string;
      flags: Flags;
    },
  ): void => {
    const me = local();
    const nb = b.node(nameRaw);
    if (!me || !nb) return;
    nb.protocols.add(proto === 'cdp' ? 'CDP' : 'LLDP');
    me.protocols.add(proto === 'cdp' ? 'CDP' : 'LLDP');
    b.setIp(nb, validIp(info.ip));
    if (info.platform && !nb.platform) nb.platform = clip(info.platform, MAX_IMPORT_NAME);
    if (info.desc && !nb.desc) nb.desc = clip(info.desc, 300);
    if (info.chassis && !nb.chassis) nb.chassis = clip(info.chassis, 64);
    for (const k of Object.keys(info.flags) as (keyof Flags)[]) {
      if (info.flags[k]) nb.flags[k] = true;
    }
    b.link(me, nb, b.port(me, info.localIf), b.port(nb, info.remoteIf));
  };

  function flush(): void {
    const d = cur as Draft | null;
    cur = null;
    if (!d) return;
    const raw =
      d.proto === 'cdp'
        ? (d.devId ?? d.sysName ?? d.chassis)
        : (d.sysName ?? d.devId ?? d.chassis);
    if (!cleanName(raw)) {
      if (d.localIf || d.remoteIf || d.chassis || d.ip) unparsed++;
      return;
    }
    record(d.proto, raw ?? '', {
      localIf: d.localIf,
      remoteIf: d.remoteIf,
      ip: d.ip,
      platform: d.platform,
      desc: d.desc,
      chassis: d.chassis,
      flags: parseCaps(d.capsEn ?? d.capsSys, d.proto),
    });
  }

  /** Start a fresh block unless the current one is the same protocol and doesn't have `field` yet. */
  const ensure = (proto: Proto, field: 'devId' | 'chassis' | 'localIf'): Draft => {
    const c = cur as Draft | null;
    if (!c || c.proto !== proto || c[field] !== undefined) return startBlock(proto);
    return c;
  };

  const peerIfValue = (v: string): string =>
    unquote(v).replace(/^(?:ifname|local|mac|ifalias|ip)\s+/i, '');

  /** Apply one "key: value" line to the current block; false when the key isn't one we use. */
  const applyKv = (key: string, val: string): boolean => {
    switch (key) {
      case 'device id': {
        const d = startBlock('cdp');
        d.devId = val;
        return true;
      }
      case 'system name':
      case 'sysname': {
        const c = cur as Draft | null;
        (c ?? startBlock('lldp')).sysName = unquote(val);
        return true;
      }
      case 'local intf':
      case 'local interface':
      case 'local port id':
      case 'local port':
        ensure('lldp', 'localIf').localIf = unquote(val);
        return true;
      case 'chassis id':
      case 'chassisid': {
        const d = key === 'chassisid' && cur ? cur : ensure('lldp', 'chassis');
        d.chassis = peerIfValue(val);
        return true;
      }
      case 'port id':
      case 'portid': {
        const c = cur as Draft | null;
        if (c && c.proto === 'cdp') return true;
        (c ?? startBlock('lldp')).remoteIf = peerIfValue(val);
        return true;
      }
      case 'interface': {
        const lower = val.toLowerCase();
        if (/\bvia:/.test(lower)) {
          // lldpctl: "Interface:  eth0, via: LLDP, RID: 1, Time: ..."
          const d = startBlock('lldp');
          d.localIf = trimTrailPunct(val.split(',')[0] ?? '');
          return true;
        }
        const c = cur as Draft | null;
        if (!c || c.proto !== 'cdp') return true;
        const p = lower.indexOf(OUTGOING);
        if (p >= 0) {
          c.localIf = trimTrailPunct(val.slice(0, p));
          c.remoteIf = val.slice(p + OUTGOING.length).replace(/^\s*:\s*/, '');
        } else c.localIf = trimTrailPunct(val.split(',')[0] ?? '');
        return true;
      }
      case 'platform': {
        const c = cur as Draft | null;
        if (!c) return true;
        const at = val.toLowerCase().indexOf('capabilities:');
        if (at >= 0) {
          c.platform = trimTrailPunct(val.slice(0, at));
          c.capsSys = val.slice(at + 'capabilities:'.length).trim();
        } else c.platform = val;
        return true;
      }
      case 'capabilities':
      case 'system capabilities': {
        const c = cur as Draft | null;
        if (c) c.capsSys = val;
        return true;
      }
      case 'enabled capabilities': {
        const c = cur as Draft | null;
        if (c) c.capsEn = val;
        return true;
      }
      case 'capability': {
        // lldpctl: one line per capability, "Bridge, on"
        const c = cur as Draft | null;
        if (c && /,\s*on\s*$/i.test(val)) {
          c.capsEn = `${c.capsEn ?? ''} ${val.split(',')[0] ?? ''}`.trim();
        }
        return true;
      }
      case 'system description':
      case 'sysdescr':
      case 'version': {
        const c = cur as Draft | null;
        if (!c) return true;
        if (val) c.desc = clip(unquote(val), 300);
        else c.wantDesc = true;
        return true;
      }
      case 'ip address':
      case 'ipv4 address':
      case 'ip':
      case 'mgmtip': {
        const c = cur as Draft | null;
        const ip = validIp(val.split(/\s+/)[0]);
        if (c && ip && (!c.ip || (c.mgmtMode && !c.ipFromMgmt))) {
          c.ip = ip;
          c.ipFromMgmt = c.mgmtMode;
        }
        return true;
      }
      default:
        break;
    }
    if (key.startsWith('management address') || key.startsWith('mgmt address')) {
      const c = cur as Draft | null;
      if (!c) return true;
      const ip = validIp(val.split(/\s+/)[0]);
      if (ip && (!c.ip || !c.ipFromMgmt)) {
        c.ip = ip;
        c.ipFromMgmt = true;
      } else if (!val) c.mgmtMode = true;
      return true;
    }
    if (key.startsWith('entry address') || key.startsWith('interface address')) {
      const c = cur as Draft | null;
      if (c) c.mgmtMode = false;
      return true;
    }
    return false;
  };

  const lines = splitLines(text);
  for (const rawLine of lines) {
    const line = cleanLine(rawLine);
    const t = unbullet(line.trim());
    if (!t) {
      table = null;
      pendingId = undefined;
      continue;
    }

    const prompt = matchPrompt(t);
    if (prompt) {
      flush();
      table = null;
      pendingId = undefined;
      arpIface = undefined;
      arista = undefined;
      localName = prompt.host;
      sawPrompt = true;
      continue;
    }

    if (/^total\s+(?:cdp\s+)?entries\b/i.test(t)) {
      flush();
      table = null;
      continue;
    }
    if (CDP_HEADER.test(line) || (LLDP_HEADER.test(line) && /hold-?time/i.test(line))) {
      flush();
      table = CDP_HEADER.test(line) ? 'cdp' : 'lldp';
      pendingId = undefined;
      continue;
    }

    if (table) {
      const tokens = t.split(/\s+/);
      if (tokens.length === 1) {
        // A long device id wrapped onto its own line; the columns follow on the next one.
        pendingId = clip(tokens[0] ?? '', MAX_IMPORT_NAME);
        continue;
      }
      const row = parseTableRow(pendingId ? [pendingId, ...tokens] : tokens);
      pendingId = undefined;
      if (!row) {
        unparsed++;
        continue;
      }
      record(table, row.name, {
        localIf: row.localIf,
        remoteIf: row.remoteIf,
        platform: row.platform,
        flags: parseCaps(row.caps, table),
      });
      continue;
    }

    if (/^-{5,}$/.test(t)) {
      flush();
      continue;
    }

    const win = /^interface:\s*(\d{1,3}(?:\.\d{1,3}){3})\s+---/i.exec(t);
    if (win) {
      arpIface = win[1];
      continue;
    }

    const arp = parseArpLine(t);
    if (arp === ARP_IGNORED) {
      arpIgnored++;
      continue;
    }
    if (arp) {
      const me = local();
      if (!me) continue;
      if (arp.own) {
        b.setIp(me, arp.ip);
      } else if (arpEntries.length >= MAX_ARP_ENTRIES) arpDropped++;
      else arpEntries.push({ local: me, e: arp, via: arpIface });
      continue;
    }

    const kvPlain = splitKv(t);
    // Arista: "Interface Ethernet1 detected 1 LLDP neighbors:" then one "Neighbor mac/port" each.
    const aristaIf = /^interface\s+(\S+)\s+detected\s+\d+\s+lldp\s+neighbo/i.exec(t);
    if (aristaIf) {
      flush();
      arista = aristaIf[1];
      continue;
    }
    // Character classes that can't overlap the separators keep this linear: the lazy
    // `\S+?\/(\S+?),` form backtracked quadratically on a long run of slashes.
    const aristaNb = /^neighbor\s+[^\s/]+\/([^\s,]+),\s*age\b/i.exec(t);
    if (aristaNb) {
      const d = startBlock('lldp');
      d.localIf = arista;
      d.remoteIf = aristaNb[1];
      continue;
    }

    const c = cur as Draft | null;
    if (kvPlain) {
      const handled = applyKv(kvPlain.key, kvPlain.val);
      if (handled) {
        const after = cur as Draft | null;
        if (
          after &&
          kvPlain.key !== 'system description' &&
          kvPlain.key !== 'sysdescr' &&
          kvPlain.key !== 'version'
        ) {
          after.wantDesc = false;
        }
        continue;
      }
    }
    // A description whose text sits on the line(s) after its key.
    if (c && c.wantDesc) {
      c.desc = clip(t, 300);
      c.wantDesc = false;
    }
  }
  flush();

  // ARP last, so a host that CDP/LLDP also reported (same IP or name) is merged, not duplicated.
  let arpHosts = 0;
  for (const { local: me, e, via } of arpEntries) {
    let target = b.byIp(e.ip) ?? (e.name ? b.find(e.name) : undefined);
    if (!target) {
      if (arpHosts >= MAX_SHOW_ARP_HOSTS) {
        arpOverflow++;
        continue;
      }
      target = b.node(e.name ?? e.ip, { arpOnly: true });
      if (!target) continue;
      arpHosts++;
    }
    if (target === me) continue;
    b.setIp(target, e.ip);
    const seenOn = e.iface ?? (via ? `interface ${via}` : undefined);
    target.notes.add(`MAC ${e.mac}${seenOn ? `, seen on ${seenOn}` : ''}`);
    if (
      !b.linked(me, target) &&
      b.link(me, target, b.port(me, e.iface), undefined, true)
    ) {
      inferredLinks++;
    }
  }

  // Layout: the devices that ran commands on top, their neighbours beneath, ARP-only hosts last.
  const groups = [
    b.nodes.filter((n) => n.isLocal),
    b.nodes.filter((n) => !n.isLocal && !n.arpOnly),
    b.nodes.filter((n) => !n.isLocal && n.arpOnly),
  ];
  let row = 0;
  for (const g of groups) {
    g.forEach((n, i) => {
      n.device.x = ORIGIN.x + (i % COLS) * STEP;
      n.device.y = ORIGIN.y + (row + Math.floor(i / COLS)) * STEP;
    });
    row += Math.ceil(g.length / COLS);
  }

  for (const n of b.nodes) {
    const d = n.device;
    const hay = `${n.platform} ${n.desc}`;
    d.type = decideType(d.name, n.platform, n.desc, n.flags);
    d.vendor = detectVendor(hay);
    if (n.platform) d.model = clip(n.platform.replace(/^cisco\s+/i, ''), MAX_IMPORT_NAME);
    if (n.ip) d.managementIp = n.ip;
    const notes: string[] = [];
    if (n.protocols.size > 0)
      notes.push(`Learned from ${[...n.protocols].sort().join(' + ')} neighbour output.`);
    if (n.desc) notes.push(n.desc);
    if (n.chassis) notes.push(`Chassis ID ${n.chassis}`);
    notes.push(...[...n.notes].slice(0, 20));
    if (notes.length > 0) d.notes = clip(notes.join('\n'), MAX_IMPORT_TEXT);
  }

  const warnings: string[] = [];
  if (unparsed > 0) {
    warnings.push(
      `${plural(unparsed, "line didn't", "lines didn't")} look like neighbour entries and ${unparsed === 1 ? 'was' : 'were'} skipped.`,
    );
  }
  if (arpIgnored > 0) {
    warnings.push(
      `${plural(arpIgnored, 'ARP entry was', 'ARP entries were')} ignored (incomplete, broadcast or multicast).`,
    );
  }
  if (inferredLinks > 0) {
    warnings.push(
      "ARP entries show which addresses were seen, not how they're cabled — those links are marked inferred.",
    );
  }
  if (arpOverflow > 0) {
    warnings.push(
      `Only the first ${MAX_SHOW_ARP_HOSTS.toLocaleString('en-US')} ARP-only hosts were imported; ${plural(arpOverflow, 'more was', 'more were')} left out.`,
    );
  }
  if (arpDropped > 0) {
    warnings.push(
      `${plural(arpDropped, 'ARP entry', 'ARP entries')} beyond the first ${MAX_ARP_ENTRIES.toLocaleString('en-US')} were not read.`,
    );
  }
  if (b.deviceCapHit) {
    warnings.push(
      `Stopped at ${MAX_SHOW_DEVICES.toLocaleString('en-US')} devices; the rest of the paste was left out.`,
    );
  }
  if (b.linkCapHit) {
    warnings.push(
      `Stopped at ${MAX_SHOW_LINKS.toLocaleString('en-US')} links; the rest were left out.`,
    );
  }
  if (b.nodes.length === 0) {
    warnings.push('No CDP/LLDP neighbours or ARP entries were found in that text.');
  } else if (usedFallback && !sawPrompt) {
    warnings.push(
      `No prompt line was found, so the local device is called "${fallbackLocal}". Rename it, or paste with the prompt (e.g. "core-sw1#show cdp neighbors").`,
    );
  }

  return {
    devices: groups.flat().map((n) => n.device),
    links: b.links,
    warnings,
    skipped: unparsed + arpIgnored,
  };
}
