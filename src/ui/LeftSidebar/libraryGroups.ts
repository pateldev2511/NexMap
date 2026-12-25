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
