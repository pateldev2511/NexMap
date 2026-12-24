/**
 * The three "interface / indented lines" syntaxes: Cisco IOS and IOS-XE, Arista EOS and
 * Aruba AOS-CX. They differ in words, not in shape, so one generator reads a dialect.
 */
import { intToIpv4 } from '@/lib/ipam';
import type { ConfigAddress, ConfigPort, DeviceConfigModel } from './model';
import { safeHostname } from './sanitize';
import { formatRanges, type VlanRange } from './vlanList';
import {
  ConfigWriter,
  PortNames,
  parentPorts,
  portLabel,
  vlanNames,
  writeHeader,
  writeIssues,
  writeUnused,
  type HeaderInfo,
} from './writer';

export interface CliDialect {
  platform: string;
  hostnameMax: number;
  descriptionMax: number;
  acceptsPort(name: string): boolean;
  /** `port` is what follows "interface". */
  portToken(name: string): string;
  sviToken(vlan: number): string;
  /** VLANs the platform creates itself, or refuses. */
  builtInVlan(id: number): boolean;
  /** Dotted mask ("10.0.0.1 255.255.255.0") or prefix ("10.0.0.1/24"). */
  dottedMask: boolean;
  /** Makes a port a routed one. null: it already is. */
  routed(p: ConfigPort, m: DeviceConfigModel): string | null;
  /** Said on a switch port before its VLANs. */
  switched: string | null;
  access(vlan: number): string[];
  trunk(native: number | undefined): string[];
  allowed(list: string, first: boolean): string;
  encapsulation(vlan: number): string;
  /** Ports that need "no shutdown" to come up. */
  enable(p: ConfigPort, m: DeviceConfigModel): boolean;
  /** A management port's address line, when it isn't "ip address". */
  mgmtAddress?: string;
  /** The default gateway line inside the management port, on platforms that keep it there. */
  mgmtGateway?: string;
  gateway(ip: string): string;
}

/** True when `name` is a kind the platform has (short forms count) followed by numbers. */
function interfaceName(kinds: readonly string[]) {
  return (name: string): boolean => {
    const m = /^([a-z][a-z-]+)(\d+(?:\/\d+){0,3}(?::\d+)?(?:\.\d+)?)$/i.exec(name);
    if (!m) return false;
    const kind = m[1]!.toLowerCase();
    // "eth0" is a Linux name, and "port1" a generic one the CLI would read as Port-channel1.
    return kinds.some((k) => k.startsWith(kind)) && !/^(?:eth?0|port\d.*)$/i.test(name);
  };
}

const switchportAccess = (vlan: number) => ['switchport mode access', `switchport access vlan ${vlan}`];
const switchportTrunk = (native: number | undefined) => [
  'switchport mode trunk',
  ...(native !== undefined ? [`switchport trunk native vlan ${native}`] : []),
];
const switchportAllowed = (list: string, first: boolean) => `switchport trunk allowed vlan ${first ? '' : 'add '}${list}`;

export const IOS: CliDialect = {
  platform: 'Cisco IOS',
  hostnameMax: 63,
  descriptionMax: 200,
  acceptsPort: interfaceName([
    'ethernet', 'fastethernet', 'gigabitethernet', 'twogigabitethernet', 'fivegigabitethernet',
    'tengigabitethernet', 'twentyfivegige', 'fortygigabitethernet', 'hundredgige', 'appgigabitethernet',
    'port-channel', 'loopback', 'tunnel', 'serial', 'cellular',
  ]),
  portToken: (name) => name,
  sviToken: (vlan) => `Vlan${vlan}`,
  builtInVlan: (id) => id === 1 || (id >= 1002 && id <= 1005),
  dottedMask: true,
  routed: (p, m) => (m.kind === 'switch' && p.role === 'physical' ? 'no switchport' : null),
  switched: null,
  access: switchportAccess,
  trunk: switchportTrunk,
  allowed: switchportAllowed,
  encapsulation: (vlan) => `encapsulation dot1Q ${vlan}`,
  enable: (p, m) => p.role !== 'loopback' && (!!p.address || (m.kind === 'router' && p.linked)),
  gateway: (ip) => `ip default-gateway ${ip}`,
};

export const EOS: CliDialect = {
  ...IOS,
  platform: 'Arista EOS',
  acceptsPort: interfaceName(['ethernet', 'management', 'port-channel', 'loopback', 'tunnel']),
  builtInVlan: (id) => id === 1,
  dottedMask: false,
  routed: (p) => (p.role === 'physical' ? 'no switchport' : null),
  encapsulation: (vlan) => `encapsulation dot1q vlan ${vlan}`,
  enable: () => false,
  gateway: (ip) => `ip route 0.0.0.0/0 ${ip}`,
};

export const AOS_CX: CliDialect = {
  platform: 'Aruba AOS-CX',
  hostnameMax: 32,
  descriptionMax: 64,
  acceptsPort: (name) => /^(?:\d+\/\d+\/\d+(?::\d+)?(?:\.\d+)?|lag\d+|loopback\d+|mgmt)$/i.test(name),
  portToken: (name) => name.toLowerCase().replace(/^(lag|loopback)(\d)/, '$1 $2'),
  sviToken: (vlan) => `vlan ${vlan}`,
  builtInVlan: (id) => id === 1,
  dottedMask: false,
  routed: (p) => (p.role === 'physical' ? 'routing' : null),
  switched: 'no routing',
  access: (vlan) => [`vlan access ${vlan}`],
  trunk: (native) => (native !== undefined ? [`vlan trunk native ${native}`] : []),
  allowed: (list) => `vlan trunk allowed ${list}`,
  encapsulation: (vlan) => `encapsulation dot1q ${vlan}`,
  // Not a switch port whose VLAN is unknown: bringing it up would drop it into VLAN 1.
  enable: (p, m) => p.role !== 'loopback' && (!!p.address || !!p.l2 || m.kind === 'router'),
  mgmtAddress: 'ip static',
  mgmtGateway: 'default-gateway',
  gateway: (ip) => `ip route 0.0.0.0/0 ${ip}`,
};

const maskOf = (prefix: number): string => intToIpv4(prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0);

/** Long VLAN lists go over several lines: a CLI cuts off a line that is too long. */
function listLines(ranges: readonly VlanRange[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < ranges.length; i += 16) out.push(formatRanges(ranges.slice(i, i + 16)));
  return out;
}

export function generateCli(m: DeviceConfigModel, d: CliDialect, header: HeaderInfo): ConfigWriter {
  const w = new ConfigWriter('!');
  writeHeader(w, m, header);

  const hostname = safeHostname(m.device.name, d.hostnameMax);
  if (hostname) w.line(`hostname ${hostname}`);
  else w.todo('the device has no usable name for a hostname');
  w.gap();

  const names = vlanNames(m, ['default'], () => '');
  if (m.kind === 'switch') {
    for (const v of m.vlans) {
      if (d.builtInVlan(v.id)) continue;
      w.line(`vlan ${v.id}`);
      const name = names.get(v.id);
      if (name) w.line(`   name ${name}`);
      else w.todo('the VLAN has no name in the design', `VLAN ${v.id}`, '   ');
      w.line('   exit');
    }
    w.gap();
  }

  const ports = new PortNames(w, d.acceptsPort, d.platform);
  const parents = parentPorts(m);
  const svis = new Set<number>();
  let gatewayDone = false;
  const addressLine = (p: ConfigPort, a: ConfigAddress) => {
    if (a.prefix === undefined) {
      w.todo(`address ${a.ip} has no subnet mask in the design`, portLabel(p), '   ');
      return;
    }
    const verb = p.role === 'mgmt' && d.mgmtAddress ? d.mgmtAddress : a.v6 ? 'ipv6 address' : 'ip address';
    w.line(`   ${verb} ${d.dottedMask && !a.v6 ? `${a.ip} ${maskOf(a.prefix)}` : `${a.ip}/${a.prefix}`}`);
  };

  for (const p of m.ports) {
    let token: string;
    let live = true;
    if (p.role === 'svi') {
      if (p.vlanId === undefined) {
        w.todo('the VLAN interface has no valid VLAN number, so it is left out', portLabel(p));
        w.gap();
        continue;
      }
      token = d.sviToken(p.vlanId);
      // Two spellings of one VLAN interface must not become two blocks.
      live = !svis.has(p.vlanId);
      if (!live) w.todo('another port has the same name, so its lines are commented out', portLabel(p));
      svis.add(p.vlanId);
    } else {
      const c = ports.claim(p);
      token = d.portToken(c.name);
      live = c.live;
    }
    if (p.role === 'sub' && p.vlanId === undefined) {
      w.todo('the sub-interface has no VLAN in the design, so its lines are commented out', portLabel(p));
      live = false;
    }
    const isParent = p.role === 'physical' && parents.has(token.toLowerCase().replace(/ /g, ''));
    w.block(live, () => {
      w.line(`interface ${token}`);
      if (p.description && !(p.role === 'mgmt' && d.mgmtAddress)) w.line(`   description ${p.description.slice(0, d.descriptionMax).trim()}`);
      if (p.note) w.comment(p.note, '   ');
      const isPort = p.role === 'physical';
      writeIssues(w, p, isPort && m.kind === 'switch' && !isParent, '   ');

      if (p.role === 'sub' && p.vlanId !== undefined) w.line(`   ${d.encapsulation(p.vlanId)}`);
      const routed = p.address || isParent || m.kind === 'router' ? d.routed(p, m) : null;
      if (routed) w.line(`   ${routed}`);
      if (p.address) {
        if (isPort && p.l2 && m.kind === 'switch') w.todo('the port has both an address and VLANs; it is set up as a routed port', portLabel(p), '   ');
        addressLine(p, p.address);
        if (p.role === 'mgmt' && d.mgmtGateway && m.gateway) {
          w.line(`   ${d.mgmtGateway} ${m.gateway}`);
          gatewayDone = true;
        }
      } else if (isParent) {
        // Its sub-interfaces carry the addresses.
      } else if (isPort && m.kind === 'switch') {
        writeSwitchPort(w, p, d);
      } else {
        w.todo(noAddress(p), portLabel(p), '   ');
      }
      if (d.enable(p, m)) w.line('   no shutdown');
      w.line('   exit');
    });
    w.gap();
  }

  if (m.gateway && !gatewayDone) w.line(d.gateway(m.gateway));
  if (m.kind === 'switch' && m.layer3) w.todo('turn on "ip routing" if this switch should route between its networks');
  if (m.unlistedVlans) {
    w.todo(`trunks carry VLANs that are not in the design's VLAN list, so they are not created: ${m.unlistedVlans}`);
  }
  writeRest(w, m);
  return w;
}

function writeSwitchPort(w: ConfigWriter, p: ConfigPort, d: CliDialect): void {
  if (d.switched) w.line(`   ${d.switched}`);
  if (!p.l2) {
    w.todo('access VLAN or trunk is not set in the design', portLabel(p), '   ');
    return;
  }
  if (p.l2.mode === 'access') {
    for (const l of d.access(p.l2.vlan)) w.line(`   ${l}`);
    return;
  }
  for (const l of d.trunk(p.l2.native)) w.line(`   ${l}`);
  if (p.l2.allowed) listLines(p.l2.allowed).forEach((list, i) => w.line(`   ${d.allowed(list, i === 0)}`));
  else w.todo('the trunk lists no VLANs in the design; limit it to the ones it needs', portLabel(p), '   ');
}

/** The TODO for a port that should carry an address and doesn't. */
export function noAddress(p: ConfigPort): string {
  if (p.role !== 'physical') return 'the interface has no address in the design';
  const vlans = p.l2?.mode === 'access' ? `${p.l2.vlan}` : p.l2?.allowed ? formatRanges(p.l2.allowed.slice(0, 16)) : '';
  return vlans
    ? `the port carries VLAN ${vlans} but has no address; add a sub-interface or address for each`
    : 'the port has no address in the design';
}

/** What is known to be missing for the device as a whole. */
export function writeRest(w: ConfigWriter, m: DeviceConfigModel): void {
  if (m.unplacedManagement) {
    const { address, reason } = m.unplacedManagement;
    w.todo(`management IP ${address.ip}${address.prefix ? `/${address.prefix}` : ''} is not assigned: ${reason}`);
  }
  for (const i of m.issues) w.todo(i);
  writeUnused(w, m);
}
