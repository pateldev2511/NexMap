/**
 * What goes in between two ports that one plain cable doesn't join: modules, converters,
 * breakout cables and adapters, best first, each with what it means and its limits. The table
 * of which pair gets which answer is `ruleFor` in portFit.ts; sources of the modules are in
 * modules.ts. The desktop app has the same cases, ways and words (crates/engine/src/fit).
 */
import { bareConnector, called, CAGE_GIG, connector, describe, isNeeded, misfit, portGig, ruleFor, WIDE_GIG, type Connector, type FibreMode, type FibrePlug, type JoinCase, type PortAt } from './portFit';
import { findModule, goesIn, PORT_MODULES, type PortModule } from './modules';
import { metres, reachM } from './cableKind';
import type { DeviceType, PortRef } from './types';

/** How each case is called in the list of answers that are remembered. */
export const CASES: Record<JoinCase, string> = {
  'cage-jack': 'An SFP port and an RJ45 port',
  'jack-fibre': 'An RJ45 port and a fibre port',
  'cage-cage': 'Two ports for modules',
  'cage-fibre': 'A port for a module and a fibre port',
  'wide-cage': 'A QSFP port and an SFP port',
  'fibre-modes': 'Single-mode and multimode fibre',
  'fan-out': 'An MPO port and a port for one pair of fibres',
  'coax-plugs': 'Two kinds of coax port',
};

export interface ConverterPort {
  name: string;
  kind: string;
  speed: string;
}

/** One way to join two ports. */
export interface Way {
  /** The word the file keeps for an answer that is remembered. */
  key: string;
  title: string;
  /** One line: what it means, and its limits. */
  says: string;
  /** Modules to put in the two ports, by their order. */
  modules: [string | undefined, string | undefined];
  /** What the cable is, where its ends don't tell. */
  kind?: 'dac' | 'aoc' | 'breakout' | 'coax';
  /** A small device with a port for each side. */
  converter?: [ConverterPort, ConverterPort];
  /** Another free port that fits as it is, and whose end it replaces. */
  port?: { end: 0 | 1; at: PortRef };
  /** The longest run it is made for, in metres. */
  reachM?: number;
}

export interface Between {
  case: JoinCase;
  /** One sentence on why a plain cable doesn't do. */
  why: string;
  ways: Way[];
  /** A cable alone would be wrong; otherwise there is only a choice of what kind it is. */
  needed: boolean;
}

export type Answer =
  /** `caution`: the plug goes in, and still something is wrong. */
  | { is: 'fits'; caution?: string }
  | ({ is: 'between' } & Between)
  | { is: 'no'; why: string };

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const speedWords = (g: number) => (g < 1 ? `${Math.round(g * 1000)} Mb/s` : `${g}G`);

function cautionFor(ends: readonly [PortAt, PortAt], kinds: readonly [Connector, Connector]): string | undefined {
  // A panel hands anything on, and an outlet in a wall is one too.
  const isNetwork = (i: 0 | 1) => (kinds[i].is === 'rj45' || kinds[i].is === 'network') && !['patch-panel', 'generic'].includes(ends[i].device.type);
  const meets = (is: Connector['is']) => (kinds[0].is === is && isNetwork(1)) || (kinds[1].is === is && isNetwork(0));
  if (meets('console')) return 'The plug fits, but one of the two is a console port, for setting up a device. No network goes through it.';
  const speaksPhone: DeviceType[] = ['ip-phone', 'modem', 'isp'];
  // These have no type of their own here, so a file from the desktop app opens them as generic; their name still tells.
  const namedPhone = (d: PortAt['device']) => d.type === 'generic' && /\b(?:ip-?)?pbx\b|\bphone system|\bdslam|\b(?:door ?phone|intercom)/i.test(d.name ?? '');
  if (meets('phone') && !ends.some((e) => speaksPhone.includes(e.device.type) || namedPhone(e.device)))
    return 'The plug fits, but one of the two is a telephone port. No network goes through it, and a ringing line can harm a network port.';
  const bare = ends.map(bareConnector);
  if (bare.every((c) => c.is === 'cage') && !!(bare[0] as { fc?: boolean }).fc !== !!(bare[1] as { fc?: boolean }).fc)
    return 'The plug fits, but one of the two is a Fibre Channel port and the other is not said to be. Fibre Channel and Ethernet don’t speak to each other.';
  // Said by whoever wrote the kind of the port, and never guessed.
  const passive = (p: PortAt) => /passive\s*poe|poe\s*[(,]?\s*passive/i.test(p.iface.kind ?? '');
  if (passive(ends[0]) !== passive(ends[1]) && !/poe/i.test((passive(ends[0]) ? ends[1] : ends[0]).iface.kind ?? ''))
    return 'The plug fits, but one of the two gives passive PoE: its power is always on, and can harm a port that isn’t made for it.';
  return undefined;
}

/** The whole answer for two ports. `lengthM` puts what reaches far enough first. */
export function answer(a: PortAt, b: PortAt, lengthM?: number): Answer {
  const why = misfit(a, b);
  if (why) return { is: 'no', why };
  const kinds = [connector(a), connector(b)] as const;
  const rule = ruleFor(...kinds);
  if (rule === 'fits' || rule === 'never') {
    const caution = cautionFor([a, b], kinds);
    return { is: 'fits', ...(caution ? { caution } : {}) };
  }
  const ways = waysFor(rule, kinds, [portGig(a), portGig(b)]);
  // What reaches far enough before what doesn't. A length that isn't known changes nothing.
  if (lengthM !== undefined) {
    const short = (w: Way) => Number(w.reachM !== undefined && w.reachM < lengthM);
    ways.sort((x, y) => short(x) - short(y));
  }
  return { is: 'between', case: rule, needed: isNeeded(rule), why: whyOf(rule, [called(a), called(b)], kinds), ways };
}

function whyOf(rule: JoinCase, [a, b]: readonly [string, string], [x, y]: readonly [Connector, Connector]): string {
  const start = `${cap(a)} is ${describe(x)} and ${b} is ${describe(y)}`;
  switch (rule) {
    case 'cage-jack': return `${start}. An SFP port is empty until a module is in it, so an RJ45 plug has nothing to go in.`;
    case 'jack-fibre': return `${start}. One is copper and the other is light, so no one cable joins them.`;
    case 'cage-cage': return `${start}. Both are empty until a module or a cable with its own plugs is in them.`;
    case 'cage-fibre': return `${start}. A module in ${x.is === 'fibre' ? b : a} turns the signal into light.`;
    case 'wide-cage': return `${start}. A QSFP plug is wider and has four lanes, and an SFP plug has one.`;
    case 'fibre-modes': return `${start}. The two kinds of glass have cores of different widths, so light doesn’t pass from one to the other as it should.`;
    case 'fan-out': return `${start}. MPO has many fibres in one plug, and the other has one pair.`;
    case 'coax-plugs': return `${start}. The plugs are different.`;
  }
}

/** The kinds of glass a port can take, the likely one first. */
function glassOf(kinds: readonly Connector[]): FibreMode[] {
  const known = kinds.map((k) => (k.is === 'fibre' ? k.mode : undefined)).find(Boolean);
  return known ? [known] : ['multimode', 'single-mode'];
}

/** The fastest module for a cage at no more than a speed, for a kind of glass, with a plug if one is asked for. */
function optic(cage: Connector, most: number, mode: FibreMode, plug?: FibrePlug): PortModule | undefined {
  const own = cage.is === 'cage' ? Math.max(cage.size ? CAGE_GIG[cage.size] : 10, cage.fc ? 16 : 0) : cage.is === 'wide-cage' ? (cage.size ? WIDE_GIG[cage.size] : 100) : 0;
  if (!own) return undefined;
  const fitting = PORT_MODULES.filter((m) => goesIn(m, cage) && m.gives.is === 'fibre' && m.gives.mode === mode && (!plug || (plug === 'MPO') === (m.gives.plug === 'MPO')));
  const by = (list: PortModule[], better: (x: number, y: number) => boolean) => list.reduce<PortModule | undefined>((best, m) => (!best || better(m.gig, best.gig) ? m : best), undefined);
  return by(fitting.filter((m) => m.gig <= (most || own)), (x, y) => x > y) ?? by(fitting, (x, y) => x < y);
}

function opticsWay(modules: [PortModule | undefined, PortModule | undefined], mode: FibreMode, uneven: string, fans: boolean): Way {
  const multi = mode === 'multimode';
  const used = modules.filter((m) => m !== undefined);
  const slow = used.reduce((x, y) => (y.gig < x.gig ? y : x));
  const reach = multi ? reachM('om4', slow.gig) : slow.singleM;
  return {
    key: multi ? 'optics-multi' : 'optics-single',
    title: `Fibre, ${mode}`,
    says: `${used.length === 1 ? 'A module in the port and a fibre cord' : 'A module at each end and a fibre cord'} (${multi ? 'OM4' : 'OS2'})${reach ? `, for up to ${metres(reach)}` : ''}.${fans ? ' The cord fans out from the MPO port.' : ''}${uneven}`,
    modules: [modules[0]?.key, modules[1]?.key],
    ...(fans ? { kind: 'breakout' as const } : {}),
    ...(reach ? { reachM: reach } : {}),
  };
}

const boxSpeed = (gig: number) => (gig >= 10 ? '10G' : '1G');
const jackPort = (gig: number): ConverterPort => ({ name: 'RJ45', kind: 'RJ45', speed: boxSpeed(gig) });
const glassPort = (gig: number, mode: FibreMode, plug: FibrePlug): ConverterPort => {
  const name = `${plug === 'MPO' ? 'LC' : plug} ${mode}`;
  return { name, kind: name, speed: boxSpeed(gig) };
};

function waysFor(rule: JoinCase, kinds: readonly [Connector, Connector], speeds: readonly [number, number]): Way[] {
  const slower = speeds[0] && speeds[1] ? Math.min(...speeds) : 0;
  // What each end can do on its own, for an end that says nothing about its speed.
  const either = slower || speeds[0] || speeds[1];
  const uneven = slower && speeds[0] !== speeds[1] ? ` It runs at ${speedWords(slower)} if both devices allow that.` : '';
  const first = <T>(at: 0 | 1, v: T): [T | undefined, T | undefined] => (at === 0 ? [v, undefined] : [undefined, v]);
  const none: [undefined, undefined] = [undefined, undefined];

  switch (rule) {
    case 'cage-jack': {
      const at = kinds[0].is === 'cage' ? 0 : 1;
      const cage = kinds[at] as Extract<Connector, { is: 'cage' }>;
      const fast = (either || 10) >= 10 && cage.size !== 'SFP';
      const copper = (ten: boolean): Way => ({
        key: ten ? 'copper-10g' : 'copper-1g',
        title: ten ? 'Copper module, 10G' : 'Copper module, 1G',
        says: ten
          ? 'A module with an RJ45 jack, then an ordinary cable. It reaches 30 m over Cat 6A and runs hot, so leave the port beside it free in a full switch.'
          : 'A module with an RJ45 jack, then an ordinary cable of up to 100 m. In a faster port it runs at 1G, if the device allows that.',
        modules: first(at, ten ? '10gbase-t' : '1000base-t'),
        reachM: ten ? 30 : 100,
      });
      const gig = fast ? 10 : 1;
      const m = optic(cage, gig, 'multimode', 'LC');
      const [jack, glass] = [jackPort(gig), glassPort(gig, 'multimode', 'LC')];
      return [
        ...(fast ? [copper(true)] : []),
        copper(false),
        ...(m
          ? [{
              key: 'converter',
              title: 'Media converter',
              says: 'A small box that turns fibre into copper. It needs a module in the port, a fibre cord and power of its own. Use it for a long run.',
              modules: first(at, m.key),
              converter: (at === 0 ? [glass, jack] : [jack, glass]) as [ConverterPort, ConverterPort],
              reachM: reachM('om4', m.gig),
            }]
          : []),
      ];
    }
    case 'jack-fibre': {
      const at = kinds[0].is === 'fibre' ? 0 : 1;
      const f = kinds[at] as Extract<Connector, { is: 'fibre' }>;
      const gig = either || 1;
      const [jack, glass] = [jackPort(gig), glassPort(gig, f.mode ?? 'multimode', f.plug ?? 'LC')];
      return [{
        key: 'converter',
        title: 'Media converter',
        says: 'A small box with an RJ45 port and a fibre port. It needs power of its own, and the box at the other end of the fibre has to be of the same speed and kind.',
        modules: none,
        converter: at === 0 ? [glass, jack] : [jack, glass],
      }];
    }
    case 'cage-cage': {
      const fc = kinds.map((k) => k.is === 'cage' && !!k.fc);
      const reach = reachM('dac', either);
      const out: Way[] = [];
      if (!fc.some(Boolean)) {
        out.push(
          { key: 'dac', title: 'Direct-attach cable (DAC)', says: `One copper cable with both plugs on it. The cheapest and coolest, usually for up to ${metres(reach ?? 5)}.${uneven}`, modules: none, kind: 'dac', ...(reach ? { reachM: reach } : {}) },
          { key: 'aoc', title: 'Active optical cable (AOC)', says: `One thin fibre cable with both plugs on it, for longer runs in a room. It is replaced as a whole.${uneven}`, modules: none, kind: 'aoc', reachM: 100 },
        );
      }
      for (const mode of glassOf(kinds)) {
        const [x, y] = [optic(kinds[0], slower, mode), optic(kinds[1], slower, mode)];
        if (x && y) out.push(opticsWay([x, y], mode, uneven, false));
      }
      return fc[0] === fc[1] ? out : out.map((w) => ({ ...w, says: `${w.says} One of the two is Fibre Channel, so check that the other is too.` }));
    }
    case 'cage-fibre': {
      const at = kinds[0].is === 'fibre' ? 1 : 0;
      const f = kinds[1 - at] as Extract<Connector, { is: 'fibre' }>;
      return glassOf(kinds).flatMap((mode) => {
        const same = optic(kinds[at], slower, mode, f.plug);
        if (same) return [opticsWay(first(at, same), mode, '', false)];
        // No module has that plug, so the cord fans out.
        const other = optic(kinds[at], slower, mode);
        return other ? [opticsWay(first(at, other), mode, '', true)] : [];
      });
    }
    case 'wide-cage': {
      const at = kinds[0].is === 'wide-cage' ? 0 : 1;
      const lane = speeds[at] ? (speeds[at] >= 400 ? 100 : speeds[at] / 4) : 0;
      const small = speeds[1 - at]!;
      const gig = lane && small ? Math.min(lane, small) : lane || small;
      const reach = reachM('breakout', gig);
      const osfp = kinds.some((k) => k.is === 'wide-cage' && k.size === 'OSFP');
      return [
        { key: 'breakout', title: 'Breakout cable, 1 to 4', says: `One QSFP plug and four SFP plugs, so up to four ports share this one. The device has to be set to split the port. Usually up to ${metres(reach ?? 5)}.`, modules: none, kind: 'breakout', ...(reach ? { reachM: reach } : {}) },
        ...(osfp
          ? []
          : [{ key: 'adapter', title: 'QSFP to SFP adapter', says: 'An adapter in the QSFP port that takes one SFP plug, then a direct-attach cable. It uses the whole port for one connection.', modules: first(at, findModule('qsfp-sfp-adapter')!.key), kind: 'dac' as const, reachM: reachM('dac', gig) }]),
      ];
    }
    case 'fibre-modes': {
      const [x, y] = kinds.map((k) => (k.is === 'fibre' ? glassPort(either || 1, k.mode ?? 'multimode', k.plug ?? 'LC') : glassPort(1, 'multimode', 'LC'))) as [ConverterPort, ConverterPort];
      return [{ key: 'converter', title: 'Fibre mode converter', says: 'A small box with a port for each kind of glass and power of its own. A plain cord between the two loses most of the light.', modules: none, converter: [x, y] }];
    }
    case 'fan-out':
      return [{ key: 'fan-out', title: 'Fan-out cord', says: 'An MPO plug at one end and single pairs at the other. One MPO port serves several of them.', modules: none, kind: 'breakout' }];
    case 'coax-plugs':
      return [{ key: 'lead', title: 'Coax lead with both plugs', says: 'A lead made with one plug of each kind, or a plain lead and an adapter. Check that both ends have the same impedance, 50 or 75 ohm.', modules: none, kind: 'coax' }];
  }
}

/** Saying what the cable is settles these, as nothing goes in a port. */
const BY_CABLE: readonly JoinCase[] = ['wide-cage', 'fan-out', 'coax-plugs'];
/** Whether a cable that is there leaves nothing to ask: nothing is needed, or its kind says what is used. */
export const isSettled = (b: Between, kind: string | undefined): boolean => !b.needed || (BY_CABLE.includes(b.case) && !!kind);
