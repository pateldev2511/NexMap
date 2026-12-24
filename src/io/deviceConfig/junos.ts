/** Juniper Junos, as `set` commands (the ELS style used by current EX and QFX switches). */
import type { ConfigPort, DeviceConfigModel } from './model';
import { safeHostname } from './sanitize';
import { formatRanges } from './vlanList';
import { noAddress, writeRest } from './cli';
import { ConfigWriter, PortNames, parentPorts, portLabel, vlanNames, writeHeader, writeIssues, type HeaderInfo } from './writer';

const PORT =
  /^(?:(?:fe|ge|mge|xe|et)-\d+\/\d+\/\d+(?::\d+)?|ae\d+|reth\d+|lo0|em\d+|fxp\d+|me\d+|vme)(?:\.\d+)?$/;

export function generateJunos(m: DeviceConfigModel, header: HeaderInfo): ConfigWriter {
  const w = new ConfigWriter('#');
  writeHeader(w, m, header);

  const hostname = safeHostname(m.device.name);
  if (hostname) w.line(`set system host-name ${hostname}`);
  else w.todo('the device has no usable name for a hostname');
  w.gap();

  const names = vlanNames(m, ['default', 'all'], (id) => `vlan${id}`);
  const vlanName = (id: number) => (id === 1 ? 'default' : (names.get(id) ?? `vlan${id}`));
  if (m.kind === 'switch') {
    for (const v of m.vlans) {
      if (v.id === 1) continue;
      if (!v.name) w.todo('the VLAN has no name in the design', `VLAN ${v.id}`);
      w.line(`set vlans ${vlanName(v.id)} vlan-id ${v.id}`);
    }
    w.gap();
  }

  const ports = new PortNames(w, (n) => PORT.test(n), 'Junos');
  const svis = new Set<number>();
  const tagged = new Set<string>();
  const parents = parentPorts(m);

  const address = (p: ConfigPort, base: string, unit: number) => {
    const a = p.address;
    if (!a) return;
    if (a.prefix === undefined) w.todo(`address ${a.ip} has no subnet mask in the design`, portLabel(p));
    else w.line(`set interfaces ${base} unit ${unit} family ${a.v6 ? 'inet6' : 'inet'} address ${a.ip}/${a.prefix}`);
  };

  for (const p of m.ports) {
    if (p.role === 'svi') {
      if (p.vlanId === undefined) w.todo('the VLAN interface has no valid VLAN number, so it is left out', portLabel(p));
      else if (svis.has(p.vlanId)) w.todo('another port has the same name, so it is left out', portLabel(p));
      else {
        svis.add(p.vlanId);
        if (p.note) w.comment(p.note);
        writeIssues(w, p, false);
        if (p.description) w.line(`set interfaces irb unit ${p.vlanId} description "${p.description}"`);
        if (!p.address) w.todo(noAddress(p), portLabel(p));
        address(p, 'irb', p.vlanId);
        w.line(`set vlans ${vlanName(p.vlanId)} l3-interface irb.${p.vlanId}`);
      }
      w.gap();
      continue;
    }

    const c = ports.claim(p);
    const [base = c.name] = c.name.split('.');
    const unit = p.role === 'sub' ? p.unit! : 0;
    let live = c.live;
    if (p.role === 'sub' && p.vlanId === undefined) {
      w.todo('the sub-interface has no VLAN in the design, so its lines are commented out', portLabel(p));
      live = false;
    }
    w.block(live, () => {
      const isPort = p.role === 'physical';
      const isParent = isPort && parents.has(base.toLowerCase());
      writeIssues(w, p, isPort && m.kind === 'switch' && !isParent);
      if (p.description) {
        w.line(`set interfaces ${base}${p.role === 'sub' ? ` unit ${unit}` : ''} description "${p.description.slice(0, 200).trim()}"`);
      }
      if (p.role === 'sub' && p.vlanId !== undefined) {
        if (!tagged.has(base)) w.line(`set interfaces ${base} vlan-tagging`);
        tagged.add(base);
        w.line(`set interfaces ${base} unit ${unit} vlan-id ${p.vlanId}`);
      }
      if (p.address) {
        if (isPort && p.l2 && m.kind === 'switch') w.todo('the port has both an address and VLANs; it is set up as a routed port', portLabel(p));
        address(p, base, unit);
      } else if (isParent) {
        // Its units carry the addresses.
      } else if (isPort && m.kind === 'switch') {
        const eth = `set interfaces ${base} unit 0 family ethernet-switching`;
        if (!p.l2) w.todo('access VLAN or trunk is not set in the design', portLabel(p));
        else if (p.l2.mode === 'access') {
          w.line(`${eth} interface-mode access`);
          w.line(`${eth} vlan members ${p.l2.vlan}`);
        } else {
          w.line(`${eth} interface-mode trunk`);
          if (p.l2.native !== undefined) w.line(`set interfaces ${base} native-vlan-id ${p.l2.native}`);
          if (p.l2.allowed) for (const r of p.l2.allowed) w.line(`${eth} vlan members ${formatRanges([r])}`);
          else w.todo('the trunk lists no VLANs in the design; limit it to the ones it needs', portLabel(p));
        }
      } else {
        w.todo(noAddress(p), portLabel(p));
      }
    });
    w.gap();
  }

  if (m.gateway) w.line(`set routing-options static route 0.0.0.0/0 next-hop ${m.gateway}`);
  if (m.unlistedVlans) {
    w.todo(`trunks carry VLANs that are not in the design's VLAN list, so they are not created: ${m.unlistedVlans}`);
  }
  writeRest(w, m);
  return w;
}
