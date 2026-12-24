/**
 * Per-type accent colour and letter glyph. Devices are drawn as renders (see sprites.ts);
 * these stand in when a node is too small for one, and tint its halo.
 */
import type { DeviceType } from '@/model/types';

export interface DeviceVisual {
  glyph: string;
  accent: string;
}

const VISUALS: Record<DeviceType, DeviceVisual> = {
  router: { glyph: 'R', accent: '#2563eb' },
  switch: { glyph: 'SW', accent: '#0891b2' },
  firewall: { glyph: 'FW', accent: '#dc2626' },
  'access-point': { glyph: 'AP', accent: '#7c3aed' },
  'wireless-controller': { glyph: 'WLC', accent: '#6d28d9' },
  server: { glyph: 'SRV', accent: '#059669' },
  storage: { glyph: 'STG', accent: '#0d9488' },
  'load-balancer': { glyph: 'LB', accent: '#ca8a04' },
  'end-user': { glyph: 'PC', accent: '#64748b' },
  printer: { glyph: 'PRN', accent: '#78716c' },
  iot: { glyph: 'IoT', accent: '#65a30d' },
  isp: { glyph: 'ISP', accent: '#0369a1' },
  cloud: { glyph: 'CLD', accent: '#3b82f6' },
  vm: { glyph: 'VM', accent: '#16a34a' },
  container: { glyph: 'CT', accent: '#0ea5e9' },
  rack: { glyph: 'RK', accent: '#475569' },
  'patch-panel': { glyph: 'PP', accent: '#52525b' },
  ups: { glyph: 'UPS', accent: '#d97706' },
  camera: { glyph: 'CAM', accent: '#9333ea' },
  vpc: { glyph: 'VPC', accent: '#0ea5e9' },
  'cloud-subnet': { glyph: 'SUB', accent: '#38bdf8' },
  'internet-gateway': { glyph: 'IGW', accent: '#0284c7' },
  'nat-gateway': { glyph: 'NAT', accent: '#0369a1' },
  'route-table': { glyph: 'RT', accent: '#6366f1' },
  'security-group': { glyph: 'SG', accent: '#db2777' },
  'vpn-gateway': { glyph: 'VPN', accent: '#7c3aed' },
  k8s: { glyph: 'K8S', accent: '#326ce5' },
  'managed-db': { glyph: 'DB', accent: '#0891b2' },
  'object-storage': { glyph: 'OBJ', accent: '#0d9488' },
  generic: { glyph: 'ND', accent: '#6b7280' },
};

export function deviceVisual(type: DeviceType): DeviceVisual {
  return VISUALS[type] ?? VISUALS.generic;
}

/** Node level of detail by zoom: names go first, then the artwork gives way to a letter. */
export type NodeLod = 'full' | 'art' | 'glyph';
export const LODS: Record<NodeLod, { label: boolean; art: boolean }> = {
  full: { label: true, art: true },
  art: { label: false, art: true },
  glyph: { label: false, art: false },
};
export function nodeLod(scale: number): NodeLod {
  return scale >= 0.5 ? 'full' : scale >= 0.25 ? 'art' : 'glyph';
}
