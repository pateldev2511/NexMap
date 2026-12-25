/**
 * The guide's large reference tables, made from the same lists the app uses. Not part of the
 * app: `npm run docs:tables` writes them into docs/guide, and guide.test.tsx fails while a
 * page holds an old one.
 */
import { DEVICE_LAYOUTS } from '@/rack/deviceLayouts';
import { RACK_CATALOG } from '@/rack/rackCatalog';
import { RACK_DEVICE_PRESETS } from '@/rack/rackDevicePresets';
import { RACK_TEMPLATES } from '@/rack/rackTemplates';
import { RACK_PRESETS } from '@/rack/rackTypes';
import { SHEETS, TAPES } from '@/labels/labelStock';
import { DEVICE_FIELDS, LINK_FIELDS, SUBNET_FIELDS, VLAN_FIELDS } from '@/io/import/csvImport';
import { TYPE_ALIASES } from '@/lib/nextext';
import { defaultDeviceName } from '@/model/schema';
import { TEMPLATES } from '@/model/templates';
import type { DeviceType } from '@/model/types';
import { GROUPS } from '@/ui/LeftSidebar/libraryGroups';
import { SHORTCUTS } from '@/ui/dialogs/shortcuts';

export interface GuideTable {
  /** File in docs/guide. */
  page: string;
  /** The table is the first one under this heading. */
  heading: string;
  markdown: string;
}

/** What each device stands for. A new device type does not compile until it has a line here. */
const DEVICE_MEANING: Record<DeviceType, string> = {
  router: 'Joins networks and sends traffic between them',
  switch: 'Connects the devices of one network',
  firewall: 'Decides what may pass between networks',
  'access-point': 'Wi-Fi access point',
  'wireless-controller': 'Manages a group of access points',
  server: 'A physical server',
  storage: 'A storage array or SAN',
  'load-balancer': 'Load balancer: shares traffic between servers',
  'end-user': 'A desktop computer, or any other user device',
  printer: 'A network printer',
  iot: 'A sensor, thermostat, smart plug or similar',
  isp: 'Your internet provider: the way out of your network',
  cloud: 'Someone else’s network or a cloud service, drawn as one thing',
  vm: 'A virtual machine',
  container: 'A container or a container host',
  rack: 'A rack drawn as one box on the diagram. To plan its inside, use the Rack Designer',
  'patch-panel': 'A panel where cables end',
  ups: 'A battery that covers power cuts',
  camera: 'A network camera',
  laptop: 'A laptop',
  'ip-phone': 'A desk phone that uses the network',
  mobile: 'A phone or tablet',
  modem: 'The box that ends your provider’s line',
  nas: 'Shared disks on the network',
  vpc: 'A private network in a cloud',
  'cloud-subnet': 'One subnet inside that cloud network',
  'internet-gateway': 'The cloud network’s way to the internet',
  'nat-gateway': 'Lets private cloud machines reach out, but not be reached',
  'route-table': 'The routes of a cloud network',
  'security-group': 'A set of cloud firewall rules',
  'vpn-gateway': 'The end of a VPN tunnel',
  k8s: 'A Kubernetes cluster',
  'managed-db': 'A database run by a cloud provider',
  'object-storage': 'Cloud file storage, such as a bucket',
  generic: 'Anything that fits none of the others',
};

const cell = (text: string) => text.replace(/\|/g, '\\|').replace(/\n/g, ' ');
export function table(head: string[], rows: string[][]): string {
  return [head, head.map(() => '---'), ...rows].map((r) => `| ${r.map(cell).join(' | ')} |`).join('\n');
}
const code = (s: string) => `\`${s}\``;

function devices(): string {
  const words = (t: DeviceType) => Object.keys(TYPE_ALIASES).filter((w) => TYPE_ALIASES[w] === t);
  return table(
    ['Device', 'What it stands for', 'Words in NexText'],
    GROUPS.flatMap((g) =>
      g.types.map((t) => [`**${defaultDeviceName(t)}** (${g.name})`, DEVICE_MEANING[t], words(t).map(code).join(', ')]),
    ),
  );
}

const FIELD_NAME: Record<string, string> = {
  managementIp: 'Management IP',
  sourceInterface: 'Port at the source',
  targetInterface: 'Port at the target',
  linkType: 'Type (ethernet, fiber…)',
  vlan: 'VLANs carried',
  nativeVlan: 'Native VLAN',
  mode: 'Mode: `access` or `trunk`',
  lacp: 'Port-channel',
  circuitId: 'Circuit ID',
  cidr: 'Range',
  vlanId: 'VLAN number',
};
function columns(fields: { key: string; aliases: string[] }[]): string {
  return table(
    ['Fills in', 'Headings NexMap recognises'],
    fields.map((f) => [FIELD_NAME[f.key] ?? f.key.charAt(0).toUpperCase() + f.key.slice(1), f.aliases.map(code).join(', ')]),
  );
}

/** "Ctrl/Cmd + Shift + Z" as key caps, for both kinds of keyboard. */
function keyCaps(text: string): string {
  if (!/^(Ctrl|Alt|Space \+|[A-Z0-9]$|Tab|Enter|Esc|Delete)/.test(text)) return text;
  const caps = (s: string) =>
    s
      .split(/ \+ (?!$)| \/ /)
      .map((k) => (/^(drag|\(hold\))$/.test(k) ? k : `<kbd>${k}</kbd>`))
      .join(s.includes(' / ') && !s.includes(' + ') ? ' / ' : '+');
  if (text === 'Ctrl/Cmd + C / X') return '<kbd>Ctrl</kbd>+<kbd>C</kbd> / <kbd>X</kbd>';
  if (text === 'Ctrl/Cmd + +/-') return '<kbd>Ctrl</kbd>+<kbd>+</kbd> / <kbd>-</kbd>';
  if (text === 'Alt (hold)') return 'Hold <kbd>Alt</kbd>';
  return caps(text.replace('Ctrl/Cmd', 'Ctrl').replace('Alt/Option', 'Alt'));
}

const rackHeight = (p: (typeof RACK_DEVICE_PRESETS)[number]) =>
  p.mount === 'rail' ? `0U rail${p.fullHeight ? ', full height' : ''}` : `${p.span}U`;

export function guideTables(): GuideTable[] {
  return [
    { page: 'devices.md', heading: 'Every device', markdown: devices() },
    {
      page: 'templates.md',
      heading: 'Network examples',
      markdown: table(
        ['Example', 'What is in it'],
        TEMPLATES.filter((t) => t.category !== 'general').map((t) => [
          `**${t.name}** (${t.category === 'home' ? 'home' : 'business'})`,
          t.description,
        ]),
      ),
    },
    {
      page: 'templates.md',
      heading: 'Rack examples',
      markdown: table(['Example', 'What is in it'], RACK_TEMPLATES.map((t) => [`**${t.label}**`, t.hint])),
    },
    {
      page: 'rack-gear.md',
      heading: 'Rack types',
      markdown: table(
        ['Type', 'Meant for'],
        RACK_PRESETS.map((p) => [`**${p.label}**`, p.hint]),
      ),
    },
    {
      page: 'rack-gear.md',
      heading: 'Gear in the library',
      markdown: table(
        ['Gear', 'Group', 'Height', 'Ports', 'Power', 'Weight'],
        RACK_DEVICE_PRESETS.map((p) => [
          `**${p.label}**`,
          p.group,
          rackHeight(p),
          p.ports ? String(p.ports) : '–',
          p.watts ? `${p.watts} W` : '–',
          p.weightKg ? `${p.weightKg} kg` : '–',
        ]),
      ),
    },
    {
      page: 'ports.md',
      heading: 'Every ready-made layout',
      markdown: table(
        ['Layout', 'Height', 'Ports', 'Power supplies', 'What it is'],
        DEVICE_LAYOUTS.map((l) => [
          `**${l.label}**`,
          `${l.span}U`,
          String(l.parts.reduce((n, p) => n + (p.kind === 'supply' ? 0 : (p.ports ?? []).reduce((m, g) => m + g.count, 0)), 0)),
          String(l.parts.filter((p) => p.kind === 'supply').length || '–'),
          l.catalog ? `From the ${l.about}` : l.about,
        ]),
      ),
    },
    {
      page: 'rack-gear.md',
      heading: 'Known hardware models',
      markdown: table(
        ['Model', 'Height', 'Ports', 'Power', 'Weight', 'Depth'],
        RACK_CATALOG.map((m) => [
          `${m.vendor} ${m.model}`,
          `${m.span}U`,
          m.ports ? String(m.ports) : '–',
          m.outputW ? `${m.outputW} W output` : m.watts ? `${m.watts} W` : '–',
          `${m.weightKg} kg`,
          m.depthMm ? `${m.depthMm} mm` : '–',
        ]),
      ),
    },
    {
      page: 'labels.md',
      heading: 'Label stock',
      markdown: table(
        ['Stock', 'Size'],
        [
          ...SHEETS.map((s) => [`**${s.name}** (${s.page})`, s.note]),
          ...TAPES.map((t) => [`**${t.name}**`, 'Label printer tape, any length']),
        ],
      ),
    },
    { page: 'import-tables.md', heading: 'Columns for devices', markdown: columns(DEVICE_FIELDS) },
    { page: 'import-tables.md', heading: 'Columns for connections', markdown: columns(LINK_FIELDS) },
    { page: 'import-tables.md', heading: 'Columns for subnets', markdown: columns(SUBNET_FIELDS) },
    { page: 'import-tables.md', heading: 'Columns for VLANs', markdown: columns(VLAN_FIELDS) },
    {
      page: 'shortcuts.md',
      heading: 'The list in the app',
      markdown: table(
        ['Keys', 'What it does', 'Designer'],
        SHORTCUTS.flatMap((g) =>
          g.items.map(([k, what, only]) => [keyCaps(k), what, only ? { network: 'Network', rack: 'Rack' }[only] : 'Both']),
        ),
      ),
    },
  ];
}


const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** `text` with the first table under `heading` replaced. Throws when the heading isn't there. */
export function putTable(text: string, heading: string, markdown: string): string {
  const at = new RegExp(`^#{2,4} ${escape(heading)}$`, 'm').exec(text);
  if (!at) throw new Error(`there is no heading "${heading}"`);
  const from = at.index + at[0].length;
  const next = /^#{1,4} /m.exec(text.slice(from));
  const end = next ? from + next.index : text.length;
  const part = text.slice(from, end);
  const old = /(?:^\|.*\|\n?)+/m.exec(part);
  const filled = old
    ? part.slice(0, old.index) + markdown + '\n' + part.slice(old.index + old[0].length)
    : `${part.trimEnd()}\n\n${markdown}\n${next ? '\n' : ''}`;
  return text.slice(0, from) + filled + text.slice(end);
}
