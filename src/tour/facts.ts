/** What a person can do that a step waits for. A step compares what is with what was when it began. */
import { useProjectStore } from '@/store/projectStore';
import { GUIDED_EXAMPLE } from '@/model/templates';

export interface Facts {
  selected: number;
  devices: number;
  links: number;
  racks: number;
  cables: number;
  parts: number;
  /** Devices switched off in the stress test. */
  failed: number;
  checksOpen: boolean;
  partsOpen: boolean;
  /** The question what goes in between two ports is open. */
  asking: boolean;
  fromBehind: boolean;
  feedFailed: boolean;
  /** Kinds of cable that are dimmed or hidden. */
  quieted: number;
  /** The guided example: its gateway is where the cursor is, and it is right. */
  atGateway: boolean;
  gatewayRight: boolean;
  issues: number;
}

const has = (selector: string) => document.querySelector(selector) !== null;

export function readFacts(): Facts {
  const s = useProjectStore.getState();
  const devices = s.devicesAll();
  return {
    selected: s.selection.size,
    devices: devices.length,
    links: s.linksAll().length,
    racks: s.racksAll().length,
    cables: s.rackCablesAll().length,
    parts: devices.reduce((n, d) => n + (d.parts?.length ?? 0), 0),
    failed: s.flowFailed.length,
    checksOpen: has('[data-tab="validation"][aria-expanded="true"]'),
    partsOpen: has('[data-testid="port-editor"]'),
    asking: has('[data-testid="join-window"]'),
    fromBehind: has('[data-tour="rack-rear"][aria-pressed="true"]'),
    feedFailed: !!document.querySelector<HTMLSelectElement>('[data-tour="rack-feeds"]')?.value.startsWith('fail-'),
    quieted: document.querySelectorAll('[data-family][data-how="dim"], [data-family][data-how="hide"]').length,
    atGateway: document.activeElement?.getAttribute('aria-label') === 'Gateway',
    gatewayRight: s.subnetsAll().some((n) => n.name === GUIDED_EXAMPLE.name && n.gateway === GUIDED_EXAMPLE.fixedGateway),
    issues: s.issues.length,
  };
}
