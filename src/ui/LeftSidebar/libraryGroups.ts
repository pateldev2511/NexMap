import type { DeviceType } from '@/model/types';

/** The object library's groups, in order. Apart from Library.tsx so the guide's tables can read them. */
interface Group {
  name: string;
  types: DeviceType[];
  defaultOpen?: boolean;
}

export const GROUPS: Group[] = [
  {
    name: 'Common',
    defaultOpen: true,
    types: [
      'router',
      'switch',
      'firewall',
      'access-point',
      'server',
      'cloud',
      'end-user',
      'generic',
    ],
  },
  { name: 'Network', types: ['wireless-controller', 'load-balancer', 'modem', 'isp'] },
  { name: 'Compute & Storage', types: ['vm', 'container', 'storage', 'nas'] },
  { name: 'Endpoints', types: ['laptop', 'mobile', 'ip-phone', 'printer', 'iot', 'camera'] },
  { name: 'Physical', types: ['rack', 'patch-panel', 'ups'] },
  {
    name: 'Cloud',
    types: [
      'vpc',
      'cloud-subnet',
      'internet-gateway',
      'nat-gateway',
      'route-table',
      'security-group',
      'vpn-gateway',
      'k8s',
      'managed-db',
      'object-storage',
    ],
  },
];

/** Other words people look for a device by. */
export const WORDS: Partial<Record<DeviceType, string>> = {
  router: 'gateway|rtr',
  switch: 'hub|lan',
  firewall: 'utm|security',
  'access-point': 'wifi|wi-fi|wireless|wlan|mesh',
  server: 'host|nuc',
  cloud: 'saas|internet',
  'end-user': 'desktop|computer|workstation|tv|console',
  generic: 'other|custom|thing|box',
  'wireless-controller': 'wifi|wi-fi|wlc|wlan',
  'load-balancer': 'proxy',
  modem: 'dsl|cable|fibre|fiber|ont|router',
  isp: 'internet|provider|wan',
  vm: 'virtual machine|hypervisor',
  container: 'docker',
  storage: 'san|disk|backup',
  nas: 'storage|disk|backup|file server|media',
  laptop: 'notebook|computer',
  mobile: 'smartphone|phone|iphone|android|tablet|ipad',
  'ip-phone': 'telephone|desk phone|voip|sip|handset',
  printer: 'scanner|copier',
  iot: 'sensor|smart home|thermostat|light',
  camera: 'cctv|video|webcam|doorbell',
  rack: 'cabinet',
  'patch-panel': 'patching',
  ups: 'battery|power|pdu',
};
