/**
 * Bill of materials — roll up the fleet into a procurement-ready list: quantity by model,
 * with total power, weight, and (where prices exist) cost. Pure; CSV output reuses the
 * injection-guarded csvCell from the shared exporter.
 *
 * Grouping key is vendor+model+type so two "Dell R660" servers collapse into one line of
 * qty 2. Gear with no vendor/model groups by type ("server", "switch", …) so nothing is
 * dropped. Cost is optional: totalPriceUsd sums only priced devices and pricedCount tells
 * the UI how complete the costing is (never imply a total is complete when it isn't).
 */
import type { Device, DeviceType, RackCable } from '@/model/types';
import { cableFacts, cableWords } from '@/model/cableKind';
import { moduleName } from '@/model/modules';
import { PART_LABEL, portsOf } from '@/model/parts';
import { connector, type PortAt } from '@/model/portFit';
import { csvCell } from '@/io/export/csvExport';
import { defaultDeviceName } from '@/model/schema';

export interface BomLine {
  key: string;
  vendor: string;
  model: string;
  type: DeviceType;
  qty: number;
  /** Line total watts / weight (per-unit × qty, summed from actual device values). */
  watts: number;
  weightKg: number;
  /** Line total price, present only if every device in the line has a price. */
  priceUsd?: number;
}

export interface Bom {
  lines: BomLine[];
  totalDevices: number;
  totalWatts: number;
  totalWeightKg: number;
  /** Sum of priced devices only. */
  totalPriceUsd: number;
  /** How many devices carried a price (vs totalDevices) — surfaces costing completeness. */
  pricedCount: number;
}

function label(d: Device): { vendor: string; model: string; type: DeviceType; key: string } {
  const vendor = d.vendor?.trim() ?? '';
  const model = d.model?.trim() ?? '';
  const type = d.type;
  return { vendor, model, type, key: `${vendor}||${model}||${type}` };
}

export function buildBom(devices: Device[]): Bom {
  const byKey = new Map<string, BomLine>();
  let totalWatts = 0;
  let totalWeightKg = 0;
  let totalPriceUsd = 0;
  let pricedCount = 0;

  const unpriced = new Set<string>();
  for (const d of devices) {
    const { vendor, model, type, key } = label(d);
    const watts = d.watts ?? 0;
    const weightKg = d.weightKg ?? 0;
    totalWatts += watts;
    totalWeightKg += weightKg;
    if (d.priceUsd != null) {
      totalPriceUsd += d.priceUsd;
      pricedCount++;
    }

    let line = byKey.get(key);
    if (!line) {
      line = { key, vendor, model, type, qty: 0, watts: 0, weightKg: 0 };
      byKey.set(key, line);
    }
    line.qty += 1;
    line.watts += watts;
    line.weightKg += weightKg;
    // Any unpriced unit makes the line's price incomplete, wherever it is in the list.
    if (d.priceUsd == null) unpriced.add(key);
    line.priceUsd = unpriced.has(key) ? undefined : (line.priceUsd ?? 0) + d.priceUsd!;
  }

  const lines = [...byKey.values()].sort(
    (a, b) =>
      a.type.localeCompare(b.type) ||
      a.vendor.localeCompare(b.vendor) ||
      a.model.localeCompare(b.model),
  );

  return {
    lines,
    totalDevices: devices.length,
    totalWatts,
    totalWeightKg,
    totalPriceUsd,
    pricedCount,
  };
}

/** Human-friendly model name for a BOM line (falls back to the type's default name). */
export function bomLineName(line: BomLine): string {
  const vm = [line.vendor, line.model].filter(Boolean).join(' ');
  return vm || defaultDeviceName(line.type);
}

/** Something to order beside the devices: modules, cords, supplies. */
export interface BomExtra {
  qty: number;
  name: string;
  type: 'Module' | 'Cable' | 'Part';
}

/**
 * What goes with the devices: the modules in their cages, the cables by kind and length, and the
 * supplies and cards of devices that are composed of parts. A breakout cable counts once for its
 * four legs. Counted from the design; a cable of which nothing is known is listed as a cable.
 */
export function bomExtras(devices: readonly Device[], cables: readonly RackCable[]): BomExtra[] {
  const count = new Map<string, BomExtra>();
  const add = (type: BomExtra['type'], name: string) => {
    const key = `${type}|${name}`;
    const line = count.get(key);
    if (line) line.qty++;
    else count.set(key, { qty: 1, name, type });
  };
  const byId = new Map(devices.map((d) => [d.id, d]));
  for (const d of devices) {
    for (const i of d.interfaces ?? []) if (i.module?.trim()) add('Module', moduleName(i));
    for (const p of d.parts ?? []) {
      if (p.kind === 'supply') add('Part', `Power supply${p.watts ? `, ${p.watts} W` : ''}`);
      else if (p.kind === 'network-card' || p.kind === 'storage-adapter' || p.kind === 'line-card' || p.kind === 'uplinks') {
        const own = portsOf(d, p.id);
        const kinds = new Map<string, number>();
        for (const i of own) kinds.set(i.kind ?? 'port', (kinds.get(i.kind ?? 'port') ?? 0) + 1);
        add('Part', `${PART_LABEL[p.kind]}, ${[...kinds].map(([k, n]) => `${n} × ${k}`).join(' + ')}`);
      }
    }
  }
  const legs = new Set<string>();
  for (const c of cables) {
    const f = cableFacts(c, (id) => byId.get(id));
    if (f.family === 'breakout') {
      const wide = [[c.aEnd, f.a], [c.bEnd, f.b]].find(([, p]) => p && ['wide-cage', 'fibre'].includes(connector(p as PortAt).is))?.[0] as RackCable['aEnd'] | undefined;
      const key = wide && `${wide.deviceId}:${wide.ifaceId}`;
      if (key && legs.has(key)) continue;
      if (key) legs.add(key);
    }
    add('Cable', `${cableWords(f)}${c.lengthFt ? `, ${c.lengthFt} ft` : ''}`);
  }
  return [...count.values()].sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name, 'en', { numeric: true }));
}

/** RFC-4180 + injection-guarded CSV of the bill of materials. */
export function bomCsv(devices: Device[], cables: readonly RackCable[] = []): string {
  const bom = buildBom(devices);
  const headers = ['qty', 'vendor', 'model', 'type', 'watts', 'weight_kg', 'price_usd'];
  const lines = [headers.map(csvCell).join(',')];
  for (const l of bom.lines) {
    lines.push(
      [
        String(l.qty),
        l.vendor,
        l.model,
        defaultDeviceName(l.type),
        String(l.watts),
        String(l.weightKg),
        l.priceUsd != null ? l.priceUsd.toFixed(2) : '',
      ]
        .map(csvCell)
        .join(','),
    );
  }
  // Totals row.
  lines.push(
    [
      String(bom.totalDevices),
      'TOTAL',
      '',
      '',
      String(bom.totalWatts),
      String(bom.totalWeightKg),
      bom.pricedCount > 0 ? bom.totalPriceUsd.toFixed(2) : '',
    ]
      .map(csvCell)
      .join(','),
  );
  // What goes with them, after the total: it is counted by piece, and has no watts or price here.
  for (const x of bomExtras(devices, cables)) lines.push([String(x.qty), '', x.name, x.type, '', '', ''].map(csvCell).join(','));
  return lines.join('\r\n');
}
