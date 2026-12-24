/** Every device's config in one ZIP. */
import { strToU8, zipSync } from 'fflate';
import type { Device } from '@/model/types';
import {
  buildConfigContext,
  buildDeviceConfig,
  configFileName,
  defaultSyntax,
  isConfigurable,
  uniqueFileName,
  type ConfigSource,
  type ConfigSyntax,
} from './index';

/** Devices the ZIP covers: those with a fitting syntax, or one the user picked. */
export function zippableDevices(devices: readonly Device[], picked: ReadonlyMap<string, ConfigSyntax>): Device[] {
  return devices.filter((d) => isConfigurable(d) && (picked.has(d.id) || defaultSyntax(d).fit !== 'unsupported'));
}

const BATCH = 40;

/** Build the ZIP in small steps, handing the page back in between. Null when cancelled. */
export async function buildConfigsZip(
  src: ConfigSource,
  picked: ReadonlyMap<string, ConfigSyntax>,
  opts: { onProgress?: (done: number, total: number) => void; cancelled?: () => boolean } = {},
): Promise<Uint8Array<ArrayBuffer> | null> {
  const ctx = buildConfigContext(src);
  const devices = zippableDevices(src.devices, picked);
  const files: Record<string, Uint8Array> = {};
  const used = new Set<string>();
  for (let i = 0; i < devices.length; i++) {
    if (i > 0 && i % BATCH === 0) {
      opts.onProgress?.(i, devices.length);
      await new Promise((r) => setTimeout(r, 0));
      if (opts.cancelled?.()) return null;
    }
    const device = devices[i]!;
    const config = buildDeviceConfig(ctx, device, picked.get(device.id));
    files[uniqueFileName(configFileName(device, config.syntax), used)] = strToU8(config.text);
  }
  return new Uint8Array(zipSync(files, { level: 6 }));
}
