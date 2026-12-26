import { answer, CASES, isSettled, type Between } from './between';
import { cableNotes, linkNote } from './cableChecks';
import { cableFacts, cableWords, kindBetween, parseCableKind, reachM, tooLong } from './cableKind';
import { findModule, modulesForPort, PORT_MODULES } from './modules';
import type { PortAt } from './portFit';
import type { Device, DeviceType, Interface, RackCable } from './types';

const port = (kind: string, more: Partial<Interface> = {}, type: DeviceType = 'switch'): PortAt => ({ device: { type, name: 'box' }, iface: { name: more.name ?? 'p1', kind, ...more } });
const between = (a: PortAt, b: PortAt, m?: number): Between => {
  const found = answer(a, b, m);
  if (found.is !== 'between') throw new Error(`expected something in between, got ${found.is}`);
  return found;
};
const keys = (b: Between) => b.ways.map((w) => w.key);

describe('what goes in between', () => {
  it('SFP+ to RJ45: copper modules, then a converter, with their limits', () => {
    const b = between(port('SFP+', { name: 'Te1/1/1' }), port('RJ45', { name: 'eth0' }));
    expect(b.why).toBe('Te1/1/1 is an SFP+ port and eth0 is an RJ45 port. An SFP port is empty until a module is in it, so an RJ45 plug has nothing to go in.');
    expect(keys(b)).toEqual(['copper-10g', 'copper-1g', 'converter']);
    expect(b.ways[0]!.says).toContain('30 m over Cat 6A and runs hot');
    expect(b.ways[0]!.modules).toEqual(['10gbase-t', undefined]);
  });
  it('puts the module in the cage whichever end is picked first', () => {
    expect(between(port('RJ45'), port('SFP', { speed: '1G' })).ways[0]!.modules).toEqual([undefined, '1000base-t']);
    expect(keys(between(port('RJ45'), port('SFP', { speed: '1G' })))).toEqual(['copper-1g', 'converter']);
  });
  it('a gigabit jack gets the 1G module, also in a 10G cage', () => {
    expect(keys(between(port('SFP+', { speed: '10G' }), port('RJ45', { speed: '1G' })))[0]).toBe('copper-1g');
  });
  it('puts what reaches far enough first', () => {
    expect(keys(between(port('SFP+'), port('RJ45'), 60))).toEqual(['copper-1g', 'converter', 'copper-10g']);
    expect(keys(between(port('SFP+'), port('SFP+'), 20))[0]).toBe('aoc');
  });
  it('two cages: a choice, and nothing missing', () => {
    const b = between(port('SFP+'), port('SFP28'));
    expect(b.needed).toBe(false);
    expect(keys(b)).toEqual(['dac', 'aoc', 'optics-multi', 'optics-single']);
    expect(b.ways[0]!.says).toContain('up to 7 m. It runs at 10G if both devices allow that.');
    expect(b.ways[2]!.modules).toEqual(['10gbase-sr', '10gbase-sr']);
  });
  it('QSFP to SFP: a breakout cable or an adapter; an OSFP takes no QSFP adapter', () => {
    expect(keys(between(port('QSFP28'), port('SFP28')))).toEqual(['breakout', 'adapter']);
    expect(keys(between(port('OSFP'), port('SFP28')))).toEqual(['breakout']);
  });
  it('a cage and fibre: the module for that glass and that plug', () => {
    expect(keys(between(port('SFP+'), port('LC single-mode')))).toEqual(['optics-single']);
    expect(between(port('QSFP28'), port('MPO multimode')).ways[0]!.modules).toEqual(['100gbase-sr4', undefined]);
  });
  it('single-mode to multimode: a converter and no cord', () => {
    const b = between(port('LC OS2'), port('LC OM4'));
    expect(keys(b)).toEqual(['converter']);
    expect(b.ways[0]!.converter!.map((p) => p.name)).toEqual(['LC single-mode', 'LC multimode']);
  });
  it('no converter where nobody sells one: a jack or the other glass, and MPO', () => {
    expect(answer(port('RJ45'), port('MPO'))).toMatchObject({ is: 'no', why: expect.stringContaining('no cable fits both') });
    expect(answer(port('MPO single-mode'), port('MPO multimode'))).toMatchObject({ is: 'no', why: expect.stringContaining('Join p1 to a single-mode port.') });
    expect(answer(port('MPO multimode'), port('LC single-mode')).is).toBe('no');
    expect(answer(port('MPO multimode'), port('LC multimode'))).toMatchObject({ case: 'fan-out' });
  });
  it('the jack and the module decide the copper cable, and not the cage it is in', () => {
    const cage = port('SFP28', { module: '10gbase-t' });
    expect(kindBetween(cage, port('RJ45'))).toBe('cat6a');
    expect(kindBetween(port('SFP28', { module: '1000base-t' }), port('RJ45'))).toBe('cat6');
    expect(kindBetween(port('SFP28', { module: '10GBase-T by somebody', speed: '25G' }), port('RJ45'))).toBe('cat6');
    expect(kindBetween(cage, port('RJ45', { speed: '10G' }))).toBe('cat6a');
    expect(kindBetween(cage, cage)).toBe('cat6a');
    expect(kindBetween(port('SFP28'), port('RJ45'))).toBe('cat6');
    expect(kindBetween(port('RJ45', { speed: '25G' }), port('RJ45', { speed: '25G' }))).toBe('cat8');
  });
  it('says so when the plug goes in and it still is wrong', () => {
    const line = (type: DeviceType, name: string) => answer(port('RJ11'), { ...port('RJ45', {}, type), device: { type, name } });
    expect(line('switch', 'sw')).toMatchObject({ caution: expect.stringContaining('telephone port') });
    expect(line('ip-phone', 'desk')).toEqual({ is: 'fits' });
    for (const name of ['PBX', 'Phone system 1', 'dslam-02', 'Door intercom'])
      expect(answer({ ...port('RJ11'), device: { type: 'generic', name } }, port('RJ45')), name).toEqual({ is: 'fits' });
    expect(answer({ ...port('RJ11'), device: { type: 'generic', name: 'box' } }, port('RJ45'))).toHaveProperty('caution');
    expect(answer(port('Console RJ45'), port('RJ45'))).toMatchObject({ is: 'fits', caution: expect.stringContaining('console port') });
    expect(answer(port('Console RJ45'), port('RJ45', {}, 'patch-panel'))).toEqual({ is: 'fits' });
    expect(answer(port('16GFC SFP+', { module: '16gfc-sw' }), port('SFP+', { module: '10gbase-sr' }))).toMatchObject({ is: 'fits', caution: expect.stringContaining('Fibre Channel') });
    expect(answer(port('RJ45 passive PoE 24V'), port('RJ45'))).toMatchObject({ caution: expect.stringContaining('passive PoE') });
    expect(answer(port('RJ45'), port('RJ45'))).toEqual({ is: 'fits' });
  });
  it('every case has a name, and every way what it means', () => {
    const kinds = ['RJ45', 'SFP', 'SFP+', 'SFP56', 'QSFP+', 'QSFP-DD', 'OSFP', 'LC', 'SC single-mode', 'MPO', 'F', 'BNC', '16G Fibre Channel', 'C13', 'C20', 'USB'];
    for (const a of kinds)
      for (const b of kinds) {
        const found = answer(port(a), port(b));
        if (found.is !== 'between') continue;
        expect(CASES[found.case]).toBeTruthy();
        expect(found.ways.length, `${a} and ${b}`).toBeGreaterThan(0);
        for (const w of found.ways) {
          expect(w.says).toMatch(/\.$/);
          // Only modules that go in the port they are offered for.
          w.modules.forEach((m, i) => m && expect(modulesForPort(port([a, b][i]!)).map((x) => x.key), `${m} in ${[a, b][i]}`).toContain(m));
        }
      }
  });
  it('a QSFP-DD port takes QSFP modules, an OSFP port does not', () => {
    const at = (k: string) => modulesForPort(port(k)).map((m) => m.key);
    expect(at('QSFP-DD')).toEqual(expect.arrayContaining(['400gbase-fr4', '100gbase-sr4']));
    expect(at('OSFP')).toEqual(['400gbase-sr8-osfp', '400gbase-fr4-osfp']);
    expect(at('RJ45')).toEqual([]);
    expect(new Set(PORT_MODULES.map((m) => m.key)).size).toBe(PORT_MODULES.length);
    expect(findModule('10GBASE-SR')!.key).toBe('10gbase-sr');
  });
});

describe('what a cable is', () => {
  it.each([
    ['RJ45', 'RJ45', undefined, 'cat6'],
    ['LC', 'SC', undefined, 'om4'],
    ['LC OS2', 'LC', undefined, 'os2'],
    ['SFP+', 'SFP+', undefined, 'dac'],
    ['SFP+', 'SFP+', 30, 'aoc'],
    ['QSFP28', 'SFP28', undefined, 'breakout'],
    ['StackWise-480', 'StackWise-480', undefined, 'stacking'],
    ['C13', 'C14', undefined, 'power'],
    ['Console RJ45', 'RJ45', undefined, 'console'],
    ['F', 'F', undefined, 'coax'],
    ['USB', 'USB', undefined, 'usb'],
    ['RJ11', 'RJ11', undefined, 'phone'],
  ])('%s to %s is %s %s', (a, b, m, kind) => {
    expect(kindBetween(port(a), port(b), m)).toBe(kind);
    expect(kindBetween(port(b), port(a), m)).toBe(kind);
  });
  it('goes by the speed for copper, and says nothing where neither end tells', () => {
    expect(kindBetween(port('RJ45', { speed: '10G' }), port('RJ45', { speed: '10G' }))).toBe('cat6a');
    expect(kindBetween(port('RJ45', { speed: '25G' }), port('RJ45', { speed: '25G' }))).toBe('cat8');
    expect(kindBetween(port('', { name: 'x' }), port('', { name: 'y' }))).toBeUndefined();
  });
  it('knows how far each goes', () => {
    expect([reachM('cat6', 10), reachM('cat6a', 10), reachM('cat5e', 10), reachM('om3', 10), reachM('om4', 10), reachM('dac', 10), reachM('dac', 100), reachM('stacking', 1)]).toEqual([55, 100, 0, 300, 400, 7, 5, undefined]);
  });
  it('reads the words of other programs', () => {
    expect(['cat6a', 'CAT 7', 'mmf-om4', 'smf-os2', 'dac-passive', 'AOC', 'power', 'Rollover', 'nonsense'].map(parseCableKind)).toEqual(['cat6a', 'cat6a', 'om4', 'os2', 'dac', 'aoc', 'power', 'console', undefined]);
  });

  const box = (id: string, i: Partial<Interface>): Device => ({ id, kind: 'device', type: 'switch', name: id, x: 0, y: 0, width: 1, height: 1, layerId: 'l', interfaces: [{ id: `${id}1`, name: 'p1', ...i }] });
  const cable = (more: Partial<RackCable> = {}): RackCable => ({ id: 'c', aEnd: { deviceId: 'a', ifaceId: 'a1' }, bEnd: { deviceId: 'b', ifaceId: 'b1' }, color: '#fff', ...more });
  const of = (...d: Device[]) => (id: string) => d.find((x) => x.id === id);
  const notes = (a: Partial<Interface>, b: Partial<Interface>, c: Partial<RackCable> = {}) => cableNotes(cable(c), of(box('a', a), box('b', b)));

  it('names it with its plugs', () => {
    const words = (a: string, b: string) => cableWords(cableFacts(cable(), of(box('a', { kind: a }), box('b', { kind: b }))));
    expect([words('C13', 'C14'), words('LC', 'SC'), words('SFP+', 'SFP+'), words('RJ45', 'RJ45'), words('C19', 'PSU')]).toEqual(['Power cord, C14 to C13', 'OM4 fibre, LC to SC', 'DAC, SFP+', 'Cat 6', 'Power cord']);
  });
  it('notes a run that is too long, with what to use', () => {
    const ten = { kind: 'RJ45', speed: '10G' };
    expect(tooLong(cable({ lengthFt: 200, kind: 'cat6' }), cableFacts(cable({ kind: 'cat6' }), of(box('a', ten), box('b', ten))))).toBe('Cat 6 at 10G reaches 55 m, and this run is 61.0 m. Use Cat 6A, or fibre for a longer run.');
    expect(notes(ten, ten, { lengthFt: 200 })).toEqual([]); // worked out as Cat 6A
    expect(notes({ ...ten, kind: 'SFP+', module: '10gbase-t' }, ten, { lengthFt: 150 }).map((n) => n.code)).toEqual(['rack-cable-length']);
    expect(notes({ kind: 'SFP+' }, { kind: 'SFP+' }, { kind: 'dac', lengthFt: 40 })[0]!.text).toContain('DAC at 10G usually reaches 7 m');
  });
  it('notes what is missing until it is there, and what was meant', () => {
    expect(notes({ kind: 'SFP+' }, { kind: 'RJ45' })).toMatchObject([{ code: 'rack-port-between', fixable: true }]);
    expect(notes({ kind: 'SFP+', module: '10gbase-t' }, { kind: 'RJ45' })).toEqual([]);
    expect(notes({ kind: 'SFP+' }, { kind: 'RJ45' }, { asIs: true })).toMatchObject([{ code: 'rack-port-as-is' }]);
    expect(notes({ kind: 'QSFP28' }, { kind: 'SFP28' }, { kind: 'breakout' })).toEqual([]);
    expect(notes({ kind: 'SFP+' }, { kind: 'SFP+' })).toEqual([]);
    expect(notes({}, {})).toEqual([]);
    expect(isSettled(between(port('SFP+'), port('RJ45')), 'cat6')).toBe(false);
  });
  it('looks at the ports a connection names', () => {
    const d = of(box('a', { kind: 'SFP+' }), box('b', { kind: 'RJ45' }));
    const link = { id: 'l', kind: 'link' as const, layerId: 'l', sourceId: 'a', targetId: 'b' };
    expect(linkNote(link, d)).toBeNull();
    expect(linkNote({ ...link, sourceIfaceId: 'a1', targetInterface: 'p1' }, d)).toBeNull(); // the text names no kind
    expect(linkNote({ ...link, sourceIfaceId: 'a1', targetIfaceId: 'b1' }, d)).toMatchObject({ misfit: false, fixable: true });
    expect(linkNote({ ...link, sourceIfaceId: 'a1', targetIfaceId: 'b1', asIs: true }, d)).toBeNull();
  });
});
