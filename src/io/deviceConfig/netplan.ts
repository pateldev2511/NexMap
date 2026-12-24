/** Netplan YAML for Linux servers. */
import { ipInCidr } from '@/lib/ipcidr';
import { BMC, type ConfigPort, type DeviceConfigModel } from './model';
import { safeHostname, safePortName } from './sanitize';
import { formatRanges } from './vlanList';
import { writeRest } from './cli';
import { ConfigWriter, PortNames, portLabel, writeHeader, writeIssues, type HeaderInfo } from './writer';

/** The kernel allows 15 characters. Lower case, as udev names ports. */
const LINUX_NAME = /^(?=.{2,15}$)(?:en|eth|em|ib|wl|lo|p\d+p|bond|br|team)[a-z0-9_-]*(?:\.\d+)?$/;

export function generateNetplan(m: DeviceConfigModel, header: HeaderInfo): ConfigWriter {
  const w = new ConfigWriter('#');
  writeHeader(w, m, header);
  const hostname = safeHostname(m.device.name);
  if (hostname) {
    w.comment('Netplan does not set the hostname. Run this once instead:');
    w.comment(`hostnamectl set-hostname ${hostname}`);
  } else w.todo('the device has no usable name for a hostname');
  w.gap();

  const bmc = m.ports.filter((p) => BMC.test(p.name));
  const nics = m.ports.filter((p) => !bmc.includes(p) && p.role !== 'sub');
  const subs = m.ports.filter((p) => p.role === 'sub');
  const accepts = (n: string) => LINUX_NAME.test(n);
  const names = new PortNames(w, accepts, 'Linux');
  const usable = nics.some((p) => accepts(safePortName(p.name)));

  let routed = false;
  const writePort = (p: ConfigPort, extra?: () => void) => {
    const { name, live } = names.claim(p);
    const a = p.address;
    const parent = p.parent ? safePortName(p.parent) : '';
    const parentLive = p.role !== 'sub' || nics.some((n) => safePortName(n.name) === parent && accepts(parent));
    if (!parentLive) w.todo('its parent port is not in the design, so its lines are commented out', portLabel(p));
    const tagKnown = p.role !== 'sub' || p.vlanId !== undefined;
    if (!tagKnown) w.todo('the sub-interface has no VLAN in the design, so its lines are commented out', portLabel(p));
    w.block(live && parentLive && tagKnown, () => {
      const hasAddress = a?.prefix !== undefined;
      w.line(`    "${name}":${hasAddress || extra ? '' : ' {}'}`);
      if (p.description) w.comment(p.description, '      ');
      writeIssues(w, p, false, '      ');
      if (p.l2?.mode === 'trunk') {
        w.todo(
          p.l2.allowed
            ? `the port is a trunk for VLANs ${formatRanges(p.l2.allowed.slice(0, 16))}; add the ones this server uses under "vlans"`
            : 'the port is a trunk; add the VLANs this server uses under "vlans"',
          portLabel(p),
          '      ',
        );
      }
      extra?.();
      if (!a) {
        w.todo('the port has no address in the design', portLabel(p), '      ');
        return;
      }
      if (!hasAddress) {
        w.todo(`address ${a.ip} has no subnet mask in the design`, portLabel(p), '      ');
        return;
      }
      w.line('      addresses:');
      w.line(`        - "${a.ip}/${a.prefix}"`);
      if (!routed && m.gateway && !a.v6 && ipInCidr(m.gateway, `${a.ip}/${a.prefix}`)) {
        w.line('      routes:');
        w.line('        - to: "0.0.0.0/0"');
        w.line(`          via: "${m.gateway}"`);
        // A commented-out block hasn't set the route.
        routed = live && parentLive && tagKnown;
      }
    });
  };

  w.line('network:');
  w.line('  version: 2');
  w.line(usable ? '  ethernets:' : '  ethernets: {}');
  if (nics.length === 0) w.todo('the design has no ports for this server', undefined, '    ');
  for (const p of nics) writePort(p);
  if (subs.length > 0) {
    const live = subs.some(
      (p) => p.vlanId !== undefined && accepts(safePortName(p.name)) && nics.some((n) => safePortName(n.name) === safePortName(p.parent)),
    );
    w.block(live, () => w.line('  vlans:'));
    for (const p of subs) {
      writePort(p, () => {
        w.line(`      id: ${p.vlanId ?? 'VLAN-ID'}`);
        w.line(`      link: "${safePortName(p.parent)}"`);
      });
    }
  }
  w.gap();
  if (m.gateway && !routed) w.todo(`default gateway ${m.gateway} is not set: no port above is in its subnet`);
  for (const p of bmc) w.comment(`${portLabel(p)} is the out-of-band controller; set its address there.`);
  if (m.ports.some((p) => p.address)) w.todo('the diagram does not record DNS servers');
  writeRest(w, m);
  return w;
}
