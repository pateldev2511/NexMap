/**
 * What each Export handoff artifact covers, so its contents, its counts in the drawer and
 * its filename all agree. Pure; the drawer only downloads what these build.
 *
 * A rack scope is one installation: that rack's gear and power, and every cable
 * with an end in it — its local runs plus its cross-rack runs, listed from its side with
 * the far rack named. Runs wholly inside another rack stay out. The fleet scope is its own,
 * explicitly named export ("all-racks"); the fleet BOM is every device in the project
 * (unplaced gear still has to be bought), so it is named "project".
 */
import type { Device, Rack, RackCable, TextObject } from '@/model/types';
import {
  buildAreaTableSvg,
  buildConnectionsTableSvg,
  buildPowerCordsTableSvg,
  buildPowerStripsTableSvg,
  buildRackRowFacesSvg,
  buildRackSvg,
  cableScheduleRows,
  composeExport,
  powerCordRows,
  vstackSvg,
  type CableScheduleOptions,
  type ExportMode,
} from './buildRackSvg';
import { rackAreas, type AreaIndex, type RackArea } from './areas';

export type ExportScopeKind = 'rack' | 'area' | 'fleet';

export interface HandoffScope {
  kind: ExportScopeKind;
  /** Shown in the drawer and on the sheets: the rack's name, or "All 3 racks". */
  label: string;
  /** Filename stem: the rack's name, or "all-racks". */
  fileBase: string;
  /** The focused rack, for a rack scope. */
  rack?: Rack;
  racks: Rack[];
  /** The areas those racks are in, for a scope of more than one rack; empty when they have none. */
  areas: readonly RackArea[];
  /** Every rack of the project by area. */
  index: AreaIndex;
  /** Gear mounted in `racks`. */
  mounted: Device[];
  /** Cables with an end in `racks` (the fleet: every cable). */
  cables: RackCable[];
  /** How many of `cables` run between two racks. */
  crossRack: number;
  /** The bill of materials: the rack's gear, or every device in the project. */
  bom: { devices: Device[]; label: string; fileBase: string };
  /** Schedule options that name the far rack (and, for one rack, list its end first). */
  schedule: CableScheduleOptions;
}

/** Characters a download name can't carry on some OS. */
const safeName = (s: string) => s.replace(/[/\\:*?"<>|]+/g, '-').trim() || 'rack';

export function handoffScope(
  kind: ExportScopeKind,
  rack: Rack | undefined,
  racks: readonly Rack[],
  devices: readonly Device[],
  cables: readonly RackCable[],
  index: AreaIndex = rackAreas(racks, []),
  area?: RackArea,
): HandoffScope {
  const ordered = index.racks;
  const one = kind === 'rack' ? rack : undefined;
  const room = kind === 'area' ? area : undefined;
  const scoped = one ? [one] : room ? room.racks : ordered;
  const ids = new Set(scoped.map((r) => r.id));
  const rackOf = new Map(devices.map((d) => [d.id, d.rackId]));
  const inScope = (deviceId: string) => {
    const r = rackOf.get(deviceId);
    return r != null && ids.has(r);
  };
  const mounted = devices.filter((d) => d.rackId != null && ids.has(d.rackId));
  const scopedCables = one || room
    ? cables.filter((c) => inScope(c.aEnd.deviceId) || inScope(c.bEnd.deviceId))
    : [...cables];
  const crossRack = scopedCables.filter((c) => {
    const a = rackOf.get(c.aEnd.deviceId);
    const b = rackOf.get(c.bEnd.deviceId);
    return a != null && b != null && a !== b;
  }).length;
  const label = one?.name ?? room?.name ?? `All ${ordered.length} rack${ordered.length === 1 ? '' : 's'}`;
  const fileBase = one || room ? safeName(label) : 'all-racks';
  return {
    kind: one ? 'rack' : room ? 'area' : 'fleet',
    label,
    fileBase,
    ...(one ? { rack: one } : {}),
    racks: scoped,
    areas: one ? [] : room ? [room] : index.areas.filter((a) => a.racks.length > 0),
    index,
    mounted,
    cables: scopedCables,
    crossRack,
    bom: one || room ? { devices: mounted, label, fileBase } : { devices: [...devices], label: 'Whole project', fileBase: 'project' },
    schedule: { racks: ordered, areas: index, ...(one ? { homeRackId: one.id } : room ? { homeRackIds: ids } : {}) },
  };
}

export type HandoffArtifact = 'elevation' | 'install-packet' | 'cables' | 'power-cords' | 'power-strips' | 'bom';

/** The download name for one artifact, from the scope it actually covers. */
export function handoffFileName(h: HandoffScope, artifact: HandoffArtifact, ext: string): string {
  if (artifact === 'bom') return `${h.bom.fileBase}-bom.${ext}`;
  return artifact === 'elevation' ? `${h.fileBase}.${ext}` : `${h.fileBase}-${artifact}.${ext}`;
}

/** "3 cables (1 cross-rack)" — the drawer's per-artifact count. */
export function cableCountLabel(h: HandoffScope): string {
  const n = h.cables.length;
  return `${n} cable${n === 1 ? '' : 's'}${h.crossRack ? ` (${h.crossRack} cross-rack)` : ''}`;
}

export interface HandoffSvgOptions {
  mode: ExportMode;
  background: string;
  /** A one-rack scope drawn as the focused editor shows it: one face. */
  singleFace?: { side: 'front' | 'rear' };
  showRear: boolean;
  callouts: TextObject[];
}

/** The elevation, plus (per `mode`) the scope's connection, power-cord and power-strip tables. */
export function buildHandoffSvg(h: HandoffScope, devices: Device[], cables: RackCable[], opts: HandoffSvgOptions): string {
  const { background } = opts;
  const rackSvg = h.rack && opts.singleFace
    ? buildRackSvg(h.rack, devices, cables, { background, side: opts.singleFace.side, callouts: opts.callouts, index: h.index })
    : buildRackRowFacesSvg(h.racks, devices, cables, { showRear: opts.showRear, background, callouts: opts.callouts, index: h.index, areas: h.areas });
  if (opts.mode === 'diagram') return rackSvg;
  const connections = buildConnectionsTableSvg(cableScheduleRows(devices, h.cables, h.schedule), {
    background,
    title: `Connections · ${h.label} · ${cableCountLabel(h)}`,
  });
  // Each area's racks first: what stands where, and what it takes.
  const areas = h.areas.map((a) => buildAreaTableSvg(a, devices, { background, title: [a.name, a.within].filter(Boolean).join(' · ') }));
  const lead = [...areas, connections].reduce((top, next) => vstackSvg(top, next, background));
  // Racks with PDUs add where each power cord plugs in, under the connections.
  const cords = powerCordRows(h.racks, devices);
  let tableSvg = cords.length > 0
    ? vstackSvg(lead, buildPowerCordsTableSvg(cords, { background, title: `Power cords · ${h.label}` }), background)
    : lead;
  // …then each strip's rating and load, and what a feed failure takes down.
  const strips = buildPowerStripsTableSvg(h.racks, devices, { background, title: `Power strips · ${h.label}` });
  if (strips) tableSvg = vstackSvg(tableSvg, strips, background);
  return composeExport(rackSvg, tableSvg, opts.mode, background);
}

/** What to tell someone whose export didn't render: what failed, why, and what to try. */
export function exportFailureMessage(what: string, err: unknown, h: HandoffScope): string {
  // Trimmed: the reason sits inside parentheses mid-sentence.
  const why = err instanceof Error && err.message ? err.message.replace(/[.\s]+$/, '') : 'the browser gave no reason';
  const instead = h.kind !== 'rack' && h.racks.length > 1
    ? 'export one rack at a time — a very large sheet can pass the browser’s canvas limit'
    : 'export the CSV schedule instead';
  return `Couldn’t export ${what} (${why}). Nothing was downloaded — retry, or ${instead}.`;
}
