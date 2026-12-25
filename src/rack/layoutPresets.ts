/** The ready-made layouts as gear for the library: each lands with its ports and parts, front and back. */
import { DEVICE_LAYOUTS, type DeviceLayout } from './deviceLayouts';
import type { RackDevicePreset } from './rackDevicePresets';

export const LAYOUT_GROUP = 'With ports on both sides';

const portsOf = (l: DeviceLayout) => l.parts.reduce((n, p) => n + (p.ports ?? []).reduce((m, g) => m + g.count, 0), 0);

export const LAYOUT_PRESETS: readonly RackDevicePreset[] = DEVICE_LAYOUTS.map((l) => ({
  key: `layout:${l.key}`,
  layout: l.key,
  label: l.label,
  name: l.name,
  type: l.type,
  span: l.span,
  ports: portsOf(l),
  portName: (i) => `p${i + 1}`,
  watts: l.watts,
  weightKg: l.weightKg,
  group: LAYOUT_GROUP,
}));
