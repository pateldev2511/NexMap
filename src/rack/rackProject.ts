/**
 * Racks from a ready-made design or a size, and whole new projects made of them. Pure: the
 * store adds the racks to the open project, and New builds a project from the same code, so
 * the two can't differ.
 */
import { createDevice, createEmptyDocument, createInterface, createLink, createLocation, createRack, createRackCable } from '@/model/schema';
import { DEFAULT_OUTLET_MEDIA, isPowerDevice } from '@/model/powerPorts';
import { PARKED } from '@/model/parked';
import type { Device, Interface, Location, NexMapDocument, Rack, RackCable } from '@/model/types';
import { rackAreas } from './areas';
import { estimateCableLengthFt } from './cableLength';
import { catalogPorts } from './catalogPorts';
import { catalogById } from './rackCatalog';
import { presetByKey, presetSpan } from './rackDevicePresets';
import { cordsIntoPdu, isPdu, nextPduFeed } from './rackPower';
import type { RackTemplate, TemplateRack } from './rackTemplates';
import { DEFAULT_RACK_PRESET, rackFieldsFromPreset, rackPresetById, type RackPreset } from './rackTypes';
import { planOntoDiagram } from './ontoDiagram';

/** A new, empty rack's name: the short part of its type, such as "42U". */
export const rackName = (preset: RackPreset): string => preset.label.split(' · ')[0] ?? 'Rack';

/** The panel's ports with a rear half joined to each, as Join front and rear ports makes them. */
const joined = (ports: readonly Interface[]): Interface[] => {
  const rears = ports.map((p) => createInterface(`${p.name}r`, { side: 'rear', throughTo: p.id, ...(p.kind ? { kind: p.kind } : {}) }));
  return [...ports.map((p, i) => ({ ...p, side: 'front' as const, throughTo: rears[i]!.id })), ...rears];
};

/** Metres of building between two panels, in the feet the file keeps. */
const feet = (metres: number): number => Math.round(metres * 3.28084);

/** The racks, gear, places and cables of a ready-made design, standing after `firstOrder` racks already there. */
export function templateRacks(
  template: RackTemplate,
  firstOrder: number,
  layerId: string,
): { racks: Rack[]; devices: Device[]; locations: Location[]; cables: RackCable[] } {
  const racks: Rack[] = [];
  const devices: Device[] = [];
  const locations: Location[] = [];
  /** The template's own places: those of the design may only be called the same. */
  const place = (area: NonNullable<TemplateRack['area']>): string | undefined => {
    let above: Location | undefined;
    for (const [name, kind] of area.path) {
      const parentId = above?.id;
      above = locations.find((l) => l.name === name && l.parentId === parentId);
      if (!above) locations.push((above = createLocation(name, kind, parentId ? { parentId } : {})));
    }
    const end = above;
    // Racks in a row: the note is about the room round it.
    while (above && above.kind !== 'room' && above.parentId) above = locations.find((l) => l.id === above!.parentId);
    if (above && area.note) above.notes = area.note;
    return end?.id;
  };
  for (const tr of template.racks) {
    const preset = rackPresetById(tr.rackPresetId) ?? DEFAULT_RACK_PRESET;
    const rack = createRack(tr.name, preset.ruHeight, {
      ...rackFieldsFromPreset(preset),
      order: firstOrder + racks.length,
      ...(tr.maxWeightKg ? { maxWeightKg: tr.maxWeightKg } : {}),
      ...(tr.area ? { locationId: place(tr.area) } : {}),
    });
    racks.push(rack);
    for (const td of tr.devices) {
      const p = presetByKey(td.presetKey);
      if (!p) continue;
      const catalog = td.catalogId ? catalogById(td.catalogId) : undefined;
      const ports = Array.from({ length: p.ports }, (_, i) =>
        createInterface(p.portName(i), isPowerDevice(p.type) ? { kind: DEFAULT_OUTLET_MEDIA } : {}),
      );
      const named = (catalog && catalogPorts(ports, catalog.id)) ?? ports;
      const interfaces = template.cables && p.type === 'patch-panel' ? joined(named) : named;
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
  const byName = new Map(devices.map((d) => [d.name, d]));
  const areas = rackAreas(racks, locations);
  const cables: RackCable[] = [];
  let [patches, ties] = [0, 0];
  for (const run of template.cables ?? []) {
    for (let i = 0; i < run.count; i++) {
      const ends = [run.from, run.to].map(([name, port]) => {
        const device = byName.get(name);
        const front = device?.interfaces?.[port - 1 + i];
        const ifaceId = run.metres === undefined ? front?.id : front?.throughTo;
        return device && ifaceId ? { device, end: { deviceId: device.id, ifaceId } } : undefined;
      });
      const [a, b] = ends;
      if (!a || !b) continue;
      const lengthFt = run.metres === undefined ? estimateCableLengthFt(a.device, b.device, areas) ?? undefined : feet(run.metres);
      const label = run.metres === undefined ? `P-${String(++patches).padStart(3, '0')}` : `T-${String(++ties).padStart(2, '0')}`;
      cables.push(createRackCable(a.end, b.end, run.color, { label, lengthFt }));
    }
  }
  return { racks, devices, locations, cables };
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
  doc.locations = made.locations;
  doc.rackCables = made.cables;
  const drawn = diagram ? planOntoDiagram(made.devices, [], made.cables) : { moves: [], links: [] };
  const to = new Map(drawn.moves.map((m) => [m.id, m.to]));
  doc.links = drawn.links.map((l) => ({ ...createLink(l.sourceId, l.targetId, doc.layers[0]!.id), ...l }));
  doc.devices = made.devices.map((d) => ({ ...d, ...to.get(d.id) }));
  return doc;
}
