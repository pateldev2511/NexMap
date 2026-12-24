/**
 * What the ports of a catalog model are really called. Library gear starts with one
 * generic scheme ("Gi1/0/1"), which reads wrong on a Juniper and makes its generated
 * configuration unusable. Only models whose naming is well known are listed; the rest
 * keep the generic names rather than a guess.
 */
import type { Interface } from '@/model/types';

interface PortScheme {
  /** Name of the i-th port, from 0. */
  name: (i: number) => string;
  /** Speed, where every data port runs at the same one and it isn't plain gigabit. */
  speed?: string;
}

const from = (prefix: string, first: 0 | 1, speed?: string): PortScheme => ({
  name: (i) => `${prefix}${i + first}`,
  ...(speed ? { speed } : {}),
});

const SCHEMES: Readonly<Record<string, PortScheme>> = {
  'cisco-n9336c': from('Ethernet1/', 1, '100G'),
  'arista-7050sx3-48': from('Ethernet', 1, '25G'),
  'juniper-ex4300-48t': from('ge-0/0/', 0),
  'hpe-aruba-6300m': from('1/1/', 1),
  'cisco-isr4331': from('Gi0/0/', 0),
  'cisco-asr1001x': from('Gi0/0/', 0),
  'juniper-mx204': from('xe-0/1/', 0, '10G'),
  'mikrotik-ccr2004': from('ether', 1),
  'palo-pa3220': from('ethernet1/', 1),
  'forti-100f': from('port', 1),
  'cisco-fpr1140': from('Ethernet1/', 1),
  'cisco-c9800-40': from('Te0/0/', 0, '10G'),
};

/** Names the library itself hands out; anything else was typed or imported by someone. */
const generic = (i: number) => [`Gi1/0/${i + 1}`, `Te1/${i + 1}`, `Hu1/0/${i + 1}`, `eth${i}`];

/**
 * The ports with the model's own names, or null when there is nothing to do: an unlisted
 * model, or any name that isn't one of ours, in which case the user's scheme stands.
 * Ids are kept, so cables and links stay attached.
 */
export function catalogPorts(ports: readonly Interface[], modelId: string): Interface[] | null {
  const scheme = Object.hasOwn(SCHEMES, modelId) ? SCHEMES[modelId]! : undefined;
  if (!scheme || ports.length === 0) return null;
  const schemes = Object.values(SCHEMES);
  const ours = ports.every((p, i) => generic(i).includes(p.name) || schemes.some((s) => s.name(i) === p.name));
  if (!ours) return null;
  const speeds = new Set(schemes.map((s) => s.speed));
  return ports.map((p, i) => {
    const next: Interface = { ...p, name: scheme.name(i) };
    // A speed left by another catalog model goes with it; one the user set stays.
    if (scheme.speed) next.speed = p.speed && !speeds.has(p.speed) ? p.speed : scheme.speed;
    return next;
  });
}
