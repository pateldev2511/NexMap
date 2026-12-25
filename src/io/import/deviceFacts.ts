/**
 * What a switch or router says about ITSELF: `show interfaces status`, `show vlan
 * brief`, `show ip interface brief`, `show mac address-table`, `show inventory`,
 * `show version` and running-config snippets, from Cisco IOS / IOS-XE / NX-OS and
 * Arista EOS. Neighbour tables and ARP stay with showCommands: every line this parser
 * doesn't claim is handed back in `rest` for it.
 *
 * Same rules as showCommands: untrusted text of any size, so lines are clamped before a
 * regex sees them, regexes are linear, totals are capped and nothing throws. Passwords,
 * keys and every other config line NexMap has no field for are dropped, not stored.
 *
 * When two commands disagree about one value the one closer to the live state wins (see
 * `Rank`) and the disagreement is reported. Weak evidence never argues with strong.
 */
import {
  interfaceKey,
  isInterfaceName,
  isVirtualInterface,
  normalizeInterfaceName,
  normalizeSpeed,
} from '@/lib/ifaceName';
import { parseCidr } from '@/lib/ipcidr';
import { readMedia } from '@/model/modules';
import {
  CONFIG_IFACE,
  INVENTORY_LINE,
  IP_BRIEF_HEADER,
  MAC_HEADER,
  STATUS_HEADER,
  VERSION_LINE,
  VLAN_HEADER,
} from './factsSniff';
import {
  cleanLine,
  detectVendor,
  isUnicastMac,
  matchPrompt,
  normalizeMac,
  shortOf,
  splitLines,
  validIp,
} from './showCommands';

export type FactKind = 'status' | 'vlans' | 'ip-brief' | 'mac' | 'inventory' | 'version' | 'config';

export const MAX_FACT_DEVICES = 500;
export const MAX_FACT_PORTS = 2_048;
const MAX_MACS = 50_000;
const MAX_VALUE = 256;
/** Longer than any line these commands print. */
const MAX_FACT_LINE = 600;
/** Reserved by Cisco for token ring / FDDI; every switch lists them and nobody uses them. */
const LEGACY_VLANS = new Set([1002, 1003, 1004, 1005]);

/** Where a value came from, in the words the user typed. */
const SRC = {
  status: 'show interfaces status',
  vlans: 'show vlan brief',
  'ip-brief': 'show ip interface brief',
  mac: 'show mac address-table',
  inventory: 'show inventory',
  version: 'show version',
  config: 'running-config',
} as const satisfies Record<FactKind, string>;

/** 1 = circumstantial, 2 = stated, 3 = the best source there is for this field. */
type Rank = 1 | 2 | 3;

export interface Fact<T> {
  value: T;
  source: string;
  rank: Rank;
}

export interface PortFacts {
  key: string;
  name: string;
  vlan?: Fact<number>;
  speed?: Fact<string>;
  /** What the port takes, and the module that is in it. */
  kind?: Fact<string>;
  module?: Fact<string>;
  ip?: Fact<string>;
  description?: Fact<string>;
  /** Carries several VLANs, so it has no access VLAN. */
  trunk: boolean;
  /** Belongs to a port-channel. */
  member: boolean;
  /** Up to two MACs learned here; `macCount` is how many there were. */
  macs: string[];
  macCount: number;
}

export interface DeviceFacts {
  /** '' when nothing in the paste says which device this is. */
  name: string;
  vendor?: string;
  model?: Fact<string>;
  serial?: Fact<string>;
  ports: Map<string, PortFacts>;
  /** VLAN id → name ('' when only the number is known). */
  vlans: Map<number, string>;
  kinds: Set<FactKind>;
}

export interface FactsResult {
  devices: DeviceFacts[];
  warnings: string[];
  kinds: FactKind[];
  /** The lines this parser had no use for, prompts included, for the neighbour parser. */
  rest: string;
}

interface Session extends DeviceFacts {
  /** VLAN id sets per port from `show vlan`, where a trunk can be listed many times. */
  vlanPorts: Map<string, Set<number>>;
  macVlans: Map<string, Set<number>>;
  units: { name: string; pid: string; sn: string }[];
}

const STATUS_WORDS = new Set([
  'connected', 'notconnect', 'notconnec', 'disabled', 'err-disabled', 'errdisabled', 'inactive',
  'monitoring', 'suspended', 'suspnd', 'up', 'down', 'xcvrabsen', 'xcvrabsent', 'sfpabsent',
  'noopermem', 'channeldo', 'linkflape', 'faulty', 'sfpinval', 'sfpinvali', 'nxosbpdu',
]);
const DUPLEX = /^(?:a-)?(?:full|half|auto|unconf)$/i;
const VLAN_STATE = /^(?:active|suspended|sus\/lshut|act\/lshut|act\/unsup|act\/ishut)$/i;

function clip(v: string, max = MAX_VALUE): string {
  return v.trim().slice(0, max);
}

function vlanId(v: string | undefined): number | undefined {
  if (!v || !/^\d{1,4}$/.test(v)) return undefined;
  const n = Number(v);
  return n >= 1 && n <= 4094 ? n : undefined;
}

/** "10,20-22" → ids; malformed parts are ignored. */
function vlanList(v: string): number[] {
  const out: number[] = [];
  for (const part of v.split(',', 4094)) {
    const [a, b] = part.trim().split(/ *- */);
    const from = vlanId(a);
    const to = b === undefined ? from : vlanId(b);
    if (from === undefined || to === undefined) continue;
    for (let i = from; i <= to && out.length < 4094; i++) out.push(i);
  }
  return out;
}

/** Dotted mask → prefix length, or undefined when it isn't contiguous. */
function maskBits(mask: string): number | undefined {
  if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(mask)) return undefined;
  const octets = mask.split('.').map(Number);
  if (octets.some((o) => o > 255)) return undefined;
  const bits = octets.map((o) => o.toString(2).padStart(8, '0')).join('');
  return /^1*0*$/.test(bits) ? bits.lastIndexOf('1') + 1 : undefined;
}

/** "Gi1/0/1 - 24, Gi1/0/30" → every port it names (at most 128). */
function expandRange(v: string): string[] {
  const out: string[] = [];
  for (const part of v.split(',', 32)) {
    if (part.length > 64) continue;
    const m = /^(.*?\d[\d/.]*?)(\d+) *- *(\d+)$/.exec(part.trim()) ?? /^([A-Za-z-]+ ?)(\d+) *- *(\d+)$/.exec(part.trim());
    if (!m) {
      if (part.trim()) out.push(part.trim());
      continue;
    }
    const from = Number(m[2]);
    const to = Number(m[3]);
    for (let i = from; i <= to && out.length < 128; i++) out.push(`${m[1]}${i}`);
  }
  return out;
}

function newSession(name: string): Session {
  return {
    name: clip(name),
    ports: new Map(),
    vlans: new Map(),
    kinds: new Set(),
    vlanPorts: new Map(),
    macVlans: new Map(),
    units: [],
  };
}

/** Same device? Case never matters, and a domain only does when both names carry one. */
export function sameHost(a: string, b: string): boolean {
  const x = a.trim().toLowerCase();
  const y = b.trim().toLowerCase();
  if (x === y) return true;
  const sx = shortOf(x);
  const sy = shortOf(y);
  return sx === sy && (sx === x || sy === y);
}

export function parseDeviceFacts(text: string): FactsResult {
  const sessions: Session[] = [];
  const warnings: string[] = [];
  const disagreements: string[] = [];
  const rest: string[] = [];
  let cur: Session | null = null;
  let sawPrompt = false;
  let dropped = 0;
  let macs = 0;

  /** The device speaking now; lines before any prompt belong to a nameless one. */
  const session = (): Session | null => {
    if (cur) return cur;
    if (sessions.length >= MAX_FACT_DEVICES) return null;
    cur = newSession('');
    sessions.push(cur);
    return cur;
  };
  const switchTo = (host: string): void => {
    const known = sessions.find((s) => s.name && sameHost(s.name, host));
    if (known) cur = known;
    else if (sessions.length < MAX_FACT_DEVICES) {
      cur = newSession(host);
      sessions.push(cur);
    } else {
      cur = null;
      dropped++;
    }
  };
  /** A name the output itself gives ("hostname sw1", "sw1 uptime is"): only used without prompts. */
  const nameIs = (host: string): void => {
    if (sawPrompt) return;
    if (cur?.name && !sameHost(cur.name, host)) switchTo(host);
    else {
      const s = session();
      if (s && !s.name) {
        const known = sessions.find((o) => o !== s && o.name && sameHost(o.name, host));
        if (!known) s.name = clip(host);
      }
    }
  };

  const portOf = (raw: string): PortFacts | null => {
    const name = normalizeInterfaceName(raw);
    const s = session();
    if (!name || !s) return null;
    const key = interfaceKey(name);
    let p = s.ports.get(key);
    if (!p) {
      if (s.ports.size >= MAX_FACT_PORTS) return null;
      p = { key, name, trunk: false, member: false, macs: [], macCount: 0 };
      s.ports.set(key, p);
    }
    return p;
  };

  const pick = <T extends string | number>(
    old: Fact<T> | undefined,
    value: T,
    kind: FactKind,
    rank: Rank,
    what: () => string,
    same: (a: T, b: T) => boolean = (a, b) => String(a).toLowerCase() === String(b).toLowerCase(),
  ): Fact<T> => {
    const next: Fact<T> = { value, source: SRC[kind], rank };
    if (!old) return next;
    const win = rank >= old.rank ? next : old;
    if (!same(old.value, value) && Math.min(rank, old.rank) > 1) {
      const lose = win === next ? old : next;
      disagreements.push(
        `${what()} is ${win.value} in ${win.source} but ${lose.value} in ${lose.source}; ${win.value} was used.`,
      );
    }
    return win;
  };
  const at = (p: PortFacts, what: string) => () => `${cur?.name || 'This device'} ${p.name}: ${what}`;

  const setVlan = (p: PortFacts, v: number, kind: FactKind, rank: Rank) => {
    p.vlan = pick(p.vlan, v, kind, rank, at(p, 'VLAN'));
  };
  const setDesc = (p: PortFacts, v: string, kind: FactKind, rank: Rank) => {
    const d = clip(v);
    // `show interfaces status` cuts names short; a cut-off name isn't a different one.
    if (d) p.description = pick(p.description, d, kind, rank, at(p, 'description'), (a, b) => a.startsWith(b) || b.startsWith(a));
  };
  const setIp = (p: PortFacts, v: string, kind: FactKind, rank: Rank) => {
    const host = (x: string) => x.split('/')[0];
    p.ip = pick(p.ip, v, kind, rank, at(p, 'address'), (a, b) => host(a) === host(b));
  };
  const setSpeed = (p: PortFacts, v: string | undefined, kind: FactKind, rank: Rank) => {
    if (v) p.speed = pick(p.speed, v, kind, rank, at(p, 'speed'));
  };
  const setModel = (v: string, kind: FactKind, rank: Rank) => {
    const s = session();
    const d = clip(v);
    if (!s || !d || /^(?:n\/a|unspecified)$/i.test(d)) return;
    s.model = pick(s.model, d, kind, rank, () => `${s.name || 'This device'}: model`);
    s.kinds.add(kind);
  };
  const setSerial = (v: string, kind: FactKind, rank: Rank) => {
    const s = session();
    if (!s || !/^[A-Za-z0-9-]{4,40}$/.test(v) || /^n\/?a$/i.test(v)) return;
    s.serial = pick(s.serial, v, kind, rank, () => `${s.name || 'This device'}: serial number`);
    s.kinds.add(kind);
  };
  const addVlan = (id: number, name: string) => {
    const s = session();
    if (!s || LEGACY_VLANS.has(id)) return;
    if (name || !s.vlans.has(id)) s.vlans.set(id, clip(name) || s.vlans.get(id) || '');
  };
  const mark = (k: FactKind) => session()?.kinds.add(k);

  type Mode = 'none' | 'neighbour' | 'status' | 'vlans' | 'ip-brief' | 'mac' | 'config' | 'arista-inv';
  let mode = 'none' as Mode;
  /** Config context: the ports or VLANs the indented lines below apply to. */
  let ctxPorts: PortFacts[] = [];
  let ctxVlans: number[] = [];
  /** `show vlan`: the VLAN whose port list continues on the next line. */
  let vlanRow: number | undefined;
  let banner: string | null = null;
  let bannerLines = 0;
  let aristaHead = '';

  const setMode = (m: Mode) => {
    mode = m;
    ctxPorts = [];
    ctxVlans = [];
    vlanRow = undefined;
  };

  const statusRow = (t: string): void => {
    const tok = t.split(/\s+/, 64);
    if (!tok[0] || !isInterfaceName(tok[0])) return;
    // Names may contain anything, "connected" included: the last fitting status wins.
    let i = -1;
    let d = -1;
    for (let k = tok.length - 3; k >= 1; k--) {
      if (!STATUS_WORDS.has(tok[k]!.toLowerCase())) continue;
      // VLAN is one column, or "in Po1" for a port-channel member.
      const at = DUPLEX.test(tok[k + 2] ?? '') ? k + 2 : DUPLEX.test(tok[k + 3] ?? '') ? k + 3 : -1;
      if (at > 0) {
        i = k;
        d = at;
        break;
      }
    }
    const p = portOf(tok[0]);
    if (!p || i < 0) return;
    mark('status');
    const name = tok.slice(1, i).join(' ');
    if (name && name !== '--') setDesc(p, name, 'status', 2);
    const v = tok[i + 1] ?? '';
    if (/^trunk/i.test(v)) p.trunk = true;
    else if (/^in$/i.test(v)) p.member = true;
    else {
      const id = vlanId(v);
      if (id !== undefined) setVlan(p, id, 'status', 3);
    }
    setSpeed(p, normalizeSpeed(tok[d + 1]), 'status', 3);
    const media = readMedia(tok.slice(d + 2).join(' '), Number(/^(\d+(?:\.\d+)?)G/.exec(normalizeSpeed(tok[d + 1]) ?? '')?.[1] ?? 0));
    if (media?.kind) p.kind = pick(p.kind, media.kind, 'status', 3, at(p, 'connector'));
    if (media?.module) p.module = pick(p.module, media.module, 'status', 3, at(p, 'module'));
  };

  const vlanPortsFrom = (id: number, list: string): void => {
    const s = session();
    if (!s) return;
    for (const raw of list.split(/[\s,]+/, 600)) {
      if (!raw || !isInterfaceName(raw)) continue;
      const p = portOf(raw);
      if (!p) continue;
      const set = s.vlanPorts.get(p.key) ?? new Set<number>();
      set.add(id);
      s.vlanPorts.set(p.key, set);
    }
  };
  const vlanRowOf = (line: string, t: string): void => {
    const tok = t.split(/\s+/, 200);
    const id = vlanId((tok[0] ?? '').replace(/\*$/, ''));
    const st = tok.findIndex((x, i) => i >= 1 && VLAN_STATE.test(x));
    if (id !== undefined && st >= 1 && /^\S/.test(line.trimStart()) && !/^\s{8,}/.test(line)) {
      mark('vlans');
      vlanRow = id;
      addVlan(id, tok.slice(1, st).join(' '));
      vlanPortsFrom(id, tok.slice(st + 1).join(' '));
    } else if (vlanRow !== undefined && /^\s/.test(line)) vlanPortsFrom(vlanRow, t);
  };

  const ipBriefRow = (t: string): void => {
    // "GigabitEthernet1/0/1   10.0.0.1   YES NVRAM  up  up"
    const tok = t.split(/\s+/, 12);
    if (!tok[0] || !isInterfaceName(tok[0]) || !tok[1]) return;
    const [host, bits] = tok[1].split('/');
    const ip = validIp(host);
    if (!ip && !/^(?:unassigned|unknown|--)$/i.test(tok[1])) return;
    mark('ip-brief');
    const p = portOf(tok[0]);
    if (!p || !ip) return;
    setIp(p, bits !== undefined && parseCidr(`${ip}/${bits}`) ? `${ip}/${bits}` : ip, 'ip-brief', 2);
  };

  /** One MAC table row, recognised by its own shape (no header needed). */
  const macRow = (t: string): boolean => {
    const tok = t.replace(/^[*+~()\s]*(?:[GCO]\s+)?/, '').split(/\s+/, 16);
    const mac = normalizeMac(tok[1] ?? '');
    if (!mac || !/^(?:dynamic|static|secure)$/i.test(tok[2] ?? '')) return false;
    const ports = tok.slice(3).filter((x) => isInterfaceName(x));
    const id = vlanId(tok[0]);
    const s = session();
    if (!s || ports.length !== 1 || id === undefined || !isUnicastMac(mac)) return true;
    if (++macs > MAX_MACS) return true;
    mark('mac');
    const p = portOf(ports[0]!);
    if (!p) return true;
    p.macCount++;
    if (p.macs.length < 2 && !p.macs.includes(mac)) p.macs.push(mac);
    const set = s.macVlans.get(p.key) ?? new Set<number>();
    set.add(id);
    s.macVlans.set(p.key, set);
    return true;
  };

  const versionLine = (t: string): boolean => {
    let m = /^([A-Za-z0-9][\w.-]{0,62}) uptime is /.exec(t);
    if (m) {
      nameIs(m[1]!);
      return true;
    }
    if ((m = /^device name: *(\S+)$/i.exec(t))) {
      nameIs(m[1]!);
      return true;
    }
    if (/^cisco (?:ios|nexus operating|adaptive)/i.test(t)) {
      const s = session();
      if (s) s.vendor ??= 'Cisco';
      mark('version');
      return true;
    }
    if ((m = /^arista (\S*\d\S*)/i.exec(t))) {
      const s = session();
      if (s) s.vendor ??= 'Arista';
      setModel(m[1]!, 'version', 2);
      return true;
    }
    if ((m = /^model number *: *(\S+)/i.exec(t))) return setModel(m[1]!, 'version', 2), true;
    if ((m = /^(?:system )?serial number *: *(\S+)$/i.exec(t))) return setSerial(m[1]!, 'version', 2), true;
    // A board id is often the chassis serial but not always, so it only fills a gap.
    if ((m = /^processor board id (\S+)$/i.exec(t))) return setSerial(m[1]!, 'version', 1), true;
    if ((m = /^cisco (\S+) \([^)]{1,60}\) processor/i.exec(t))) return setModel(m[1]!, 'version', 1), true;
    if ((m = /^cisco nexus\S* (?:\S+ )?(\S*\d\S*) chassis/i.exec(t))) return setModel(m[1]!, 'version', 1), true;
    return false;
  };

  const inventoryLine = (t: string): boolean => {
    let m = /^name: *"([^"]*)", *descr:/i.exec(t);
    if (m) {
      session()?.units.push({ name: m[1]!, pid: '', sn: '' });
      return true;
    }
    m = /^pid: *(\S*) *,.*?\bsn: *(\S*)/i.exec(t);
    const units = cur?.units;
    if (!m || !units?.length) return false;
    const u = units[units.length - 1]!;
    u.pid = m[1] === ',' ? '' : m[1]!;
    u.sn = m[2]!;
    return true;
  };

  const configLine = (raw: string): void => {
    const t = raw.trim();
    let m: RegExpExecArray | null;
    if ((m = /^hostname +"?([\w.-]{1,64})"?$/i.exec(t))) {
      mark('config');
      nameIs(m[1]!);
      ctxPorts = [];
      ctxVlans = [];
      return;
    }
    if ((m = /^int(?:erface)? +(range +)?(.+)$/i.exec(t)) && CONFIG_IFACE.test(t)) {
      ctxVlans = [];
      const names = m[1] ? expandRange(m[2]!) : [m[2]!];
      ctxPorts = names.filter(isInterfaceName).map(portOf).filter((p): p is PortFacts => p !== null);
      if (ctxPorts.length) mark('config');
      return;
    }
    if ((m = /^vlan +(\d[\d, -]*)$/i.exec(t))) {
      ctxPorts = [];
      ctxVlans = vlanList(m[1]!);
      if (ctxVlans.length) mark('config');
      for (const id of ctxVlans) addVlan(id, '');
      return;
    }
    if (t === '!' || /^(?:exit|end)$/i.test(t)) {
      ctxPorts = [];
      ctxVlans = [];
      if (/^end$/i.test(t)) setMode('none');
      return;
    }
    if (ctxVlans.length === 1 && (m = /^name +(.+)$/i.exec(t))) {
      addVlan(ctxVlans[0]!, m[1]!.replace(/^"|"$/g, ''));
      return;
    }
    // A new unindented block ("router ospf 1") ends the one before it.
    if (/^(?:router|line|ip route|ip access-list|class-map|policy-map|aaa|username)\b/i.test(raw)) ctxPorts = [];
    for (const p of ctxPorts) {
      if ((m = /^desc(?:ription)? +(.+)$/i.exec(t))) setDesc(p, m[1]!, 'config', 3);
      else if ((m = /^switchport access vlan +(\d+)$/i.exec(t))) {
        const id = vlanId(m[1]);
        if (id !== undefined) setVlan(p, id, 'config', 2);
      } else if ((m = /^switchport mode +(\S+)/i.exec(t))) p.trunk = /^trunk$/i.test(m[1]!);
      else if (/^(?:channel-group|channel-protocol) /i.test(t)) p.member = true;
      else if ((m = /^speed +(?:forced +)?(\S+)/i.exec(t))) setSpeed(p, normalizeSpeed(m[1]), 'config', 2);
      else if ((m = /^ip address +(\S+)(?: +(\S+))?/i.exec(t)) && !/\bsecondary\b/i.test(t)) {
        const [host, bits] = m[1]!.split('/');
        const ip = validIp(host);
        const n = bits !== undefined ? Number(bits) : maskBits(m[2] ?? '');
        if (ip) setIp(p, n !== undefined && parseCidr(`${ip}/${n}`) ? `${ip}/${n}` : ip, 'config', 3);
      }
    }
  };

  const keep = (raw: string) => rest.push(raw);

  for (const raw of splitLines(text)) {
    if (banner !== null) {
      // Banner text is prose that can look like anything; skip it, but not forever.
      if (raw.includes(banner) || ++bannerLines > 200) banner = null;
      continue;
    }
    const line = cleanLine(raw).slice(0, MAX_FACT_LINE);
    const t = line.trim();
    if (!t) {
      vlanRow = undefined;
      // Blank lines inside `show run` are just spacing.
      if (mode !== 'config' && mode !== 'neighbour' && mode !== 'arista-inv') setMode('none');
      keep('');
      continue;
    }

    const prompt = matchPrompt(t);
    if (prompt) {
      if (!sawPrompt && cur && !(cur as Session).name && !(cur as Session).kinds.size) {
        sessions.splice(sessions.indexOf(cur), 1);
      }
      sawPrompt = true;
      if (!cur || !(cur as Session).name || !sameHost((cur as Session).name, prompt.host)) switchTo(prompt.host);
      if (prompt.config) {
        // Typed configuration: the context carries over from one prompt line to the next.
        if (mode !== 'config') setMode('config');
        if (prompt.cmd) configLine(prompt.cmd);
      } else setMode(/^(?:do +)?sh\w* +run/i.test(prompt.cmd) ? 'config' : 'none');
      keep(raw);
      continue;
    }

    // Headers first: they start a table whatever came before.
    if (STATUS_HEADER.test(line)) {
      setMode('status');
      continue;
    }
    if (VLAN_HEADER.test(line)) {
      setMode('vlans');
      continue;
    }
    if (IP_BRIEF_HEADER.test(line)) {
      setMode('ip-brief');
      continue;
    }
    if (MAC_HEADER.test(line)) {
      setMode('mac');
      continue;
    }
    if (INVENTORY_LINE.test(line)) {
      if (mode !== 'none') setMode('none');
      inventoryLine(t);
      continue;
    }
    if (/^system information$/i.test(t)) {
      setMode('arista-inv');
      aristaHead = '';
      continue;
    }
    if (/^(?:- +)?(?:device[ -]?id\b|local intf:|local port id:|chassis ?id:)/i.test(t) || /^interface:? +\S+(?: detected |, *via:)/i.test(t)) {
      setMode('neighbour');
      keep(raw);
      continue;
    }
    if (mode === 'neighbour') {
      keep(raw);
      // Without prompts, the next command starts at a line no neighbour block contains.
      if (/ uptime is /.test(t) || /^hostname \S+$/i.test(t) || CONFIG_IFACE.test(t)) setMode('none');
      else continue;
    }

    if (mode === 'arista-inv') {
      if (/^-[- ]+$/.test(t)) continue;
      if (/^(?:model|hw version)\b/i.test(t)) aristaHead = t.toLowerCase();
      else if (aristaHead.startsWith('model')) {
        setModel(t.split(/\s+/)[0]!, 'inventory', 3);
        aristaHead = '';
      } else if (aristaHead.startsWith('hw version')) {
        setSerial(t.split(/\s+/)[1] ?? '', 'inventory', 3);
        setMode('none');
      }
      continue;
    }
    if (/^[-\s]+$/.test(t)) {
      if (mode === 'none') keep(raw);
      continue;
    }

    const looksConfig =
      CONFIG_IFACE.test(t) ||
      /^hostname +\S+$/i.test(t) ||
      /^vlan +\d[\d, -]*$/i.test(t) ||
      /^(?:building configuration\.\.\.|current configuration *:|!running configuration)/i.test(t);
    if (looksConfig && mode !== 'config') setMode('config');

    if (mode === 'config') {
      const b = /^banner +\S+ +(\^C|.)(.*)$/i.exec(raw.trim());
      if (b) {
        if (!b[2]!.includes(b[1]!)) {
          banner = b[1]!;
          bannerLines = 0;
        }
        continue;
      }
      // `show version` pasted straight after a config, with no prompt between.
      if (!/^\s/.test(line) && VERSION_LINE.test(t) && versionLine(t)) {
        setMode('none');
        continue;
      }
      configLine(line);
      continue;
    }
    if (mode === 'status') statusRow(t);
    else if (mode === 'vlans') vlanRowOf(line, t);
    else if (mode === 'ip-brief') ipBriefRow(t);
    else if (macRow(t) || mode === 'mac') continue;
    else if (!inventoryLine(t) && !versionLine(t)) keep(raw);
  }

  // ── Settle what only the whole paste can answer ─────────────────────────────────────
  for (const s of sessions) {
    cur = s;
    for (const [key, ids] of s.vlanPorts) {
      const p = s.ports.get(key)!;
      // NX-OS lists a trunk under every VLAN it carries; IOS lists access ports only.
      if (ids.size > 1) p.trunk = true;
      else if (!p.trunk && !p.member) setVlan(p, [...ids][0]!, 'vlans', 2);
    }
    for (const [key, ids] of s.macVlans) {
      const p = s.ports.get(key)!;
      // One device heard on the port: its VLAN is the port's. More could be a trunk.
      if (p.macCount === 1 && !p.trunk && !p.member && !p.vlan && !isVirtualInterface(p.name)) {
        setVlan(p, [...ids][0]!, 'mac', 1);
      }
    }
    for (const p of s.ports.values()) if (p.trunk) delete p.vlan;

    const stacked = s.units.filter((u) => /^(?:switch *)?\d$/i.test(u.name) && u.sn);
    const main =
      s.units.find((u) => /chassis|^switch *1$|^1$/i.test(u.name) && u.sn) ??
      s.units.find((u) => u.sn || u.pid);
    if (main) {
      setModel(main.pid, 'inventory', 3);
      setSerial(main.sn, 'inventory', 3);
      if (stacked.length > 1) {
        warnings.push(
          `${s.name || 'This device'} is a stack of ${stacked.length}. The serial number is member ${main.name.replace(/\D/g, '') || '1'}'s; the others are not stored.`,
        );
      }
    }
    if (s.model) s.vendor ??= detectVendor(s.model.value);
  }

  const devices = sessions.filter((s) => s.kinds.size > 0);
  const kinds = new Set<FactKind>();
  for (const d of devices) for (const k of d.kinds) kinds.add(k);
  const unique = [...new Set(disagreements)];
  warnings.push(...unique.slice(0, 20));
  if (unique.length > 20) warnings.push(`${unique.length - 20} more values differ between commands.`);
  if (dropped > 0) warnings.push(`Stopped at ${MAX_FACT_DEVICES} devices; the rest of the paste was left out.`);
  if (macs > MAX_MACS) warnings.push(`Only the first ${MAX_MACS.toLocaleString('en-US')} MAC addresses were read.`);
  return { devices, warnings, kinds: [...kinds], rest: rest.join('\n') };
}
