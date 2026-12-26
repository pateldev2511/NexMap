/** What the steps of a tour open first, and do for someone who would rather watch or cannot drag. */
import { runRackAction, joinPorts } from '@/rack/rackCommands';
import { deviceLayout, freshLayout } from '@/rack/deviceLayouts';
import { GUIDED_EXAMPLE } from '@/model/templates';
import { isParked } from '@/model/parked';
import { nearestFreeU } from '@/rack/rackModel';
import { useProjectStore } from '@/store/projectStore';
import { requestDialog } from '@/ui/appEvents';
import { pairOfPorts } from './sample';
import { TARGETS, type Target } from './steps';

const store = useProjectStore.getState;

/** A port that takes a module, with one on another device that needs something in between. */
function unlikePort(): string {
  const at = pairOfPorts(true)?.[0];
  return at ? `[data-port="${at.deviceId}:${at.ifaceId}"]` : 'none';
}

/** What is on the screen of a target. Of several, the one nearest the middle of the drawing. */
export function findTarget(names: readonly Target[]): HTMLElement | SVGElement | null {
  for (const name of names) {
    const all = [...document.querySelectorAll<HTMLElement | SVGElement>(name === 'port' ? unlikePort() : TARGETS[name])].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && (el.checkVisibility?.({ visibilityProperty: true }) ?? true);
    });
    if (all.length < 2) {
      if (all[0]) return all[0];
      continue;
    }
    const off = (el: Element) => {
      const r = el.getBoundingClientRect();
      return Math.hypot(r.x + r.width / 2 - window.innerWidth / 2, r.y + r.height / 2 - window.innerHeight / 2);
    };
    return all.reduce((a, b) => (off(b) < off(a) ? b : a));
  }
  return null;
}

/** A press on a real button, unless what it opens is open already. */
function press(name: Target, unless?: string): void {
  if (unless && document.querySelector(unless)) return;
  document.querySelector<HTMLElement>(TARGETS[name])?.click();
}

/** Put a value in a field as if it was chosen or typed there, so that React hears of it. */
function put(el: HTMLSelectElement | HTMLInputElement | null, value: string): void {
  if (!el) return;
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}
const field = (name: Target) => document.querySelector<HTMLSelectElement>(TARGETS[name]);

const isNarrow = () => window.matchMedia('(max-width: 900px)').matches;
/** The panel at a side of the diagram, which covers the drawing in a narrow window. */
function panel(name: 'library-toggle' | 'inspector-toggle', open: boolean): void {
  const toggle = document.querySelector<HTMLElement>(TARGETS[name]);
  if (toggle && (toggle.getAttribute('aria-pressed') === 'true') !== open) toggle.click();
}
/** On a narrow screen the racks show one of their three parts at a time. */
const pane = (name: 'rack-pane-library' | 'rack-pane-rack' | 'rack-pane-inspect') => press(name, `${TARGETS[name]}[aria-selected="true"]`);

function calm(): void {
  store().setFlowMode(false);
  store().setMode('select');
  press('checks', '[data-tab="validation"][aria-expanded="false"]');
  if (isNarrow()) {
    panel('library-toggle', false);
    panel('inspector-toggle', false);
  }
}

const server = () => store().devicesAll().find((d) => d.type === 'server' && d.ru != null);
const closeWindow = () => {
  for (const id of ['port-editor', 'join-window'])
    document.querySelector<HTMLElement>(`[data-testid="${id}"]`)?.closest<HTMLElement>('[class*="overlay"], [data-testid="join-window"]')?.click();
};
const mends = () => {
  const feeds = field('feeds');
  if (feeds?.value.startsWith('fail-')) put(feeds, 'gear');
};

export const ACTS = {
  // The diagram
  chooseNothing() {
    calm();
    store().select([]);
  },
  chooseDevice() {
    const id = findTarget(['device'])?.getAttribute('data-id');
    if (id) store().select([id]);
  },
  openLibrary() {
    calm();
    panel('library-toggle', true);
  },
  addSwitch() {
    store().summonDevice('switch', { connect: false });
    if (isNarrow()) panel('library-toggle', false);
  },
  readyToConnect() {
    calm();
    store().select([]);
  },
  connectDevices() {
    const s = store();
    const drawn = () => store().devicesAll().filter((d) => !isParked(d));
    if (drawn().length < 2) s.summonDevice('end-user', { connect: false });
    const count = (id: string) => store().linksAll().filter((l) => l.sourceId === id || l.targetId === id).length;
    const joined = (a: string, b: string) => store().linksAll().some((l) => (l.sourceId === a && l.targetId === b) || (l.sourceId === b && l.targetId === a));
    // The one just added is the last without a connection. It goes to the busiest switch or router.
    const all = drawn();
    const from = all.filter((d) => count(d.id) === 0).at(-1) ?? all.at(-1);
    const to = all.filter((d) => d !== from && !joined(d.id, from!.id)).sort((a, b) => count(b.id) - count(a.id))[0];
    if (from && to) s.connect(from.id, to.id);
    s.setMode('select');
  },
  closeChecks: calm,
  openChecks: () => press('checks', '[data-tab="validation"][aria-expanded="true"]'),
  failDevice() {
    const s = store();
    s.setFlowMode(true);
    const count = (id: string) => s.linksAll().filter((l) => l.sourceId === id || l.targetId === id).length;
    const busiest = s.devicesAll().filter((d) => !['isp', 'cloud'].includes(d.type) && !isParked(d)).sort((a, b) => count(b.id) - count(a.id))[0];
    if (busiest) s.toggleFlowFailed(busiest.id);
  },

  // The racks
  chooseNoGear() {
    pane('rack-pane-rack');
    store().select([]);
  },
  chooseGear() {
    const id = findTarget(['gear'])?.getAttribute('data-dev-id');
    if (id) store().select([id]);
  },
  openGear() {
    if (isNarrow()) pane('rack-pane-library');
    else press('gear-toggle', `${TARGETS['gear-toggle']}[aria-pressed="true"]`);
  },
  mountGear() {
    const s = store();
    const layout = deviceLayout('switch-24')!;
    for (const rack of s.racksAll()) {
      const slot = { ruSpan: 1, mount: 'rack', side: 'front', bay: 'full', depth: 'full' } as const;
      const ru = nearestFreeU(rack, s.devicesAll(), 1, rack.ruHeight);
      if (ru == null) continue;
      const { parts, interfaces } = freshLayout(layout);
      s.mountNewDevice('switch', { name: 'New switch', parts, interfaces, watts: layout.watts }, rack.id, { ...slot, ru });
      break;
    }
    pane('rack-pane-rack');
  },
  showRack: () => pane('rack-pane-rack'),
  cablePorts() {
    const pair = pairOfPorts(false);
    if (pair) joinPorts(...pair);
  },
  oneRack() {
    pane('rack-pane-rack');
    if (field('cable')?.getAttribute('aria-pressed') === 'true') runRackAction('cable-tool');
    runRackAction('view-single');
  },
  turnRack: () => press('rear', '[data-tour="rack-rear"][aria-pressed="true"]'),
  allRacks() {
    pane('rack-pane-rack');
    runRackAction('view-row');
  },
  failFeed: () => put(field('feeds'), 'fail-a'),
  mendFeed: mends,

  // Ports, parts and cables
  chooseServer() {
    closeWindow();
    runRackAction('view-single');
    const d = server();
    if (d) store().select([d.id]);
    if (isNarrow()) pane('rack-pane-inspect');
    else press('details-toggle', `${TARGETS['details-toggle']}[aria-pressed="true"]`);
    requestAnimationFrame(() => press('hardware-tab')); // it comes with the device
  },
  openParts() {
    const d = server();
    if (d && !document.querySelector('[data-testid="port-editor"]')) requestDialog({ dialog: 'ports', deviceId: d.id });
  },
  addPart: () => put(field('add-part'), 'nic-2-sfpp'),
  readyToJoin() {
    closeWindow();
    pane('rack-pane-rack');
    runRackAction('view-single');
    if (document.querySelector('[data-tour="rack-rear"][aria-pressed="true"]')) runRackAction('flip-face');
    store().select([]);
  },
  joinUnlike() {
    if (document.querySelector('[data-testid="join-window"]')) return;
    closeWindow();
    const pair = pairOfPorts(true);
    if (pair) joinPorts(...pair);
  },
  answer: () => press('first-answer'),
  readyForKey() {
    closeWindow();
    pane('rack-pane-rack');
    press('key-toggle', `${TARGETS['key-toggle']}[aria-expanded="true"]`);
  },
  dimKind: () => press('kind'),

  // The guided example
  openFinding: () => press('finding'),
  putGatewayRight() {
    press('ip-plan', '[data-tab="ipplan"][aria-expanded="true"]');
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const input = document.querySelector<HTMLInputElement>(TARGETS.gateway);
        put(input, GUIDED_EXAMPLE.fixedGateway);
        store().endEdit();
      }),
    );
  },
  ownProject: () => requestDialog({ dialog: 'new' }),
} satisfies Record<string, () => void>;

export type ActName = keyof typeof ACTS;
