/**
 * Modules that go into a cage: what each one turns the port into, how fast and how far. A port
 * records the one that is in it as `Interface.module`: the key here, or somebody's own words.
 * Each is a kind, and no maker's product. The desktop app has the same list and keys.
 *
 * Sources:
 *  - Copper: IEEE 802.3ab (1000BASE-T, 100 m). 10GBASE-T modules reach 30 m over Cat 6A and
 *    draw up to 2.5 W, more than the 1.5 W of SFF-8431 power level II: Cisco SFP-10G-T-X, data
 *    sheet c78-455693 and Q&A c67-743938.
 *  - Fibre: IEEE 802.3z (1000BASE-SX, -LX), 802.3ae (10G), 802.3by and 802.3cc (25G), 802.3cd
 *    (50G, 200GBASE-SR4), 802.3ba and 802.3bm (40G, 100G), 802.3bs, 802.3cm and 802.3cu (400G).
 *    Fibre Channel: FC-PI-5 (16G) and FC-PI-6 (32G).
 *  - Cages: SFF-8431 and SFF-8402 (SFP), SFF-8636 (QSFP), the QSFP-DD and OSFP agreements.
 *    QSFP-DD ports take QSFP modules; OSFP ports don't.
 */
import { bareConnector, CAGE_GIG, WIDE_GIG, type CageSize, type Connector, type FibreMode, type FibrePlug, type PortAt, type WideSize } from './portFit';
import type { Interface } from './types';

export interface PortModule {
  key: string;
  /** As in a parts list. */
  name: string;
  /** The cage it is made for. */
  body: CageSize | WideSize;
  /** What a cable then has to fit. */
  gives: Connector;
  gig: number;
  /** Over single-mode fibre, in metres. For other cables cableKind.ts knows. */
  singleM?: number;
}

const glass = (plug: FibrePlug, mode: FibreMode): Connector => ({ is: 'fibre', plug, mode });
const [lcMulti, lcSingle, mpoMulti, mpoSingle] = [glass('LC', 'multimode'), glass('LC', 'single-mode'), glass('MPO', 'multimode'), glass('MPO', 'single-mode')];
const make = (key: string, name: string, body: PortModule['body'], gives: Connector, gig: number, singleM?: number): PortModule => ({ key, name, body, gives, gig, ...(singleM ? { singleM } : {}) });

export const PORT_MODULES: readonly PortModule[] = [
  make('1000base-t', 'SFP copper module, 1G (1000BASE-T)', 'SFP', { is: 'rj45' }, 1),
  make('10gbase-t', 'SFP+ copper module, 10G (10GBASE-T)', 'SFP+', { is: 'rj45' }, 10),
  make('1000base-sx', 'SFP module, 1G short range (1000BASE-SX)', 'SFP', lcMulti, 1),
  make('1000base-lx', 'SFP module, 1G long range (1000BASE-LX)', 'SFP', lcSingle, 1, 5000),
  make('10gbase-sr', 'SFP+ module, 10G short range (10GBASE-SR)', 'SFP+', lcMulti, 10),
  make('10gbase-lr', 'SFP+ module, 10G long range (10GBASE-LR)', 'SFP+', lcSingle, 10, 10_000),
  make('25gbase-sr', 'SFP28 module, 25G short range (25GBASE-SR)', 'SFP28', lcMulti, 25),
  make('25gbase-lr', 'SFP28 module, 25G long range (25GBASE-LR)', 'SFP28', lcSingle, 25, 10_000),
  make('50gbase-sr', 'SFP56 module, 50G short range (50GBASE-SR)', 'SFP56', lcMulti, 50),
  make('50gbase-lr', 'SFP56 module, 50G long range (50GBASE-LR)', 'SFP56', lcSingle, 50, 10_000),
  make('40gbase-sr4', 'QSFP+ module, 40G short range (40GBASE-SR4)', 'QSFP+', mpoMulti, 40),
  make('40gbase-lr4', 'QSFP+ module, 40G long range (40GBASE-LR4)', 'QSFP+', lcSingle, 40, 10_000),
  make('100gbase-sr4', 'QSFP28 module, 100G short range (100GBASE-SR4)', 'QSFP28', mpoMulti, 100),
  make('100gbase-lr4', 'QSFP28 module, 100G long range (100GBASE-LR4)', 'QSFP28', lcSingle, 100, 10_000),
  make('200gbase-sr4', 'QSFP56 module, 200G short range (200GBASE-SR4)', 'QSFP56', mpoMulti, 200),
  make('200gbase-fr4', 'QSFP56 module, 200G long range (200GBASE-FR4)', 'QSFP56', lcSingle, 200, 2000),
  make('400gbase-sr8', 'QSFP-DD module, 400G short range (400GBASE-SR8)', 'QSFP-DD', mpoMulti, 400),
  make('400gbase-dr4', 'QSFP-DD module, 400G to 500 m (400GBASE-DR4)', 'QSFP-DD', mpoSingle, 400, 500),
  make('400gbase-fr4', 'QSFP-DD module, 400G long range (400GBASE-FR4)', 'QSFP-DD', lcSingle, 400, 2000),
  make('400gbase-sr8-osfp', 'OSFP module, 400G short range (400GBASE-SR8)', 'OSFP', mpoMulti, 400),
  make('400gbase-fr4-osfp', 'OSFP module, 400G long range (400GBASE-FR4)', 'OSFP', lcSingle, 400, 2000),
  make('16gfc-sw', 'SFP+ module, 16G Fibre Channel, short wave', 'SFP+', lcMulti, 16),
  make('16gfc-lw', 'SFP+ module, 16G Fibre Channel, long wave', 'SFP+', lcSingle, 16, 10_000),
  make('32gfc-sw', 'SFP28 module, 32G Fibre Channel, short wave', 'SFP28', lcMulti, 32),
  make('32gfc-lw', 'SFP28 module, 32G Fibre Channel, long wave', 'SFP28', lcSingle, 32, 10_000),
  make('qsfp-sfp-adapter', 'QSFP to SFP adapter', 'QSFP+', { is: 'cage' }, 25),
];

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const BY_WORD = new Map(PORT_MODULES.flatMap((m) => [[plain(m.key), m], [plain(m.name), m]] as const));
/** The module some words name, by its key, its name or its standard. */
export const findModule = (text: string | undefined): PortModule | undefined => (typeof text === 'string' && text ? BY_WORD.get(plain(text)) : undefined);

/** What a port takes with this in it. One from elsewhere ("SFP-10G-SR") is read by its words. */
export function inPort(text: string): Connector | undefined {
  const known = findModule(text);
  if (known) return known.gives;
  const has = (re: string) => new RegExp(`(?:^|[^a-z0-9])(?:${re})(?:$|[^a-z0-9])`, 'i').test(text);
  if (/base-t|rj-?45/i.test(text) || has('t|tx|copper')) return { is: 'rj45' };
  if (has('sr4|sr8|sr10')) return mpoMulti;
  if (has('psm4|dr4')) return mpoSingle;
  if (has('srl?|sx|swl?')) return lcMulti;
  return has('lr4?|lx|lh|er4?|zr|lwl?|fr4|cwdm4|bx|bidi') ? lcSingle : undefined;
}

const isSmall = (b: string): b is CageSize => b in CAGE_GIG;
const isFc = (m: PortModule) => m.key.includes('gfc');

/** Whether it goes in a cage and can work there. */
export function goesIn(m: PortModule, cage: Connector): boolean {
  if (cage.is === 'cage') return isSmall(m.body) && isFc(m) === !!cage.fc && (!cage.size || CAGE_GIG[m.body] <= CAGE_GIG[cage.size]);
  if (cage.is !== 'wide-cage' || isSmall(m.body)) return false;
  if (m.body === 'OSFP') return !cage.size || cage.size === 'OSFP';
  return !cage.size || (cage.size !== 'OSFP' && WIDE_GIG[m.body] <= WIDE_GIG[cage.size]);
}

/** Those that go in a port, the ones made for its cage first. */
export function modulesForPort(p: PortAt): PortModule[] {
  const bare = bareConnector(p);
  const own = (m: PortModule) => (bare.is === 'cage' || bare.is === 'wide-cage') && bare.size === m.body;
  const fitting = PORT_MODULES.filter((m) => goesIn(m, bare));
  return [...fitting.filter(own), ...fitting.filter((m) => !own(m))];
}

/** What a list calls the module in a port: its name, or the words somebody gave it. */
export const moduleName = (i: Pick<Interface, 'module'>): string => findModule(i.module)?.name ?? i.module?.trim() ?? '';

const CAGE_BY_GIG: Record<number, string> = { 1: 'SFP', 10: 'SFP+', 25: 'SFP28', 50: 'SFP56', 40: 'QSFP+', 100: 'QSFP28', 200: 'QSFP56', 400: 'QSFP-DD' };

/**
 * What a device or another program says a port is: "10/100/1000BaseTX", "SFP-10G-SR", "Not
 * Present", or a type of NetBox such as "10gbase-x-sfpp" and "iec-60320-c14". Nothing for words
 * that don't say it: a guess would stop somebody from drawing a cable that is there.
 */
export function readMedia(text: string | undefined, gig = 0): Pick<Interface, 'kind' | 'module'> | undefined {
  const t = text?.trim() ?? '';
  if (!t || t.length > 80) return undefined;
  if (/^(?:not present|no (?:transceiver|xcvr|module|gbic)|sfpabsent|empty)$/i.test(t)) return { kind: CAGE_BY_GIG[gig] ?? 'SFP' };
  const iec = /^iec-60320-(c\d{1,2})$/i.exec(t);
  if (iec) return { kind: iec[1]!.toUpperCase() };
  const stack = /^cisco-(stackwise(?:-\d+)?|flexstack(?:-plus)?)$/i.exec(t);
  if (stack) return { kind: stack[1]!.replace(/stackwise/i, 'StackWise').replace(/flexstack/i, 'FlexStack') };
  // NetBox names the cage after an x: the module is not said.
  const cage = /^\d+(?:\.\d+)?gbase-x-(sfpp|sfp28|sfp56|sfp|qsfpp|qsfp28|qsfp56|qsfpdd|osfp)$/i.exec(t);
  if (cage) return { kind: { sfp: 'SFP', sfpp: 'SFP+', sfp28: 'SFP28', sfp56: 'SFP56', qsfpp: 'QSFP+', qsfp28: 'QSFP28', qsfp56: 'QSFP56', qsfpdd: 'QSFP-DD', osfp: 'OSFP' }[cage[1]!.toLowerCase()] };
  const inCage = /sfp|gbic|xfp/i.test(t);
  const g = gig || Number(/(\d+)\s*g/i.exec(t)?.[1] ?? 0) || (/1000/.test(t) ? 1 : 0);
  if (/base-?tx?\b|base-?t\b/i.test(t)) return inCage ? { kind: CAGE_BY_GIG[g] ?? 'SFP', module: g >= 10 ? '10gbase-t' : '1000base-t' } : { kind: 'RJ45' };
  const optic = inPort(t.replace(/base-?([slez])/i, 'base-$1'));
  if (optic?.is !== 'fibre') return undefined;
  const plug = PORT_MODULES.find((m) => m.gives === optic && m.gig === g && !m.key.includes('fc'));
  return { kind: /qsfp/i.test(t) && g < 40 ? 'QSFP+' : CAGE_BY_GIG[g] ?? 'SFP', module: plug?.key ?? t };
}
