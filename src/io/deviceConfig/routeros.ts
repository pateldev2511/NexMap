/** MikroTik RouterOS 7: one bridge with VLAN filtering, written as a script to review. */
import type { ConfigPort, DeviceConfigModel } from './model';
import { safeHostname, safePortName } from './sanitize';
import { formatRanges, inRanges, type VlanRange } from './vlanList';
import { writeRest } from './cli';
import { ConfigWriter, PortNames, parentPorts, portLabel, vlanNames, writeHeader, writeIssues, type HeaderInfo } from './writer';

/** Physical ports, which RouterOS knows by their factory name. */
const ETHERNET = /^(?:ether|combo|sfp|sfp-sfpplus|sfpplus|sfp28|sfp56|qsfp|qsfpplus|qsfp28|qsfp56)[-\d]*\d$/;
const PORT = (name: string) => /^lo$/.test(name) || (ETHERNET.test(name.split('.')[0] ?? '') && /^[a-z0-9-]+(?:\.\d+)?$/.test(name));

const BRIDGE = 'bridge1';

interface Member {
  port: string;
  tagged: readonly VlanRange[];
  untagged: readonly VlanRange[];
}

/**
 * RouterOS lists ports per VLAN, not VLANs per port. Cut the id space wherever any
 * port's membership changes, so a range stays one line however wide it is.
 */
export function bridgeVlans(members: readonly Member[]): { ids: VlanRange; tagged: string[]; untagged: string[] }[] {
  const cuts = new Set<number>();
  for (const m of members) {
    for (const [lo, hi] of [...m.tagged, ...m.untagged]) {
      cuts.add(lo);
      cuts.add(hi + 1);
    }
  }
  const edges = [...cuts].sort((a, b) => a - b);
  const out: { ids: VlanRange; tagged: string[]; untagged: string[] }[] = [];
  for (let i = 0; i + 1 < edges.length; i++) {
    const lo = edges[i]!;
    const untagged = members.filter((m) => inRanges(m.untagged, lo)).map((m) => m.port);
    const tagged = members.filter((m) => inRanges(m.tagged, lo) && !inRanges(m.untagged, lo)).map((m) => m.port);
    if (tagged.length || untagged.length) out.push({ ids: [lo, edges[i + 1]! - 1], tagged, untagged });
  }
  return out;
}

export function generateRouterOs(m: DeviceConfigModel, header: HeaderInfo): ConfigWriter {
  const w = new ConfigWriter('#');
  writeHeader(w, m, header);

  const hostname = safeHostname(m.device.name);
  if (hostname) w.line(`/system identity set name="${hostname}"`);
  else w.todo('the device has no usable name for an identity');
  w.gap();

  const names = vlanNames(m, [], () => '');
  const ports = new PortNames(w, PORT, 'RouterOS');
  const svis = m.ports.filter((p) => p.role === 'svi');
  const parents = parentPorts(m);
  // A port in the bridge can't carry VLAN interfaces of its own.
  const isParent = (p: ConfigPort) => parents.has(safePortName(p.name).toLowerCase());
  const isBridged = (p: ConfigPort) => p.role === 'physical' && !p.address && !!p.l2 && !isParent(p);
  const bridged = m.ports.some(isBridged) || svis.some((p) => p.vlanId !== undefined);
  if (bridged) {
    w.comment('VLAN filtering stays off until the end, so a mistake does not lock you out.');
    w.line(`/interface bridge add name=${BRIDGE} vlan-filtering=no`);
    w.gap();
  }

  const members: Member[] = [];
  const addresses: { p: ConfigPort; iface: string; live: boolean }[] = [];
  for (const p of m.ports) {
    if (p.role === 'svi') continue;
    const c = ports.claim(p);
    let live = c.live;
    if (p.role === 'sub' && p.vlanId === undefined) {
      w.todo('the sub-interface has no VLAN in the design, so its lines are commented out', portLabel(p));
      live = false;
    }
    w.block(live, () => {
      writeIssues(w, p, true);
      const comment = p.description ? ` comment="${p.description.slice(0, 200).trim()}"` : '';
      if (p.role === 'sub') {
        w.line(`/interface vlan add name=${c.name} interface=${c.name.split('.')[0]} vlan-id=${p.vlanId ?? 'VLAN-ID'}${comment}`);
      } else if (comment) {
        w.line(`/interface ethernet set [ find default-name=${c.name} ]${comment}`);
      }
      if (isBridged(p) && p.l2) {
        const l2 = p.l2;
        const untagged = l2.mode === 'access' ? l2.vlan : l2.native;
        const pvid = untagged !== undefined ? ` pvid=${untagged}` : '';
        const frames =
          l2.mode === 'access'
            ? ' frame-types=admit-only-untagged-and-priority-tagged'
            : untagged === undefined
              ? ' frame-types=admit-only-vlan-tagged'
              : '';
        w.line(`/interface bridge port add bridge=${BRIDGE} interface=${c.name}${pvid}${frames}`);
        if (l2.mode === 'trunk' && !l2.allowed) w.todo('the trunk lists no VLANs in the design', portLabel(p));
        if (live) {
          members.push({
            port: c.name,
            tagged: (l2.mode === 'trunk' && l2.allowed) || [],
            untagged: untagged !== undefined ? [[untagged, untagged]] : [],
          });
        }
      } else if (p.role === 'physical' && !p.address && !p.l2 && p.linked && !isParent(p)) {
        w.todo('access VLAN, trunk or address is not set in the design', portLabel(p));
      } else if (p.address && p.l2) {
        w.todo('the port has both an address and VLANs; it is set up as a routed port', portLabel(p));
      }
    });
    if (p.address) addresses.push({ p, iface: c.name, live });
    w.gap();
  }

  const seen = new Set<number>();
  for (const p of svis) {
    if (p.vlanId === undefined) {
      w.todo('the VLAN interface has no valid VLAN number, so it is left out', portLabel(p));
    } else if (seen.has(p.vlanId)) {
      w.todo('another port has the same name, so it is left out', portLabel(p));
    } else {
      seen.add(p.vlanId);
      if (p.note) w.comment(p.note);
      writeIssues(w, p, false);
      w.line(`/interface vlan add name=vlan${p.vlanId} interface=${BRIDGE} vlan-id=${p.vlanId}`);
      members.push({ port: BRIDGE, tagged: [[p.vlanId, p.vlanId]], untagged: [] });
      if (p.address) addresses.push({ p, iface: `vlan${p.vlanId}`, live: true });
      else w.todo('the interface has no address in the design', portLabel(p));
    }
  }
  w.gap();

  for (const v of bridgeVlans(members)) {
    const name = v.ids[0] === v.ids[1] ? names.get(v.ids[0]) : undefined;
    const list = (key: string, on: string[]) => (on.length ? ` ${key}=${on.join(',')}` : '');
    w.line(
      `/interface bridge vlan add bridge=${BRIDGE} vlan-ids=${formatRanges([v.ids])}` +
        `${list('tagged', v.tagged)}${list('untagged', v.untagged)}${name ? ` comment="${name}"` : ''}`,
    );
  }
  w.gap();

  for (const { p, iface, live } of addresses) {
    const a = p.address!;
    w.block(live, () => {
      if (a.prefix === undefined) w.todo(`address ${a.ip} has no subnet mask in the design`, portLabel(p));
      else w.line(`/${a.v6 ? 'ipv6' : 'ip'} address add address=${a.ip}/${a.prefix} interface=${iface}`);
    });
  }
  if (m.gateway) w.line(`/ip route add dst-address=0.0.0.0/0 gateway=${m.gateway}`);
  if (bridged) {
    w.gap();
    w.todo('VLAN filtering is off, so VLANs are not separated yet; check the VLANs above, then turn it on');
    w.comment(`/interface bridge set ${BRIDGE} vlan-filtering=yes`);
  }
  writeRest(w, m);
  return w;
}
