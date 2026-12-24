import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { DeviceType } from '@/model/types';
import manifest from '@/assets/devices/sprites.json';
import { deviceVisual } from './deviceVisuals';
import { placeDevice, placeSprite, spriteUrl } from './sprites';

// Written out as a Record so that adding a DeviceType fails to compile here until someone
// renders it: a type without artwork would otherwise ship as the generic box.
const ALL: Record<DeviceType, true> = {
  router: true, switch: true, firewall: true, 'access-point': true, 'wireless-controller': true,
  server: true, storage: true, 'load-balancer': true, 'end-user': true, printer: true, iot: true,
  isp: true, cloud: true, vm: true, container: true, rack: true, 'patch-panel': true, ups: true,
  camera: true, vpc: true, 'cloud-subnet': true, 'internet-gateway': true, 'nat-gateway': true,
  'route-table': true, 'security-group': true, 'vpn-gateway': true, k8s: true, 'managed-db': true,
  'object-storage': true, laptop: true, 'ip-phone': true, mobile: true, modem: true, nas: true, generic: true,
};
const TYPES = Object.keys(ALL) as DeviceType[];

describe('device artwork', () => {
  it.each(TYPES)('%s has a render and geometry for both views', (type) => {
    expect(deviceVisual(type).glyph).toBeTruthy();
    for (const view of ['hero', 'iso'] as const) {
      expect(existsSync(`src/assets/devices/${type}.${view}.webp`)).toBe(true);
      expect(spriteUrl(type, view)).toContain(`${type}.${view}`);
      const m = (manifest as Record<string, Record<string, { left: number; right: number }>>)[type]![view]!;
      expect(m.right).toBeGreaterThan(m.left);
    }
  });

  it('fits every shape inside the space given, touching one edge', () => {
    for (const type of TYPES) {
      const { box } = placeSprite(type, 'hero', 100, 100, 80, 60);
      expect(box.w).toBeLessThanOrEqual(80.01);
      expect(box.h).toBeLessThanOrEqual(60.01);
      expect(Math.max(box.w / 80, box.h / 60)).toBeCloseTo(1, 2);
      expect(box.x + box.w / 2).toBeCloseTo(100, 2); // centred on the device
    }
  });

  it('falls back to the generic device for a type this version does not know', () => {
    expect(spriteUrl('hologram' as DeviceType, 'hero')).toBe(spriteUrl('generic', 'hero'));
  });

  it('honours the per-device icon scale', () => {
    const d = { type: 'switch' as const, width: 56, height: 40 };
    const one = placeDevice(d, 'hero', 0, 0).box.w;
    expect(placeDevice({ ...d, iconScale: 2 }, 'hero', 0, 0).box.w).toBeCloseTo(one * 2, 3);
  });
});
