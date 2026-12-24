import type { Device } from '@/model/types';

/** How a device treats its ports: switched, routed, or an end host's. */
export type DeviceKind = 'switch' | 'router' | 'host';

export function kindOf(type: Device['type']): DeviceKind {
  if (type === 'server' || type === 'vm') return 'host';
  if (type === 'switch' || type === 'access-point' || type === 'wireless-controller') return 'switch';
  return 'router';
}
