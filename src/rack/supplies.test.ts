/** Power that follows the supplies: cords, feeds, and what goes dark. */
import { createDevice } from '@/model/schema';
import type { Device, DevicePart, Redundancy } from '@/model/types';
import { analyzeRackPower, feedFailure, planPowerCords, powerCordCsv, supplyFates, unitFate } from './powerCords';
import { pduFeedCoverage, powerFeedAnalysis } from './rackPower';

const rack = { id: 'r', name: 'A', ruHeight: 12 };
const pdu = (feed: 'A' | 'B', outlets = 8): Device => createDevice('ups', 0, 0, 'l', { id: `pdu${feed}`, name: `PDU ${feed}`, rackId: 'r', ru: 1, ruSpan: 12, mount: 'rail', bay: feed === 'A' ? 'left' : 'right', powerFeed: feed, interfaces: Array.from({ length: outlets }, (_, i) => ({ id: `${feed}${i}`, name: `C13-${i + 1}` })) });
const srv = (feeds: ('A' | 'B')[], more: Partial<Device> = {}, watts?: number): Device =>
  createDevice('server', 0, 0, 'l', {
    id: 's', name: 'web', rackId: 'r', ru: 5, ruSpan: 2, watts: 1200, powerFeed: new Set(feeds).size > 1 ? 'AB' : feeds[0],
    parts: feeds.map((feed, i): DevicePart => ({ id: `p${i}`, kind: 'supply', name: `PSU ${i + 1}`, side: 'rear', feed, ...(watts ? { watts } : {}) })), interfaces: [], ...more,
  });
const power = (...d: Device[]) => analyzeRackPower(rack, d);

it('gives each supply a cord on its feed, and says which it is', () => {
  const d = [pdu('A'), pdu('B'), srv(['A', 'B', 'A'])];
  expect(planPowerCords(rack, d).map((c) => [c.feed, c.pduId, c.supply!.name])).toEqual([['A', 'pduA', 'PSU 1'], ['A', 'pduA', 'PSU 3'], ['B', 'pduB', 'PSU 2']]);
  expect(powerCordCsv([rack], d).split('\n')[0]).toBe('Rack,Device,U,Supply,Feed,PDU,Outlet');
  expect(pduFeedCoverage(rack, d).map((f) => [f.cords, f.deviceIds])).toEqual([[2, ['s']], [1, ['s']]]);
});

it('splits the load over the supplies', () => {
  const p = power(pdu('A'), pdu('B'), srv(['A', 'A', 'B']));
  expect(p.pduLoads.map((l) => [Math.round(l.normalW), l.failoverW])).toEqual([[800, 1200], [400, 1200]]);
  expect(powerFeedAnalysis([srv(['A', 'A', 'B'])])).toMatchObject({ normalA: 800, failoverA: 1200, failoverB: 1200, dualCorded: 1 });
});

it.each<[Redundancy | undefined, boolean]>([[undefined, true], ['n+n', true], ['n+1', false], ['none', false]])('four supplies, two on each feed, %s: stays up without feed A: %s', (redundancy, up) => {
  const d = [pdu('A'), pdu('B'), srv(['A', 'B', 'A', 'B'], redundancy ? { redundancy } : {})];
  const f = feedFailure([rack], d, 'A');
  expect(f.up.has('s')).toBe(up);
  if (!up) {
    expect(f.dark.get('s')).toBe('too-few');
    expect(unitFate(analyzeRackPower(rack, d), 's', 'A')!.text).toMatch(/needs [34] supplies/);
  }
});

it('says what each supply carries and what happens without it', () => {
  expect(supplyFates(power(pdu('A'), pdu('B'), srv(['A', 'B'], {}, 1400)), 's').map((f) => [f.watts, f.bad, f.cord, f.without])).toEqual([
    [600, false, 'PDU A C13-1', 'stays up'], [600, false, 'PDU B C13-1', 'stays up'],
  ].map(([w, b, c, t], i) => [w, b, expect.stringContaining(['PDU A', 'PDU B'][i]!) && expect.stringMatching(new RegExp(`^${String(c).slice(0, 5)}`)), t]));
  // One of them can't carry it alone.
  expect(supplyFates(power(pdu('A'), pdu('B'), srv(['A', 'B'], {}, 800)), 's')[0]!.without).toContain('the others give too little');
  expect(supplyFates(power(pdu('A'), srv(['A'])), 's')[0]).toMatchObject({ bad: true, without: 'goes dark: it is the only one with power' });
  expect(supplyFates(power(pdu('A', 1), srv(['A', 'A'])), 's')[1]).toMatchObject({ watts: 0, cord: 'no free outlet' });
});

it('a device without supplies is counted as before', () => {
  const d = createDevice('server', 0, 0, 'l', { id: 's', name: 'web', rackId: 'r', ru: 5, watts: 400, powerFeed: 'AB' });
  expect(planPowerCords(rack, [pdu('A'), pdu('B'), d]).map((c) => c.supply)).toEqual([undefined, undefined]);
  expect(supplyFates(power(pdu('A'), d), 's')).toEqual([]);
  expect(powerCordCsv([rack], [pdu('A'), d]).split('\n')[0]).toBe('Rack,Device,U,Feed,PDU,Outlet');
});
