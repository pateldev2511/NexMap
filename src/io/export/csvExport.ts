/**
 * CSV export for inventory + links (spec Export). Pure string output, unit-tested.
 *
 * Security (DA-S2): every cell is guarded against CSV/formula injection — a value
 * beginning with = + - @ (or tab/CR) is prefixed with a single quote so opening the
 * export in Excel/Sheets can't execute it. Cells with commas/quotes/newlines are
 * RFC-4180 quoted.
 */
import { csvInert } from '@/lib/csv';
import { defaultDeviceName } from '@/model/schema';
import { moduleName } from '@/model/modules';
import type { Device, Link } from '@/model/types';
import { buildRulesReport, type RulesReportInput } from './rulesReport';

export function csvCell(value: string | undefined | null): string {
  let v = csvInert(value);
  if (/[",\n\r]/.test(v)) v = `"${v.replace(/"/g, '""')}"`;
  return v;
}

function toCsv(headers: string[], rows: string[][]): string {
  const lines = [headers.map(csvCell).join(',')];
  for (const row of rows) lines.push(row.map(csvCell).join(','));
  return lines.join('\r\n');
}

export function exportInventoryCsv(devices: Device[]): string {
  const headers = [
    'name',
    'type',
    'vendor',
    'model',
    'role',
    'location',
    'management_ip',
    'notes',
  ];
  const rows = devices.map((d) => [
    d.name,
    defaultDeviceName(d.type),
    d.vendor ?? '',
    d.model ?? '',
    d.role ?? '',
    d.location ?? '',
    // Verbatim, prefix included ("10.0.0.1/24"): the inventory CSV round-trips back
    // through Import, so stripping it here would silently lose the entered subnet.
    d.managementIp ?? '',
    d.notes ?? '',
  ]);
  return toCsv(headers, rows);
}

export function exportLinksCsv(links: Link[], devices: Device[]): string {
  const name = new Map(devices.map((d) => [d.id, d.name]));
  const headers = [
    'name',
    'source',
    'source_interface',
    'target',
    'target_interface',
    'type',
    'bandwidth',
    'vlan',
    'native_vlan',
    'mode',
    'lacp',
    'circuit_id',
  ];
  // What the two ports are, for a design that says so. At the end, so that older sheets still line up.
  const ports = new Map(devices.flatMap((d) => (d.interfaces ?? []).map((i) => [`${d.id}:${i.id}`, i] as const)));
  const socket = (device: string, iface: string | undefined) => {
    const i = iface ? ports.get(`${device}:${iface}`) : undefined;
    return i ? [i.kind, moduleName(i)].filter(Boolean).join(' with ') : '';
  };
  const said = links.some((l) => socket(l.sourceId, l.sourceIfaceId) || socket(l.targetId, l.targetIfaceId));
  if (said) headers.push('source_connector', 'target_connector');
  const rows = links.map((l) => [
    l.name ?? '',
    name.get(l.sourceId) ?? '',
    l.sourceInterface ?? '',
    name.get(l.targetId) ?? '',
    l.targetInterface ?? '',
    l.linkType ?? '',
    l.bandwidth ?? '',
    l.vlan ?? '',
    l.nativeVlan ?? '',
    l.mode ?? '',
    l.lacp ?? '',
    l.circuitId ?? '',
    ...(said ? [socket(l.sourceId, l.sourceIfaceId), socket(l.targetId, l.targetIfaceId)] : []),
  ]);
  return toCsv(headers, rows);
}

/** What the rules report reads: the WHOLE design plus its declared rules. */
export type { RulesReportInput } from './rulesReport';

/**
 * The declared rules as an audit trail: one row per rule that's met, one row per
 * offender of a broken rule (with the same reason the Rules panel shows). See
 * rulesReport.ts for why it's always the whole design.
 */
export function exportRulesCsv(input: RulesReportInput): string {
  const rows: string[][] = [];
  for (const e of buildRulesReport(input)) {
    if (e.status === 'not checked') rows.push([e.label, e.kind, e.status, '', 'rule from a newer NexMap']);
    else if (e.offenders.length === 0) rows.push([e.label, e.kind, e.status, '', e.detail ?? '']);
    else {
      for (const o of e.offenders) rows.push([e.label, e.kind, e.status, o.name, o.reason]);
      if (e.hidden) rows.push([e.label, e.kind, e.status, '', e.detail ?? '']);
    }
  }
  return toCsv(['rule', 'kind', 'status', 'object', 'reason'], rows);
}
