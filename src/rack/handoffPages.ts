/**
 * The install packet as pages someone can work from: each rack's elevation on its own page,
 * then the cable, power-cord and power-strip tables at a readable size, with their heading
 * repeated on every page. Pure; `buildPagedPdf` draws what this returns.
 */
import { drawingArea, viewBoxOf, type PageSize, type PdfPage } from '@/io/export/pdf';
import type { Device, Rack, RackCable } from '@/model/types';
import { runsOut } from './areas';
import {
  buildAreaTableSvg,
  buildConnectionsTableSvg,
  buildPowerCordsTableSvg,
  buildPowerStripsTableSvg,
  buildRackRowSvg,
  buildRackSvg,
  cableScheduleRows,
  powerCordRows,
  vstackSvg,
} from './buildRackSvg';
import { showsRear } from './wall';
import type { HandoffScope, HandoffSvgOptions } from './rackExport';

/** `rows` in page-sized runs, from how tall the table really comes out. */
function chunk<T>(rows: readonly T[], draw: (part: T[]) => string, pageSize: PageSize): string[] {
  if (rows.length === 0) return [];
  const [none, one] = [viewBoxOf(draw([])), viewBoxOf(draw([rows[0]!]))];
  const area = drawingArea({ pageSize, orientation: 'landscape' });
  const room = area.h / (area.w / none.w) - none.h;
  const per = Math.max(1, Math.floor(room / Math.max(1, one.h - none.h)));
  return Array.from({ length: Math.ceil(rows.length / per) }, (_, i) => draw(rows.slice(i * per, (i + 1) * per)));
}

export function handoffPages(
  h: HandoffScope,
  devices: Device[],
  cables: RackCable[],
  opts: HandoffSvgOptions & { pageSize: PageSize },
): PdfPage[] {
  const { background } = opts;
  const pages: PdfPage[] = [];
  if (opts.mode !== 'table-only') {
    // A face to a page: at the rack you look at one side at a time, and it prints twice as large.
    const only = h.rack && opts.singleFace?.side;
    const faces = only ? [only] : opts.showRear ? (['front', 'rear'] as const) : (['front'] as const);
    const rackPages = (rack: Rack) => {
      for (const side of only ? faces : faces.filter((f) => f === 'front' || showsRear(rack, devices)))
        pages.push({
          title: faces.length > 1 || side === 'rear' ? `${rack.name}, ${side}` : rack.name,
          svg: buildRackSvg(rack, devices, cables, { background, side, callouts: opts.callouts, index: h.index }),
        });
    };
    // A section for each area: the room with all its racks and what they take, the runs that
    // leave it, then each rack close up.
    for (const area of h.areas) {
      const title = [area.name, area.within].filter(Boolean).join(', ');
      const room = buildRackRowSvg(area.racks, devices, cables, { background, side: 'front', ghostOpposite: !opts.showRear, showFullDepthBacks: opts.showRear, index: h.index, areas: [area], hideCableLabels: true });
      pages.push({
        title,
        svg: vstackSvg(room, buildAreaTableSvg(area, devices, { background }), background),
        orientation: area.racks.length > 1 ? 'landscape' : 'portrait',
      });
      const ids = new Set(area.racks.map((r) => r.id));
      const runs = [...new Set(runsOut(h.index, ids, devices, cables).map((r) => r.cable))];
      const rows = cableScheduleRows(devices, runs, { ...h.schedule, homeRackIds: ids });
      const parts = chunk(rows, (part) => buildConnectionsTableSvg(part, { background }), opts.pageSize);
      parts.forEach((svg, i) =>
        pages.push({ title: `${area.name}, cables to other rooms${parts.length > 1 ? `, part ${i + 1} of ${parts.length}` : ''}`, svg, orientation: 'landscape' }),
      );
      area.racks.forEach(rackPages);
    }
    if (h.areas.length === 0) h.racks.forEach(rackPages);
  }
  if (opts.mode === 'diagram') return pages;

  const table = (title: string, parts: string[]) =>
    parts.forEach((svg, i) =>
      pages.push({ title: parts.length > 1 ? `${title}, part ${i + 1} of ${parts.length}` : title, svg, orientation: 'landscape' }),
    );
  // Under the rack each cable starts in: cloned racks repeat their device names.
  const rackOf = new Map(devices.map((d) => [d.id, d.rackId]));
  const home = (c: RackCable) => h.rack?.id ?? h.racks.find((r) => r.id === rackOf.get(c.aEnd.deviceId) || r.id === rackOf.get(c.bEnd.deviceId))?.id;
  for (const rack of h.racks) {
    const mine = h.cables.filter((c) => home(c) === rack.id);
    if (mine.length === 0) continue;
    table(
      `Connections, ${rack.name}: ${mine.length} cable${mine.length === 1 ? '' : 's'}`,
      chunk(cableScheduleRows(devices, mine, { ...h.schedule, homeRackId: rack.id }), (rows) => buildConnectionsTableSvg(rows, { background }), opts.pageSize),
    );
  }
  table(
    `Power cords, ${h.label}`,
    chunk(powerCordRows(h.racks, devices), (rows) => buildPowerCordsTableSvg(rows, { background }), opts.pageSize),
  );
  const strips = buildPowerStripsTableSvg(h.racks, devices, { background });
  if (strips) table(`Power strips, ${h.label}`, [strips]);
  return pages;
}
