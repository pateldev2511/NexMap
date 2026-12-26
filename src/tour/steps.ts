/**
 * What the tours say, what they point at, and what they wait for. A tour is data: a new one is a
 * list of steps here, a sample in sample.ts, and marks on whatever it points at that has none.
 */
import type { ActName } from './acts';
import type { Facts } from './facts';
import type { TourKey } from './tour';

/** What a step can point at, by the marks that are in the page. A test fails when one is gone. */
export const TARGETS = {
  device: '[data-canvas-surface] g[data-id][role="button"]',
  switch: '[data-library-item="switch"]',
  'library-toggle': '[data-tour="library-toggle"]',
  'inspector-toggle': '[data-tour="inspector-toggle"]',
  connect: '[data-tour="tool-connect"]',
  checks: '[data-tab="validation"]',
  test: '[data-tour="test"]',
  more: '[data-tour="more"]',
  finding: '[data-finding]',
  'ip-plan': '[data-tab="ipplan"]',
  gateway: 'input[aria-label="Gateway"]',
  gear: '[data-dev-id]',
  'gear-switch': '[data-gear="sw-24"]',
  'gear-toggle': '[data-tour="rack-library-toggle"]',
  'details-toggle': '[data-tour="rack-details-toggle"]',
  'rack-pane-library': '[data-tour="rack-pane-library"]',
  'rack-pane-rack': '[data-tour="rack-pane-rack"]',
  'rack-pane-inspect': '[data-tour="rack-pane-inspect"]',
  cable: '[data-tour="rack-cable"]',
  rear: '[data-tour="rack-rear"]',
  feeds: '[data-tour="rack-feeds"]',
  /** One that takes a module; acts.ts says which. */
  port: '[data-port]',
  'ports-open': '[data-tour="ports-open"]',
  'hardware-tab': '[data-tour="rack-tab-hardware"]',
  'add-part': '[data-tour="parts-add"]',
  question: '[data-testid="join-window"] [role="dialog"]',
  'first-answer': '[data-testid="join-window"] [data-way]',
  key: '[data-tour="cable-key"]',
  'key-toggle': '[data-tour="cable-key"] > [aria-expanded]',
  kind: '[data-tour="cable-key"] [data-family]',
} as const;
export type Target = keyof typeof TARGETS;

/** What is said to a mouse, and to a finger. */
export type Words = string | { mouse: string; touch: string };

export interface Step {
  /** The first of these that is on the screen counts. */
  at: readonly Target[];
  /** Next to it, or at a side, because what is to do is on the drawing. */
  stands: 'beside' | 'away';
  title: string;
  /** One short sentence. */
  text: Words;
  /** Something to try, after which the tour goes on by itself. */
  try?: {
    words: Words | ((now: Facts) => Words);
    done: (was: Facts, now: Facts) => boolean;
    act: ActName;
    /** What it says when that is done, for as long as it takes to read. */
    reply: Words;
  };
  /** Opens what it points at, if that may be closed. */
  ready?: ActName;
  /** It is about a window that lies over the design. When that is closed, the tour goes on. */
  within?: 'port-editor' | 'join-window';
  /** There is nothing for it to point at. */
  skip?: (now: Facts) => boolean;
  /** What its button says and does in place of Done. */
  last?: { label: string; act: ActName };
}

export interface Tour {
  name: string;
  side: 'network' | 'rack';
  steps: readonly Step[];
}

const DIAGRAM: Tour = {
  name: 'Welcome to NexMap',
  side: 'network',
  steps: [
    {
      at: ['device'],
      stands: 'beside',
      title: 'Here is a network to begin with',
      text: 'It is yours to change, and Undo takes anything back.',
      try: {
        words: { mouse: 'Click this one to see all about it on the right.', touch: 'Tap this one to choose it.' },
        done: (was, now) => now.selected > 0 && was.selected === 0,
        act: 'chooseDevice',
        reply: { mouse: 'There it is, on the right: its name, its address and its ports.', touch: 'Its name, address and ports are in the Inspector, at the top right.' },
      },
      ready: 'chooseNothing',
      skip: (now) => now.devices === 0,
    },
    {
      at: ['switch', 'library-toggle'],
      stands: 'beside',
      title: 'Add something',
      text: 'Everything you can draw is in this list.',
      try: {
        words: { mouse: 'Drag a switch onto the drawing, or click it.', touch: 'Tap the switch.' },
        done: (was, now) => now.devices > was.devices,
        act: 'addSwitch',
        reply: 'Nicely placed.',
      },
      ready: 'openLibrary',
    },
    {
      at: ['connect'],
      stands: 'away',
      title: 'Plug it in',
      text: { mouse: 'Connections are drawn with this tool, or with the key C.', touch: 'Connections are drawn with this tool.' },
      try: {
        words: (now) =>
          now.devices < 2
            ? 'Add one more device, choose this tool, and press one and then the other.'
            : { mouse: 'Choose it, then click one device and another.', touch: 'Choose it, then tap one device and another.' },
        done: (was, now) => now.links > was.links,
        act: 'connectDevices',
        reply: 'Connected.',
      },
      ready: 'readyToConnect',
    },
    {
      at: ['checks'],
      stands: 'beside',
      title: 'NexMap checks while you draw',
      text: 'What it finds is counted here, often with a button that puts it right.',
      try: {
        words: { mouse: 'Click it to see the list.', touch: 'Tap it to see the list.' },
        done: (was, now) => now.checksOpen && !was.checksOpen,
        act: 'openChecks',
        reply: 'Each line leads to what it is about.',
      },
      ready: 'closeChecks',
    },
    {
      at: ['test'],
      stands: 'away',
      title: 'Break something, safely',
      text: 'A stress test shows who is cut off when a device fails.',
      try: {
        words: { mouse: 'Choose Test, then click a device to switch it off.', touch: 'Choose it, then tap a device to switch it off.' },
        done: (was, now) => now.failed > was.failed,
        act: 'failDevice',
        reply: 'Whatever turned red has lost its way out. Good to know beforehand.',
      },
      ready: 'closeChecks',
    },
    {
      at: ['more'],
      stands: 'beside',
      title: 'You know your way around',
      text: 'Everything else is in here, and so is this tour. To practise, take the Guided example under New.',
      ready: 'closeChecks',
    },
  ],
};

const RACKS: Tour = {
  name: 'Welcome to the racks',
  side: 'rack',
  steps: [
    {
      at: ['gear'],
      stands: 'beside',
      title: 'This is a rack, seen from the front',
      text: 'Gear can be dragged to another place, and it only goes where it fits.',
      try: {
        words: { mouse: 'Click this one to see what it is.', touch: 'Tap this one to choose it.' },
        done: (was, now) => now.selected > 0 && was.selected === 0,
        act: 'chooseGear',
        reply: { mouse: 'What it is, its power and its ports are on the right.', touch: 'What it is, its power and its ports are under Inspect.' },
      },
      ready: 'chooseNoGear',
      skip: (now) => now.devices === 0,
    },
    {
      at: ['gear-switch', 'gear-toggle', 'rack-pane-library'],
      stands: 'away',
      title: 'Put something in',
      text: 'The free places light up while you carry it.',
      try: {
        words: { mouse: 'Drag this switch into the rack.', touch: 'Tap this switch, then a free place in the rack.' },
        done: (was, now) => now.devices > was.devices,
        act: 'mountGear',
        reply: 'It fits.',
      },
      ready: 'openGear',
    },
    {
      at: ['cable'],
      stands: 'away',
      title: 'Now the cables',
      text: { mouse: 'With this tool, or the key C, any device is a place to begin.', touch: 'With this tool, any device is a place to begin.' },
      try: {
        words: { mouse: 'Choose it, then click one device and another.', touch: 'Choose it, then tap one device and another.' },
        done: (was, now) => now.cables > was.cables,
        act: 'cablePorts',
        reply: 'Plugged in, with a length that reaches.',
      },
      ready: 'showRack',
    },
    {
      at: ['rear'],
      stands: 'away',
      title: 'Walk round to the back',
      text: 'That is where the power supplies are, and most of the mess.',
      try: {
        words: 'Choose Rear.',
        done: (was, now) => now.fromBehind && !was.fromBehind,
        act: 'turnRack',
        reply: 'Much tidier than in real life.',
      },
      ready: 'oneRack',
    },
    {
      at: ['feeds'],
      stands: 'away',
      title: 'Pull the plug',
      text: 'NexMap shows what goes dark when a power feed fails.',
      try: {
        words: 'Choose “If feed A fails” in this list. Nothing real is harmed.',
        done: (was, now) => now.feedFailed && !was.feedFailed,
        act: 'failFeed',
        reply: 'What went dark needs a second supply, on the other feed.',
      },
      ready: 'allRacks',
    },
    {
      at: ['more'],
      stands: 'beside',
      title: 'The rack is yours',
      text: 'Everything else is in here, and so is this tour. Export handoff turns the rack into drawings and lists.',
      ready: 'mendFeed',
    },
  ],
};

/** What came with 0.13.0. */
const CABLES: Tour = {
  name: 'Ports, parts and cables',
  side: 'rack',
  steps: [
    {
      at: ['ports-open', 'rack-pane-inspect'],
      stands: 'beside',
      title: 'See what a device is made of',
      text: 'This is a sample to play with, so nothing here touches your own designs.',
      try: {
        words: { mouse: 'Click it to open the ports and parts of this server.', touch: 'Tap it to open the ports and parts of this server.' },
        done: (was, now) => now.partsOpen && !was.partsOpen,
        act: 'openParts',
        reply: 'Here are its front and its back.',
      },
      ready: 'chooseServer',
    },
    {
      at: ['add-part'],
      stands: 'beside',
      title: 'Build it like the real one',
      text: 'Supplies, cards and ports go on the front and the back, and can be dragged about.',
      try: {
        words: 'Choose any part from this list.',
        done: (was, now) => now.parts > was.parts,
        act: 'addPart',
        reply: 'It is on the device at once, and Undo takes it off.',
      },
      ready: 'openParts',
      within: 'port-editor',
    },
    {
      at: ['port'],
      stands: 'away',
      title: 'Two ports that do not match',
      text: 'The one in the ring takes a module, and a plain network cable does not go in by itself.',
      try: {
        words: 'Drag from it to a network port on another device.',
        done: (was, now) => now.asking || now.cables > was.cables,
        act: 'joinUnlike',
        reply: 'And here comes the question.',
      },
      ready: 'readyToJoin',
    },
    {
      at: ['question'],
      stands: 'beside',
      title: 'What goes in between?',
      text: 'What you choose is in the parts to buy too, so nobody finds out on the day.',
      try: {
        words: 'Take the first answer, or another you like better.',
        done: (was, now) => now.cables > was.cables && !now.asking,
        act: 'answer',
        reply: 'Done, and the module is on the list.',
      },
      ready: 'joinUnlike',
      within: 'join-window',
    },
    {
      at: ['key'],
      stands: 'beside',
      title: 'Every kind of cable looks like itself',
      text: 'The key names those in view, and shows, dims or hides each.',
      try: {
        words: 'Press one of them to dim it.',
        done: (was, now) => now.quieted !== was.quieted,
        act: 'dimKind',
        reply: 'Press it again to hide it, and once more to bring it back.',
      },
      ready: 'readyForKey',
    },
  ],
};

/** The guided example of the start screen: one mistake to put right. */
const REPAIR: Tour = {
  name: 'Guided example',
  side: 'network',
  steps: [
    {
      at: ['finding'],
      stands: 'beside',
      title: 'One thing is wrong here',
      text: 'The way out of the office is an address in another network, so nobody gets out.',
      try: {
        words: 'Press the finding to open the field.',
        done: (_, now) => now.atGateway || now.gatewayRight,
        act: 'openFinding',
        reply: '',
      },
    },
    {
      at: ['gateway', 'ip-plan'],
      stands: 'beside',
      title: 'Put it right',
      text: 'The way out is the router, and its address is 192.0.2.1.',
      try: {
        words: 'Type 192.0.2.1 as the gateway of Office LAN.',
        done: (_, now) => now.gatewayRight,
        act: 'putGatewayRight',
        reply: '',
      },
    },
    {
      at: ['checks'],
      stands: 'beside',
      title: 'Fixed',
      text: 'The check finds nothing any more. It runs like this while you draw, in every project.',
      last: { label: 'Start my own project', act: 'ownProject' },
    },
  ],
};

export const TOURS: Record<TourKey, Tour> = { diagram: DIAGRAM, racks: RACKS, cables: CABLES, repair: REPAIR };
