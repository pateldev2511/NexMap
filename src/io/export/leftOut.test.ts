import { describe, it, expect } from 'vitest';
import { createDevice, createEmptyDocument, createLink, createRack, createRackCable, createSubnet, createVlan } from '@/model/schema';
import type { CustomRuleSpec, NexMapDocument } from '@/model/types';
import { networkDocToHtml, networkDocToMarkdown, buildNetworkDoc } from './networkDoc';
import { buildRulesReport, documentRules } from './rulesReport';
import { exportRulesCsv } from './csvExport';
import { buildStandaloneHtml } from './html';
import { leaveOut, leftOutText } from './leftOut';
import { packageTextFiles } from './zip';

/**
 * A seen router and switch, and on a hidden layer a camera server in the same rack, with the
 * same address as the switch, a cable to it, a rule it breaks and one it is in the way of.
 * Every hidden name, port, address and note has "secret" or 77 in it.
 */
function design() {
  const doc: NexMapDocument = createEmptyDocument('2026-01-01T00:00:00.000Z');
  const L = doc.layers[0]!.id;
  doc.layers.push({ id: 'off', name: 'Secret layer', visible: false, locked: false, order: 1 });
  const rack = createRack('Rack A', 12, { maxWatts: 1000 });
  const port = (id: string, name: string, more = {}) => ({ id, name, ...more });
  const router = createDevice('router', 0, 0, L, { name: 'R1', role: 'edge', managementIp: '10.0.0.1', interfaces: [port('r1', 'ge0', { vlan: 10 }), port('r2', 'ge1')] });
  const sw = createDevice('switch', 200, 0, L, {
    name: 'SW1', role: 'access', managementIp: '10.0.0.2', rackId: rack.id, ru: 1, ruSpan: 1, watts: 100,
    interfaces: [port('s1', 'Gi1'), port('s2', 'Gi2'), port('s3', 'Gi3')],
  });
  const hidden = createDevice('server', 400, 0, 'off', {
    name: 'secret-nvr', role: 'camera', managementIp: '10.0.0.2', rackId: rack.id, ru: 3, ruSpan: 2, watts: 300, location: 'Secret room', serial: 'SECRET-1',
    interfaces: [port('n1', 'secret0', { vlan: 77, ip: '10.0.0.77/24' }), port('n2', 'secret1', { ip: '192.0.2.77/24' })],
  });
  doc.devices = [router, sw, hidden];
  const shownLink = createLink(router.id, sw.id, L, { sourceIfaceId: 'r1', targetIfaceId: 's1' });
  const across = createLink(sw.id, hidden.id, L, { sourceIfaceId: 's2', targetIfaceId: 'n1', name: 'secret uplink', circuitId: 'SECRET-2' });
  doc.links = [shownLink, across];
  doc.racks = [rack];
  doc.rackCables = [createRackCable({ deviceId: sw.id, ifaceId: 's3' }, { deviceId: hidden.id, ifaceId: 'n1' }, '#38bdf8', { label: 'secret-cable' })];
  doc.subnets = [createSubnet('10.0.0.0/24', { name: 'LAN', gateway: '10.0.0.1', vlanId: 10 })];
  doc.vlans = [createVlan(10, 'Office')];
  doc.invariants = ['no-single-point-of-failure', 'every-device-addressed'];
  const rule = (over: Partial<CustomRuleSpec>): CustomRuleSpec => ({ id: 'c', kind: 'isolation', fromRole: '', toRole: '', min: 1, ...over });
  doc.customRules = [
    rule({ id: 'iso', fromRole: 'edge', toRole: 'camera' }),
    rule({ id: 'place', kind: 'placement', fromRole: 'access', subnet: 'VLAN 10' }),
    rule({ id: 'name', kind: 'naming', fromRole: 'camera', pattern: 'NVR-#' }),
  ];
  return { doc, sw, hidden, shownLink, across };
}
const OFF = new Set(['off']);
/** Names, ports, addresses, serials and cable labels of the hidden server. */
const SECRET = /secret|\.77\b|VLAN 77/i;

describe('what hidden layers keep out of the written exports', () => {
  it('names nothing that is hidden, in any file but the project itself', () => {
    const { doc } = design();
    const files = packageTextFiles({ doc, projectName: 'P', hiddenLayers: OFF });
    expect(Object.keys(files).sort()).toEqual(
      ['documentation.html', 'documentation.md', 'inventory.csv', 'links.csv', 'project.nexmap', 'rules.csv', 'validation-report.txt'].sort(),
    );
    for (const [name, text] of Object.entries(files)) {
      if (name === 'project.nexmap') expect(text).toMatch(SECRET);
      else expect(text, name).not.toMatch(SECRET);
    }
    // With them included, every one of them is there again.
    for (const text of Object.values(packageTextFiles({ doc, projectName: 'P' }))) expect(text).toMatch(SECRET);
  });

  it('says what was left out, in the document and in the report', () => {
    const { doc } = design();
    const files = packageTextFiles({ doc, projectName: 'P', hiddenLayers: OFF });
    const said = 'Left out: 1 device, 1 connection and 1 patch cable on hidden layers';
    expect(files['documentation.md']).toContain(said);
    expect(files['documentation.html']).toContain(said);
    expect(files['validation-report.txt']).toContain(said);
    expect(files['validation-report.txt']).toContain('Devices: 2  Links: 1');
    expect(files['documentation.md']).toMatch(/- Devices: 2\n- Links: 1/);
    expect(files['documentation.md']).toMatch(/findings? about things on hidden layers (is|are) not listed/);
  });

  it('counts the space, power and addresses that hidden gear takes', () => {
    const { doc } = design();
    const md = networkDocToMarkdown(buildNetworkDoc({ doc, hiddenLayers: OFF, date: '2026-01-01' }));
    expect(md).toContain('12 U, 3 U in use.');
    expect(md).toContain('Power draw: 400 W of 1000 W maximum');
    expect(md).toContain('Some of its gear is on hidden layers. It is counted here and not listed.');
    // .1, .2 and the hidden .77 are taken: nobody may be told that one of them is free.
    expect(md).toMatch(/\| LAN \| 10\\\.0\.0\.0\/24 \| 10\\\.0\.0\.1 \| 10 \(Office\) \| 254 \| 3 \| 251 \|/);
    expect(md).toContain('2 addresses in use, and 2 on hidden layers.');
    // The far end of a port that leads to something hidden is empty, not wrong.
    expect(md).toMatch(/\| Gi2 \|\s+\|\s+\|\s+\|\s+\|/);
  });

  it('judges the whole design, and explains without names', () => {
    const { doc, hidden } = design();
    const report = buildRulesReport(documentRules(doc, OFF));
    const by = (label: RegExp) => report.find((r) => label.test(r.label))!;
    expect(by(/may reach/)).toMatchObject({ status: 'broken', offenders: [{ name: 'R1' }] });
    expect(by(/may reach/).offenders[0]!.reason).toContain('something on a hidden layer');
    expect(by(/is named/)).toMatchObject({ status: 'broken', offenders: [], hidden: 1, detail: '1 on hidden layers' });
    // The switch still is a single point of failure: it cuts off what is hidden.
    expect(by(/single point/)).toMatchObject({ status: 'broken', offenders: [{ name: 'R1' }, { name: 'SW1' }] });
    expect(by(/is on VLAN 10/).offenders[0]!.reason).toBe('because of something on a hidden layer');
    expect(JSON.stringify(report)).not.toMatch(SECRET);
    expect(JSON.stringify(report)).not.toContain(hidden.id);
    // The same in the list, and in the pages people open in a browser.
    expect(exportRulesCsv(documentRules(doc, OFF))).toMatch(/is named[^\n]*,naming,broken,,1 on hidden layers/);
    expect(buildStandaloneHtml('<svg></svg>', { projectName: 'P', deviceCount: 2, linkCount: 1, rules: report })).not.toMatch(SECRET);
  });

  it('changes nothing when no layer is hidden, or a hidden one is empty', () => {
    const { doc } = design();
    const whole = networkDocToHtml(buildNetworkDoc({ doc, date: '2026-01-01' }));
    expect(networkDocToHtml(buildNetworkDoc({ doc, hiddenLayers: new Set(), date: '2026-01-01' }))).toBe(whole);
    expect(networkDocToHtml(buildNetworkDoc({ doc, hiddenLayers: new Set(['empty']), date: '2026-01-01' }))).toBe(whole);
    expect(leaveOut(doc, new Set(['empty']))).toEqual({ doc, left: null });
  });

  it('a design that is hidden altogether says that, not that it is empty', () => {
    const { doc } = design();
    const L = doc.layers[0]!.id;
    const all = { ...doc, racks: [], rackCables: [], subnets: [], vlans: [] };
    const md = networkDocToMarkdown(buildNetworkDoc({ doc: all, hiddenLayers: new Set([L, 'off']), date: '2026-01-01' }));
    expect(md).toContain('Everything in this design is on hidden layers.');
    expect(md).not.toContain('This design is empty');
  });

  it('gear that was never put on the diagram stays: layers are a thing of the drawing', () => {
    const { doc, hidden } = design();
    hidden.x = hidden.y = -9999;
    expect(leaveOut(doc, OFF).left).toBeNull();
  });

  it('counts in words', () => {
    const none = { ids: new Set<string>(), devices: 0, links: 0, objects: 0, cables: 0 };
    expect(leftOutText({ ...none, objects: 1 })).toBe('1 other item');
    expect(leftOutText({ ...none, devices: 2, links: 1 })).toBe('2 devices and 1 connection');
  });
});
