/**
 * Racks from a ready-made design or a size, and whole new projects made of them. Pure: the
 * store adds the racks to the open project, and New builds a project from the same code, so
 * the two can't differ.
 */
import { createDevice, createEmptyDocument, createInterface, createRack } from '@/model/schema';
import { DEFAULT_OUTLET_MEDIA, isPowerDevice } from '@/model/powerPorts';
import { PARKED } from '@/model/parked';
import type { Device, NexMapDocument, Rack } from '@/model/types';
import { catalogPorts } from './catalogPorts';
import { catalogById } from './rackCatalog';
import { presetByKey, presetSpan } from './rackDevicePresets';
import { cordsIntoPdu, isPdu, nextPduFeed } from './rackPower';
import type { RackTemplate } from './rackTemplates';
import { DEFAULT_RACK_PRESET, rackFieldsFromPreset, rackPresetById, type RackPreset } from './rackTypes';
import { planOntoDiagram } from './ontoDiagram';

/** A new, empty rack's name: the short part of its type, such as "42U". */
export const rackName = (preset: RackPreset): string => preset.label.split(' · ')[0] ?? 'Rack';

/** The racks and gear of a ready-made design, standing after `firstOrder` racks already there. */
export function templateRacks(
  template: RackTemplate,
  firstOrder: number,
  layerId: string,
): { racks: Rack[]; devices: Device[] } {
  const racks: Rack[] = [];
  const devices: Device[] = [];
  for (const tr of template.racks) {
    const preset = rackPresetById(tr.rackPresetId) ?? DEFAULT_RACK_PRESET;
    const rack = createRack(tr.name, preset.ruHeight, { ...rackFieldsFromPreset(preset), order: firstOrder + racks.length });
    racks.push(rack);
    for (const td of tr.devices) {
      const p = presetByKey(td.presetKey);
      if (!p) continue;
      const catalog = td.catalogId ? catalogById(td.catalogId) : undefined;
      const ports = Array.from({ length: p.ports }, (_, i) =>
        createInterface(p.portName(i), isPowerDevice(p.type) ? { kind: DEFAULT_OUTLET_MEDIA } : {}),
      );
      const interfaces = (catalog && catalogPorts(ports, catalog.id)) ?? ports;
      devices.push(
        createDevice(p.type, PARKED, PARKED, layerId, {
          ...(td.name ? { name: td.name } : {}),
          ...(catalog ? { vendor: catalog.vendor, model: catalog.model } : {}),
          interfaces,
          rackId: rack.id,
          ru: td.ru,
          // The model's real height: a 2U NAS isn't the 4U generic storage preset.
          ruSpan: catalog?.span ?? presetSpan(p, rack.ruHeight),
          mount: p.mount ?? 'rack',
          side: td.side ?? 'front',
          bay: td.bay ?? 'full',
          ...(isPdu({ type: p.type, mount: p.mount }) ? { powerFeed: nextPduFeed(rack.id, devices) } : {}),
          ...(tr.dualCorded && cordsIntoPdu({ type: p.type, mount: p.mount, name: td.name ?? '', rackAccessory: p.accessory }) ? { powerFeed: 'AB' as const } : {}),
          ...(td.feed && !isPdu({ type: p.type, mount: p.mount }) ? { powerFeed: td.feed } : {}),
          ...(p.accessory ? { rackAccessory: p.accessory } : {}),
          ...((catalog?.watts ?? p.watts) ? { watts: catalog?.watts ?? p.watts } : {}),
          ...((catalog?.weightKg ?? p.weightKg) ? { weightKg: catalog?.weightKg ?? p.weightKg } : {}),
          ...(catalog?.depthMm ? { depthMm: catalog.depthMm } : {}),
          ...(catalog?.outputW ? { ratedWatts: catalog.outputW } : {}),
        }),
      );
    }
  }
  return { racks, devices };
}

/**
 * A new project that starts with racks: a ready-made design, or one empty rack of a size.
 * With `diagram`, the network gear in it is drawn on the network diagram as well.
 */
export function buildRackProject(
  start: { template: RackTemplate } | { size: RackPreset },
  now: string,
  { diagram = false }: { diagram?: boolean } = {},
): NexMapDocument {
  const doc = createEmptyDocument(now);
  if ('size' in start) {
    doc.racks = [createRack(rackName(start.size), start.size.ruHeight, rackFieldsFromPreset(start.size))];
    return doc;
  }
  doc.project = { ...doc.project, name: start.template.label };
  const made = templateRacks(start.template, 0, doc.layers[0]!.id);
  doc.racks = made.racks;
  const to = new Map(diagram ? planOntoDiagram(made.devices, [], []).moves.map((m) => [m.id, m.to]) : []);
  doc.devices = made.devices.map((d) => ({ ...d, ...to.get(d.id) }));
  return doc;
}
