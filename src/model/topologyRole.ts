/**
 * Where a device belongs: on the network diagram, only in its rack, or both. A rack holds
 * plenty that never joins the network (power strips, cable managers, blanking panels), and
 * nobody should have to draw links to those.
 *
 * Pure and derived: nothing is stored unless the user overrides the automatic answer with
 * `Device.topologyRole`. In the file `logical` is the network, `physical-only` the rack.
 */
import { isCableManager } from '@/rack/panelKind';
import type { Device } from './types';

export type Belongs = 'network' | 'rack' | 'both';

export type TopologyRoleInput = Pick<
  Device,
  'type' | 'name' | 'rackAccessory' | 'rackId' | 'interfaces' | 'topologyRole' | 'managementIp'
>;

export const BELONGS_LABEL: Record<Belongs, string> = {
  network: 'On the network',
  rack: 'Only in the rack',
  both: 'Both: network and rack',
};

const STORED: Record<Belongs, NonNullable<Device['topologyRole']>> = { network: 'logical', rack: 'physical-only', both: 'both' };

/** What the file says for a choice; null is "work it out". */
export const roleFor = (b: Belongs | null): Device['topologyRole'] => (b ? STORED[b] : undefined);

/** The choice somebody made, or null when it is worked out. Any other stored value is ignored. */
export function chosen(d: Pick<Device, 'topologyRole'>): Belongs | null {
  return (Object.keys(STORED) as Belongs[]).find((b) => STORED[b] === d.topologyRole) ?? null;
}

const hasAddress = (d: TopologyRoleInput) => !!d.managementIp?.trim() || !!d.interfaces?.some((i) => i.ip?.trim());

/**
 * Where a device belongs when nobody has said: power gear without an address, patch panels,
 * racks, cable managers and port-less rack fillers (blanking and brush panels, shelves) only in
 * the rack. Everything else is a network device, and one that is mounted is in both.
 */
export function worksOutAs(d: TopologyRoleInput): Belongs {
  const passive =
    (d.type === 'ups' && !hasAddress(d)) ||
    d.type === 'patch-panel' ||
    d.type === 'rack' ||
    isCableManager(d) ||
    (d.type === 'generic' && !!d.rackId && (d.interfaces?.length ?? 0) === 0);
  return passive ? 'rack' : d.rackId ? 'both' : 'network';
}

export const belongs = (d: TopologyRoleInput): Belongs => chosen(d) ?? worksOutAs(d);

/** True when the device is expected to have links in the network diagram. */
export const expectsLogicalLinks = (d: TopologyRoleInput): boolean => belongs(d) !== 'rack';
