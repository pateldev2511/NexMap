/**
 * Interface names and speeds in one spelling, shared by everything that has to decide
 * whether two ports are the same port. "GigabitEthernet1/0/1", "Gig 1/0/1" and
 * "Gi1/0/1" are one port; so are Arista's "Et1" and "Ethernet1".
 */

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
  twogigabitethernet: 'Tw',
  tw: 'Tw',
  fivegigabitethernet: 'Fi',
  fi: 'Fi',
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

/** Own keys only: a port named "constructor1/1" must not read Object.prototype. */
export function ifacePrefix(word: string): string | undefined {
  const key = word.toLowerCase();
  return Object.hasOwn(IFACE_PREFIX, key) ? IFACE_PREFIX[key] : undefined;
}

function unquote(v: string): string {
  const t = v.trim();
  return t.length >= 2 && t.startsWith('"') && t.endsWith('"')
    ? t.slice(1, -1).trim()
    : t;
}

/**
 * One canonical short name per port: Gi1/0/1, Te1/1/1, Twe1/0/1, Fo1/1/1, Hu1/0/1,
 * Fa0/1, Eth1/1 (NX-OS/Arista "Ethernet"), Po1, Vl10, Lo0, Se0/0/0, Tu0, BE1.
 * Linux-style lower-case `eth0` and anything unrecognised (ge-0/0/0, Management1,
 * a MAC used as a port id) are kept as written, with inner whitespace squeezed.
 * Returns undefined for blanks and implausibly long values.
 */
export function normalizeInterfaceName(raw: string): string | undefined {
  const s = unquote(raw.length > 200 ? raw.slice(0, 200) : raw).trim();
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

/** What to compare: equal keys mean the same port on a given device. '' for a blank name. */
export function interfaceKey(raw: string): string {
  const key = (normalizeInterfaceName(raw) ?? '').toLowerCase();
  // Arista "Management1" is "Ma1" in every table it prints.
  const mgmt = /^(?:management|ma)\s?(\d[\d/]*)$/.exec(key);
  return mgmt ? `ma${mgmt[1]}` : key;
}

/** True for names this module knows (Gi…, Eth…, mgmt0…), so prose isn't taken for a port. */
export function isInterfaceName(raw: string): boolean {
  const m = IFACE_RE.exec(raw.trim());
  return !!m && (ifacePrefix(m[1] ?? '') !== undefined || /^(?:mgmt|management|ma)$/i.test(m[1] ?? ''));
}

/** VLAN interfaces, loopbacks, tunnels and port-channels: addresses, not sockets. */
export function isVirtualInterface(raw: string): boolean {
  return /^(?:vl|lo|tu|po|be|nu|null|nve|bdi)\s?\d/.test(interfaceKey(raw)) || /\.\d+$/.test(raw.trim());
}

/** Out-of-band management ports: "mgmt0", "Ma1", "Management1/1". */
export function isManagementInterface(raw: string): boolean {
  return /^(?:mgmt|ma)\d/.test(interfaceKey(raw));
}

/**
 * A speed in one spelling: "1000", "a-1000" and "1 Gbps" are "1G"; "100" is "100M".
 * undefined for "auto" and anything that isn't a speed.
 */
export function normalizeSpeed(raw: string | undefined): string | undefined {
  const m = /^(?:a-)?(\d{1,7}(?:\.\d{1,3})?)\s*([kmgt]?)(?:b|bps|bit\/s|bits\/s|be|ig|igabit|full)?$/i.exec(
    (raw ?? '').trim(),
  );
  if (!m) return undefined;
  const unit = (m[2] ?? '').toLowerCase();
  const mbps = Number(m[1]) * (unit === 'k' ? 0.001 : unit === 'g' ? 1000 : unit === 't' ? 1e6 : 1);
  if (!(mbps > 0)) return undefined;
  return mbps >= 1000 ? `${+(mbps / 1000).toFixed(3)}G` : `${+mbps.toFixed(3)}M`;
}
