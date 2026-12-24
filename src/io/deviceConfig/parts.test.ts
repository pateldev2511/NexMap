import { describe, expect, it } from 'vitest';
import { highlightLine } from './highlight';
import { bridgeVlans } from './routeros';
import { safeHostname, safeText, safeVlanName } from './sanitize';
import { formatRanges, parseVlanList } from './vlanList';

describe('sanitize', () => {
  it('keeps ordinary names readable', () => {
    expect(safeText('to core-sw Gi1/0/1 (uplink)')).toBe('to core-sw Gi1/0/1 (uplink)');
    expect(safeHostname('Zürich core_sw.1')).toBe('Zurich-core-sw-1');
    expect(safeHostname('10 Main St')).toBe('Main-St');
    expect(safeHostname('東京')).toBe('');
    expect(safeVlanName('Guest Wi-Fi')).toBe('Guest-Wi-Fi');
  });
  it('drops quotes, breaks and shell marks', () => {
    expect(safeText('a"b\\c\nd;e$f?g')).toBe('a b c d e f g');
  });
});

describe('parseVlanList', () => {
  const read = (t: string) => {
    const r = parseVlanList(t, new Map([['guest wi-fi', 30]]));
    return `${formatRanges(r.ranges)}${r.complete ? '' : ' (partly)'}`;
  };
  it.each([
    ['10,20,30', '10,20,30'],
    ['20-22, 10 ; 21-25', '10,20-25'],
    ['VLAN 10', '10'],
    ['Guest Wi-Fi', '30'],
    ['10 20', '10,20'],
    ['10, lab', '10 (partly)'],
    ['0,4095,30-20', ' (partly)'],
    ['', ''],
  ])('%s → %s', (text, want) => expect(read(text)).toBe(want));
});

describe('bridgeVlans', () => {
  it('splits ranges only where membership changes', () => {
    const rows = bridgeVlans([
      { port: 'ether1', tagged: [[1, 4094]], untagged: [] },
      { port: 'ether2', tagged: [], untagged: [[10, 10]] },
    ]);
    expect(rows).toEqual([
      { ids: [1, 9], tagged: ['ether1'], untagged: [] },
      { ids: [10, 10], tagged: ['ether1'], untagged: ['ether2'] },
      { ids: [11, 4094], tagged: ['ether1'], untagged: [] },
    ]);
  });
});

describe('highlightLine', () => {
  it('labels pieces without losing a character', () => {
    for (const line of ['! TODO: x', '   ip address 10.0.0.1 255.255.255.0', 'set interfaces ge-0/0/0 description "to a"', '        - "10.0.0.1/24"', ''])
      expect(highlightLine(line).map((t) => t.text).join('')).toBe(line);
    expect(highlightLine('! TODO: x')[0]!.kind).toBe('todo');
    expect(highlightLine('hostname a1').map((t) => t.kind)).toEqual(['keyword', 'plain']);
  });
});
