/**
 * Map a device type → the rack front-panel style to draw (schema v3). Shared by the
 * live SVG editor and the pure export renderer so a "switch" looks like a switch in
 * both. Parametric: the actual jack/bay counts come from the device's interfaces, not
 * from per-model artwork.
 */
import type { Device, DeviceType } from '@/model/types';

export type PanelKind =
  | 'switch' // jack rows + SFP cages
  | 'appliance' // router / LB / WLC: solid body, few ports, console + accent
  | 'patch' // dense keystone port grid
  | 'server' // drive-bay array
  | 'firewall' // copper body + few ports
  | 'blade' // vertical blade modules
  | 'ups' // battery module + status LCD + outlets
  | 'psu' // fan grilles + vents
  | 'cable-mgr' // horizontal slotted bar
  | 'blank'; // featureless 1U filler

export function panelKindFor(type: DeviceType): PanelKind {
  switch (type) {
    case 'switch':
      return 'switch';
    case 'router':
    case 'load-balancer':
    case 'access-point':
    case 'wireless-controller':
      return 'appliance';
    case 'patch-panel':
      return 'patch';
    case 'server':
    case 'storage':
    case 'vm':
    case 'container':
      return 'server';
    case 'firewall':
      return 'firewall';
    case 'ups':
      return 'ups';
    default:
      return 'blank';
  }
}

/**
 * Horizontal cable managers are stored as `generic` (there is no device type for them), so
 * the name is all there is to go on: the preset's label, or the usual "cm-01".
 */
export function isCableManager(d: Pick<Device, 'type' | 'name' | 'model' | 'interfaces'>): boolean {
  if (d.type !== 'generic' || d.interfaces?.length) return false;
  return /\bcm[-_ ]?\d|\bcable[- ](mgr|manage)/i.test(`${d.name} ${d.model ?? ''}`);
}
