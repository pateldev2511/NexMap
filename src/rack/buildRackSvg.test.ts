import { describe, it, expect } from 'vitest';
import {
  buildRackSvg,
  buildRackRowSvg,
  buildRackRowFacesSvg,
  buildConnectionsTableSvg,
  buildPowerCordsTableSvg,
  buildPowerStripsTableSvg,
  powerCordRows,
  vstackSvg,
  composeExport,
  cableScheduleRows,
  cableScheduleCsv,
} from './buildRackSvg';
import type { Device, Location, Rack, RackCable } from '@/model/types';

const rack: Rack = { id: 'r1', name: 'MDF "Main"', ruHeight: 42 };

const sw: Device = {
  id: 'sw', kind: 'device', type: 'switch', name: 'core-sw', x: 0, y: 0, width: 56, height: 40, layerId: 'L',
  rackId: 'r1', ru: 40, ruSpan: 1, mount: 'rack', side: 'front', bay: 'full',
  interfaces: [{ id: 'p1', name: 'Gi1/0/1' }, { id: 'p2', name: 'Gi1/0/2' }],
};
const srv: Device = {
  id: 'srv', kind: 'device', type: 'server', name: 'esxi-01', x: 0, y: 0, width: 56, height: 40, layerId: 'L',
  rackId: 'r1', ru: 36, ruSpan: 2, mount: 'rack', side: 'front', bay: 'full',
  interfaces: [{ id: 'nic0', name: 'vmnic0' }],
};
const cable: RackCable = {
  id: 'c1', aEnd: { deviceId: 'sw', ifaceId: 'p1' }, bEnd: { deviceId: 'srv', ifaceId: 'nic0' }, color: '#22d3ee', label: 'uplink',
};

describe('buildRackSvg — names', () => {
  const title = (svg: string) => /<text data-rack-title="1"[^>]*fill="([^"]*)"[^>]*>([^<]*)</.exec(svg)!;
  it('names the rack above the cabinet, in ink that reads on the background', () => {
    const light = buildRackSvg(rack, [], [], { background: '#ffffff' });
    const dark = buildRackSvg(rack, [], [], { background: '#0c1015', side: 'rear' });
    expect(title(light)[2]).toBe('MDF &quot;Main&quot; · 42U · front');
    expect(title(dark)[2]).toContain('rear');
    expect(title(dark)[1]).not.toBe(title(light)[1]);
    // The cabinet is drawn below the title, not over it.
    expect(light.indexOf('data-rack-title')).toBeLessThan(light.indexOf('url(#rkRackFrame)', light.indexOf('</defs>')));
  });

  it('a 1U front leads with the hostname, then the model', () => {
    const d: Device = { ...sw, ruSpan: 1, vendor: 'Cisco', model: 'C9300-48P' };
    const labels = [...buildRackSvg(rack, [d], []).matchAll(/data-facelabel="1"[^>]*>([^<]*)</g)].map((m) => m[1]);
    expect(labels).toEqual(['core-sw', 'C9300-48P']);
  });
});

describe('buildRackSvg — hide faceplate names', () => {
  it('drops device name labels from the elevation export when the rack opts in', () => {
    const shown = buildRackSvg(rack, [sw, srv], [], { background: '#fff' });
    expect(shown).toContain('data-facelabel');
    const hidden = buildRackSvg(
      { ...rack, hideFaceplateText: true },
      [sw, srv],
      [],
      { background: '#fff' },
    );
    expect(hidden).not.toContain('data-facelabel');
    expect(hidden).not.toContain('esxi-01'); // the server name is gone
    expect(hidden).toContain('url(#rkLedG)'); // faceplate art still renders
  });
});

describe('buildRackSvg — rack-scoped callouts', () => {
  const callout = {
    id: 'c1', kind: 'text' as const, x: 700, y: 20, width: 220, height: 40, layerId: 'L',
    rackScope: 'r1', blocks: [{ kind: 'heading' as const, spans: [{ text: 'core-sw' }] }],
    anchor: { type: 'device' as const, id: 'sw' },
    leader: { color: '#ef4444', dash: 'dotted' as const, width: 2 },
  };

  it('draws the callout box + a leader to its device, and grows the export width', () => {
    const base = buildRackSvg(rack, [sw, srv], [], { background: '#fff' });
    const withCallout = buildRackSvg(rack, [sw, srv], [], { background: '#fff', callouts: [callout] });
    expect(withCallout).toContain('data-callout-id="c1"');
    expect(withCallout).toContain('data-leader-for="c1"');
    expect(withCallout).toContain('core-sw');
    // The callout column (x≈700 + 220) pushes the export wider than the bare cabinet.
    const w = (s: string) => Number(s.match(/width="(\d+)"/)![1]);
    expect(w(withCallout)).toBeGreaterThan(w(base));
  });

  it('renders no callout for a rackScope that is not this rack', () => {
    const other = { ...callout, id: 'c2', rackScope: 'other' };
    const svg = buildRackSvg(rack, [sw, srv], [], { background: '#fff', callouts: [other] });
    expect(svg).not.toContain('data-callout-id');
  });
});

describe('buildRackSvg — hideCableLabels', () => {
  it('omits per-cable labels on the elevation when asked (they live in the schedule)', () => {
    const shown = buildRackSvg(rack, [sw, srv], [cable], { background: '#fff' });
    expect(shown).toContain('uplink'); // cable.label rendered on the elevation
    const hidden = buildRackSvg(rack, [sw, srv], [cable], { background: '#fff', hideCableLabels: true });
    expect(hidden).not.toContain('uplink'); // suppressed
  });
});

describe('buildRackSvg — export-safe markup', () => {
  const svg = buildRackSvg(rack, [sw, srv], [cable], { background: '#ffffff' });

  it('is a well-formed svg with integer width/height (raster.ts regex reads them)', () => {
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg.endsWith('</svg>')).toBe(true);
    const m = svg.match(/width="(\d+)" height="(\d+)"/);
    expect(m).toBeTruthy();
    expect(Number.isInteger(Number(m![1]))).toBe(true);
  });

  it('uses ZERO CSS variables (the A2 blank-export trap) — only literal colors', () => {
    expect(svg).not.toContain('var(');
    expect(svg).not.toContain('currentColor');
    expect(svg).not.toContain('<foreignObject');
    expect(svg).toContain('#22d3ee'); // the cable color, literal
  });

  it('escapes user strings (rack name has a quote)', () => {
    expect(svg).toContain('MDF &quot;Main&quot; · 42U');
    expect(svg).not.toContain('MDF "Main" · 42U'); // raw quotes would break the attr/markup
  });

  it('draws the device name, jacks, and a color-coded cable line', () => {
    expect(svg).toContain('core-sw');
    expect(svg).toContain('esxi-01');
    expect(svg).toMatch(/<rect[^>]*rx="1.5"/); // jack
    expect(svg).toContain('<path'); // curved, haloed cable
  });

  it('renders an empty rack as a valid frame (the must-test edge case)', () => {
    const empty = buildRackSvg(rack, [], []);
    expect(empty.startsWith('<svg')).toBe(true);
    expect(empty).toContain('MDF &quot;Main&quot; · 42U');
    expect(empty).not.toContain('var(');
  });
});

describe('cable schedule (E3)', () => {
  it('derives installer rows with device:port labels', () => {
    const rows = cableScheduleRows([sw, srv], [cable]);
    expect(rows).toEqual([
      {
        family: 'copper',
        kind: 'Cat 6',
        modules: '',
        color: '#22d3ee',
        label: 'uplink',
        from: 'core-sw:Gi1/0/1',
        to: 'esxi-01:vmnic0',
        // Empty with no location tree — a project without locations exports as before.
        fromPath: '',
        toPath: '',
        lengthFt: '',
        vlan: '',
        crossRack: '',
        route: '',
        fromArea: '',
        toArea: '',
        // No rack list given: the id stands in for the name.
        fromRack: sw.rackId,
        fromU: 'U40',
        toRack: srv.rackId,
        toU: 'U36-U37',
      },
    ]);
  });

  // W7 export parity: a printed schedule must carry the SAME qualified addresses the
  // port inspector shows, or an installer cannot tell which rack in which room.
  it('carries fully-qualified endpoint paths when a location tree exists', () => {
    const locations: Location[] = [
      { id: 'hq', name: 'HQ', kind: 'site', code: 'HQ' },
      { id: 'r28', name: 'Room 28', kind: 'room', parentId: 'hq', code: '28' },
    ];
    const racks: Rack[] = [{ id: 'rk1', name: 'RK001', ruHeight: 42, locationId: 'r28' }];
    const placed = (d: Device): Device => ({ ...d, rackId: 'rk1', ru: 1, ruSpan: 1 });
    const rows = cableScheduleRows([placed(sw), placed(srv)], [cable], { locations, racks });
    expect(rows[0]!.fromPath).toBe('HQ/28/RK001/core-sw/Gi1/0/1');
    expect(rows[0]!.toPath).toBe('HQ/28/RK001/esxi-01/vmnic0');
    // The short labels are untouched — the SVG table's fixed columns still fit.
    expect(rows[0]!.from).toBe('core-sw:Gi1/0/1');
  });

  it('adds the path columns to the CSV only when there is something to put in them', () => {
    const locations: Location[] = [{ id: 'hq', name: 'HQ', kind: 'site', code: 'HQ' }];
    const racks: Rack[] = [{ id: 'rk1', name: 'RK001', ruHeight: 42, locationId: 'hq' }];
    const placed = (d: Device): Device => ({ ...d, rackId: 'rk1', ru: 1, ruSpan: 1 });
    const csv = cableScheduleCsv([placed(sw), placed(srv)], [cable], { locations, racks });
    const lines = csv.split('\n');
    expect(lines[0]).toBe('Color,Color name,Label,From rack,From U,From,To rack,To U,To,From path,To path,Cross-rack,VLAN,Length (ft),Route,Kind,Modules');
    expect(lines[1]).toContain('"HQ/RK001/core-sw/Gi1/0/1"');
    // …and stays at the original columns without locations.
    expect(cableScheduleCsv([sw, srv], [cable]).split('\n')[0]).toBe(
      'Color,Color name,Label,From rack,From U,From,To rack,To U,To,Cross-rack,VLAN,Length (ft),Route,Kind,Modules',
    );
  });

  it('falls back to ids when a name is missing, and CSV-quotes fields', () => {
    const csv = cableScheduleCsv([sw, srv], [cable]);
    const lines = csv.split('\n');
    expect(lines[0]).toBe('Color,Color name,Label,From rack,From U,From,To rack,To U,To,Cross-rack,VLAN,Length (ft),Route,Kind,Modules');
    expect(lines[1]).toBe('"#22d3ee","cyan","uplink","r1","U40","core-sw:Gi1/0/1","r1","U36-U37","esxi-01:vmnic0","","","","","Cat 6",""');
  });

  it('two racks with the same hostnames still give rows an installer can tell apart', () => {
    const racks: Rack[] = [rack, { ...rack, id: 'r2', name: '=Copy' }];
    const copy = (d: Device): Device => ({ ...d, id: `${d.id}2`, rackId: 'r2' });
    const cable2: RackCable = { ...cable, id: 'c2', aEnd: { ...cable.aEnd, deviceId: 'sw2' }, bEnd: { ...cable.bEnd, deviceId: 'srv2' } };
    const [, a, b] = cableScheduleCsv([sw, srv, copy(sw), copy(srv)], [cable, cable2], { racks }).split('\n');
    expect(a).not.toBe(b);
    expect(a).toContain('"U40"');
    expect(b).toContain(`"'=Copy"`); // a rack name can't run as a formula either
  });

  it('shows the VLAN when both ends agree, and "a/b" when they differ', () => {
    const swV: Device = { ...sw, interfaces: [{ id: 'p1', name: 'Gi1/0/1', vlan: 10 }] };
    const srvSame: Device = { ...srv, interfaces: [{ id: 'nic0', name: 'vmnic0', vlan: 10 }] };
    expect(cableScheduleRows([swV, srvSame], [cable])[0]!.vlan).toBe('10');
    const srvDiff: Device = { ...srv, interfaces: [{ id: 'nic0', name: 'vmnic0', vlan: 20 }] };
    expect(cableScheduleRows([swV, srvDiff], [cable])[0]!.vlan).toBe('10/20');
  });
});

describe('buildRackRowSvg — multiple racks in one canvas', () => {
  const rackB: Rack = { id: 'r2', name: 'IDF-2', ruHeight: 24 };
  const swB: Device = {
    id: 'swB', kind: 'device', type: 'switch', name: 'edge-sw', x: 0, y: 0, width: 56, height: 40, layerId: 'L',
    rackId: 'r2', ru: 20, ruSpan: 1, mount: 'rack', side: 'front', bay: 'full',
    interfaces: [{ id: 'q1', name: 'Gi0/1' }],
  };
  const crossRackCable: RackCable = {
    id: 'x1', aEnd: { deviceId: 'sw', ifaceId: 'p2' }, bEnd: { deviceId: 'swB', ifaceId: 'q1' }, color: '#f59e0b', label: 'inter-rack uplink',
  };

  it('renders two cabinet frames with integer canvas dims and no CSS vars', () => {
    const svg = buildRackRowSvg([rack, rackB], [sw, srv, swB], []);
    expect(svg.startsWith('<svg')).toBe(true);
    const m = svg.match(/width="(\d+)" height="(\d+)"/);
    expect(m).toBeTruthy();
    expect(Number.isInteger(Number(m![1]))).toBe(true);
    // two rack titles, two bays
    expect(svg).toContain('MDF &quot;Main&quot; · 42U');
    expect(svg).toContain('IDF-2 · 24U');
    expect(svg).not.toContain('var(');
    // wider than a single 42U cabinet (two cabinets + gutter)
    const single = buildRackSvg(rack, [sw, srv], []);
    const w1 = Number(single.match(/width="(\d+)"/)![1]);
    expect(Number(m![1])).toBeGreaterThan(w1);
  });

  it('draws a cross-rack cable as a curved path between cabinets', () => {
    const svg = buildRackRowSvg([rack, rackB], [sw, srv, swB], [crossRackCable]);
    expect(svg).toContain('#f59e0b'); // the cross-rack cable color, literal
    expect(svg).toMatch(/<path[^>]*stroke="#f59e0b"/);
  });

  it('single-rack wrapper is identical to a one-element row', () => {
    const viaWrapper = buildRackSvg(rack, [sw, srv], [cable], { background: '#fff' });
    const viaRow = buildRackRowSvg([rack], [sw, srv], [cable], { background: '#fff' });
    expect(viaWrapper).toBe(viaRow);
  });

  it('buildRackRowFacesSvg stacks front over rear (both) and exactly one art <defs>', () => {
    const rearDev: Device = { ...swB, id: 'rsw', name: 'rear-sw', side: 'rear', interfaces: [{ id: 'r1', name: 'Gi0/1' }] };
    const both = buildRackRowFacesSvg([rack, rackB], [sw, srv, swB, rearDev], [], { showRear: true, background: '#fff' });
    expect(both).toContain('· front');
    expect(both).toContain('· rear');
    // de-duped: the shared gradient id appears once even though two rows were stacked
    expect((both.match(/id="rkMetal"/g) ?? []).length).toBe(1);
    const m = both.match(/width="(\d+)" height="(\d+)"/);
    expect(Number.isInteger(Number(m![1]))).toBe(true);

    const frontOnly = buildRackRowFacesSvg([rack, rackB], [sw, srv, swB, rearDev], [], { showRear: false, background: '#fff' });
    expect(frontOnly).toContain('· front');
    expect(frontOnly).not.toContain('U · rear'); // no rear FACE title
    // rear-hidden front-only export still hints rear gear so its U isn't blank
    expect(frontOnly).toContain('rear-sw');
    // ...but the old muted ghost label is not used for full-depth switch backs
    expect(frontOnly).not.toContain('rear · rear-sw');
    // ...and when both faces are stacked, the rear row has hardware context without ghost labels
    expect(both).toContain('rear-sw');
    expect(both).not.toContain('rear · rear-sw');
  });

  it('a focused single-rack export renders opposite full-depth gear as rear hardware by default', () => {
    const rearSw: Device = { ...sw, id: 'rsw', name: 'rear-sw', side: 'rear' };
    const frontView = buildRackSvg(rack, [sw, rearSw], [], { side: 'front' });
    expect(frontView).toContain('rear-sw'); // rear gear still occupies the front view
    expect(frontView).not.toContain('rear · rear-sw'); // full-depth backs use hardware art
    expect(frontView).toContain('core-sw'); // real front device still drawn
  });
});

describe('buildConnectionsTableSvg + composeExport (E2 export modes)', () => {
  const rows = cableScheduleRows([sw, srv], [cable]);

  it('renders a header and one row per cable, export-safe (no var, escaped, integer dims)', () => {
    const svg = buildConnectionsTableSvg(rows, { title: 'Connections' });
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).not.toContain('var(');
    expect(svg).toContain('>From<');
    expect(svg).toContain('core-sw:Gi1/0/1');
    expect(svg).toContain('#22d3ee'); // color swatch fill
    const m = svg.match(/width="(\d+)" height="(\d+)"/);
    expect(Number.isInteger(Number(m![1]))).toBe(true);
  });

  it('renders a valid header-only table for zero cables', () => {
    const svg = buildConnectionsTableSvg([], {});
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('>From<');
  });

  it('composeExport: diagram | table-only | diagram+table', () => {
    const rackSvg = buildRackSvg(rack, [sw, srv], [cable]);
    const tableSvg = buildConnectionsTableSvg(rows, {});
    expect(composeExport(rackSvg, tableSvg, 'diagram')).toBe(rackSvg);
    expect(composeExport(rackSvg, tableSvg, 'table-only')).toBe(tableSvg);
    const both = composeExport(rackSvg, tableSvg, 'diagram+table', '#ffffff');
    expect(both.startsWith('<svg')).toBe(true);
    expect(both).toContain('translate(0,'); // table stacked below
    // taller than either piece alone
    const h = Number(both.match(/height="(\d+)"/)![1]);
    const rh = Number(rackSvg.match(/height="(\d+)"/)![1]);
    expect(h).toBeGreaterThan(rh);
  });
});

describe('power cords in the install packet', () => {
  const base = { kind: 'device', x: 0, y: 0, width: 56, height: 40, layerId: 'L', mount: 'rack', side: 'front', bay: 'full' } as const;
  const r1: Rack = { id: 'r1', name: 'MDF', ruHeight: 12 };
  const r2: Rack = { id: 'r2', name: 'IDF', ruHeight: 12 };
  const pdu: Device = {
    ...base, id: 'pa', type: 'ups', name: 'pdu-a', rackId: 'r1', ru: 1, ruSpan: 12, mount: 'rail', side: 'rear', bay: 'right', powerFeed: 'A',
    interfaces: Array.from({ length: 12 }, (_, i) => ({ id: `o${i}`, name: `C13-${i + 1}` })),
  };
  const esx: Device = { ...base, id: 's1', type: 'server', name: 'esxi-01', rackId: 'r1', ru: 12, ruSpan: 1, powerFeed: 'AB' };
  const idfSw: Device = { ...base, id: 's2', type: 'switch', name: 'idf-sw', rackId: 'r2', ru: 5, ruSpan: 1 };

  it('lists every cord in racks with PDUs, and skips racks with none', () => {
    expect(powerCordRows([r1, r2], [pdu, esx, idfSw])).toEqual([
      { rack: 'MDF', device: 'esxi-01', u: 'U12', feed: 'A', pdu: 'pdu-a', outlet: 'C13-1' },
      { rack: 'MDF', device: 'esxi-01', u: 'U12', feed: 'B', pdu: 'no free outlet', outlet: '' },
    ]);
  });

  it('renders an export-safe table that stacks under the connections', () => {
    const table = buildPowerCordsTableSvg(powerCordRows([r1], [pdu, esx]), { background: '#ffffff', title: 'Power cords' });
    expect(table.startsWith('<svg')).toBe(true);
    expect(table).not.toContain('var(');
    expect(table).toContain('>Power cords<');
    expect(table).toContain('>Outlet<');
    expect(table).toContain('>C13-1<');
    expect(table).toContain('>no free outlet<');
    const both = vstackSvg(buildConnectionsTableSvg([], {}), table, '#ffffff');
    const h = (svg: string) => Number(svg.match(/height="(\d+)"/)![1]);
    expect(h(both)).toBeGreaterThan(h(table));
  });

  it('a power-strip table with each strip’s load and both failure verdicts, only for racks with PDUs', () => {
    const pdb: Device = { ...pdu, id: 'pb', name: 'pdu-b', bay: 'left', powerFeed: 'B', ratedAmps: 10, ratedVolts: 200 };
    const big: Device = { ...esx, watts: 2400 };
    const table = buildPowerStripsTableSvg([r1, r2], [pdu, pdb, big, idfSw], { background: '#ffffff', title: 'Power strips' })!;
    expect(table).toContain('>Power strips<');
    expect(table).toContain('>If other feed fails<');
    expect(table).toContain('>10 A × 200 V · 2.00 kW<');
    expect(table).toContain('>trips if A fails<');
    expect(table).toContain('>no rating<');
    // The verdicts cover every exported rack, like the row view's: the IDF's single-corded switch counts.
    expect(table).toContain('>If feed A fails: 2 units lose power (1 single-corded, 1 on a tripped strip) · pdu-b trips<');
    expect(table).not.toContain('>IDF<'); // …but the IDF has no PDU, so no row
    expect(buildPowerStripsTableSvg([r2], [idfSw])).toBeNull();
  });

  it('a table on a dark export sits on a white card, so its text stays legible', () => {
    const table = buildPowerCordsTableSvg(powerCordRows([r1], [pdu, esx]), { background: '#0c1015', title: 'Power cords' });
    expect(table).toMatch(/<rect x="0" y="0" width="\d+" height="\d+" rx="6" fill="#ffffff"\/>/);
    expect(table).not.toContain('#0c1015');
  });
});

describe('a cable from the front of one device to the back of another', () => {
  const back: Device = {
    ...srv,
    parts: [{ id: 'nic', kind: 'network-card', name: 'Slot 1', side: 'rear' }, { id: 'usb', kind: 'usb', name: 'USB' }],
    interfaces: [{ id: 'nic0', name: 'slot1-p1', kind: 'RJ45', side: 'rear', partId: 'nic' }, { id: 'u', name: 'USB', kind: 'USB', partId: 'usb' }],
  };
  const runs = (svg: string) => [...svg.matchAll(/<path d="M [^"]*"[^>]*stroke="#22d3ee"/g)].length;

  it('is on both sides, and ends in a ring where it goes through', () => {
    const [front, rear] = (['front', 'rear'] as const).map((side) => buildRackSvg(rack, [sw, back], [cable], { side }));
    for (const svg of [front!, rear!]) {
      expect(svg.match(/data-through="1"/g)).toHaveLength(1);
      expect(runs(svg)).toBeGreaterThan(0);
    }
    const both = buildRackRowFacesSvg([rack], [sw, back], [cable], { showRear: true, background: '#ffffff' });
    expect(both.match(/data-through="1"/g)).toHaveLength(2);
  });

  it('one that stays on its side has no ring', () => {
    expect(buildRackSvg(rack, [sw, srv], [cable])).not.toContain('data-through');
  });
});
