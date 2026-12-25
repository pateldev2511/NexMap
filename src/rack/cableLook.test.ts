import { CABLE_FAMILIES, FAMILIES } from '@/model/cableKind';
import { createDevice } from '@/model/schema';
import type { Device, RackCable } from '@/model/types';
import { newCableColour } from './cableColors';
import { cablePlug, cableRun, cableSign, cableSwatch, cableViews } from './cableLook';
import { buildRackSvg, cableScheduleRows } from './buildRackSvg';
import { setSetting } from '@/lib/settings';

const box = (id: string, type: Device['type'], ru: number, kinds: string[], more: Partial<Device> = {}): Device =>
  createDevice(type, 0, 0, 'l', { id, name: id, rackId: 'r', ru, ruSpan: 1, interfaces: kinds.map((kind, i) => ({ id: `${id}${i}`, name: `p${i}`, kind })), ...more });
const cable = (id: string, a: string, b: string, more: Partial<RackCable> = {}): RackCable => ({ id, aEnd: { deviceId: a.slice(0, -1), ifaceId: a }, bEnd: { deviceId: b.slice(0, -1), ifaceId: b }, color: '#123456', ...more });
const devices = [box('sw', 'switch', 4, ['RJ45', 'SFP+', 'LC']), box('srv', 'server', 2, ['RJ45', 'SFP+', 'LC', 'C14']), box('pdu', 'ups', 1, ['C13'], { powerFeed: 'B' })];
const cables = [cable('c', 'sw0', 'srv0', { lengthFt: 5, label: 'P-1' }), cable('d', 'sw1', 'srv1'), cable('f', 'sw2', 'srv2'), cable('p', 'pdu0', 'srv3')];

it('every family has a form of its own, in one colour', () => {
  const plain = { color: '#777777' };
  const drawn = CABLE_FAMILIES.filter((f) => f !== 'unknown').map((family) => cableRun('M0 0H9', { ...plain, family }) + cablePlug(0, 0, { ...plain, family, sign: '' }));
  expect(new Set(drawn).size).toBe(drawn.length);
  const signs = CABLE_FAMILIES.filter((f) => f !== 'unknown').map((f) => FAMILIES[f].sign);
  expect(new Set(signs).size).toBe(signs.length);
  expect(cableSign(0, 0, { sign: '' })).toBe('');
  expect(cableSign(0, 0, { sign: '>' })).toContain('&gt;');
});

it('says what each is, with the feed of a power cord, and dims, hides or colours by kind', () => {
  const v = cableViews(cables, devices);
  expect([...v.values()].map((x) => [x.family, x.sign])).toEqual([['copper', 'C'], ['dac', 'D'], ['fibre', 'F'], ['power', 'B']]);
  expect(v.get('c')!.title).toBe('P-1: Cat 6, 5 ft\nsw p0 to srv p0');
  expect(v.get('c')!.color).toBe('#123456');
  const w = cableViews(cables, devices, { families: { dac: 'hide', fibre: 'dim' }, byKind: true });
  expect([w.get('d')!.hide, w.get('f')!.dim, w.get('f')!.color]).toEqual([true, true, '#12a5b3']);
});

it('a colour that is no colour never reaches the drawing', () => {
  const v = cableViews([cable('c', 'sw0', 'srv0', { color: '"/><script>' })], devices).get('c')!;
  expect(cableSwatch(v)).not.toContain('script');
});

it('new cables take the colour of their kind; copper goes by turns until somebody sets it', () => {
  expect([newCableColour('om4', undefined), newCableColour('os2', undefined), newCableColour('om5', undefined)]).toEqual(['#12a5b3', '#eab308', '#84b51a']);
  expect([newCableColour('cat6', undefined), newCableColour('cat6', '#2563eb')]).toEqual(['#2563eb', '#16a34a']);
  setSetting('cableCopper', '#ff0000');
  expect(newCableColour('cat6a', '#2563eb')).toBe('#ff0000');
  setSetting('cableCopper', '');
});

it('the drawing has a key with only the kinds that are in it, and the schedule says them', () => {
  const svg = buildRackSvg({ id: 'r', name: 'A', ruHeight: 6 }, devices, cables);
  expect([...svg.matchAll(/data-cable-key="(\w+)"/g)].map((m) => m[1])).toEqual(['copper', 'fibre', 'dac', 'power']);
  expect(buildRackSvg({ id: 'r', name: 'A', ruHeight: 6 }, devices, [])).not.toContain('data-cable-key');
  expect(cableScheduleRows(devices, cables).map((r) => r.kind)).toEqual(['Cat 6', 'DAC, SFP+', 'OM4 fibre', 'Power cord, C14 to C13']);
});
