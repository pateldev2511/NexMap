/**
 * The install packet as pages someone can work from: each rack's elevation on its own page,
 * then the cable, power-cord and power-strip tables at a readable size, with their heading
 * repeated on every page. Pure; `buildPagedPdf` draws what this returns.
 */
import { drawingArea, viewBoxOf, type PageSize, type PdfPage } from '@/io/export/pdf';
import type { Device, RackCable } from '@/model/types';
import {
  buildConnectionsTableSvg,
  buildPowerCordsTableSvg,
  buildPowerStripsTableSvg,
  buildRackSvg,
  cableScheduleRows,
  powerCordRows,
} from './buildRackSvg';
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
    for (const rack of h.racks)
      for (const side of faces)
        pages.push({
          title: faces.length > 1 || side === 'rear' ? `${rack.name}, ${side}` : rack.name,
          svg: buildRackSvg(rack, devices, cables, { background, side, callouts: opts.callouts }),
        });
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
