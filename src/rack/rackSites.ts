/**
 * Whole sites to start from: several racks, each in its room, joined by the cables that run
 * between the rooms. All names in them are invented.
 */
import type { RackTemplate, TemplateCables, TemplateDevice, TemplateRack } from './rackTemplates';

const DATA = '#2563eb';
const UPLINK = '#f59e0b';
const SERVER = '#16a34a';
const EDGE = '#dc2626';
const WIFI = '#7c3aed';
/** What a fixed wall cabinet is usually rated to carry. */
const WALL_KG = 60;

const at = (ru: number, presetKey: string, name: string, catalogId?: string): TemplateDevice =>
  ({ ru, presetKey, name, ...(catalogId ? { catalogId } : {}) });
const panel = (ru: number, name: string) => at(ru, 'patch-24', name, 'panduit-24');
const manager = (ru: number, name: string) => at(ru, 'cable-mgr', name);
const access = (ru: number, name: string) => at(ru, 'sw-24', name, 'netgear-gs724t');
const smallUps = (name: string) => at(1, 'ups', name, 'cyberpower-or600');

const patch = (from: TemplateCables['from'], to: TemplateCables['to'], count: number, color: string): TemplateCables =>
  ({ from, to, count, color });
const tie = (from: TemplateCables['from'], to: TemplateCables['to'], count: number, metres: number): TemplateCables =>
  ({ from, to, count, color: UPLINK, metres });

type Path = NonNullable<TemplateRack['area']>['path'];
const wall = (units: string, name: string, path: Path, note: string, devices: TemplateDevice[]): TemplateRack =>
  ({ name, rackPresetId: `wall-${units}`, maxWeightKg: WALL_KG, area: { path, note }, devices });

const COMPANY = ['Mill Lane office', 'building'] as const;
const OFFICE = ['Quayside House', 'building'] as const;
const SHOP = ['Lark Street shop', 'building'] as const;
const SCHOOL = ['Hazel Grove School', 'building'] as const;
const YARD = ['Kestrel Yard', 'building'] as const;
const WORKS = ['Anvil Works', 'building'] as const;
const TOWER = ['Lantern Court', 'building'] as const;
const CENTRE = ['Northfield data centre', 'building'] as const;

/** A full cabinet that stands in a room, or in a row of one, with a power strip at its back. */
const floor = (name: string, path: Path, note: string, devices: TemplateDevice[]): TemplateRack => ({
  name, rackPresetId: 'std-42u', area: { path, note },
  devices: [...devices, { ru: 1, presetKey: 'pdu-full', name: `pdu-${name.toLowerCase().replace(/\W+/g, '-')}`, side: 'rear', bay: 'right' }],
});

/** The two wall cabinets of one office floor: one for the desks, one for doors, cameras and Wi-Fi. */
const upstairs = (n: number, name: string): TemplateRack[] => {
  const path = [TOWER, [name, 'floor'], [`${name} cupboard`, 'room']] as const;
  return [
    wall('12u', `Desks ${n}`, path, `By the lift on the ${name.toLowerCase()}. The front desk has the key.`, [
      at(12, 'fiber', `fibre-${n}`), panel(11, `panel-${n}`), manager(10, `cm-${n}`), access(9, `desks-${n}`), smallUps(`ups-${n}a`),
    ]),
    wall('9u', `Building ${n}`, path, '', [
      panel(9, `panel-${n}b`), manager(8, `cm-${n}b`), access(7, `building-${n}`), smallUps(`ups-${n}b`),
    ]),
  ];
};
const upstairsCables = (n: number): TemplateCables[] => [
  tie(['fibre-1', 2 * n - 3], [`fibre-${n}`, 1], 2, 12 + n * 4),
  patch([`fibre-${n}`, 1], [`desks-${n}`, 23], 2, UPLINK),
  patch([`panel-${n}`, 1], [`desks-${n}`, 1], 18, DATA),
  patch([`panel-${n}b`, 1], [`building-${n}`, 1], 10, WIFI),
  patch([`desks-${n}`, 22], [`building-${n}`, 22], 1, UPLINK),
];

/** A rack of servers with its own switch at the top. */
const compute = (name: string, path: Path, note: string, n: number): TemplateRack =>
  floor(name, path, note, [
    at(42, 'sw-48', `tor-${n}`, 'arista-7050sx3-48'), manager(41, `cm-${n}`),
    ...[38, 36, 34, 32].map((ru, i) => at(ru, 'server-2u', `host-${n}${i + 1}`, i % 2 ? 'dell-r750' : 'hpe-dl380-g11')),
    at(28, 'storage', `disks-${n}`, 'dell-me5024'),
  ]);
const computeCables = (n: number): TemplateCables[] => [
  ...[1, 2, 3, 4].map((i) => patch([`host-${n}${i}`, 1], [`tor-${n}`, i * 2 - 1], 2, SERVER)),
  patch([`disks-${n}`, 1], [`tor-${n}`, 11], 2, SERVER),
];

export const SITE_TEMPLATES: readonly RackTemplate[] = [
  {
    id: 'site-company',
    tier: 'site',
    label: 'Small company, two rooms',
    hint: 'A floor rack in the server room and a small one on the wall at reception',
    racks: [
      {
        name: 'Main rack',
        rackPresetId: 'std-24u-deep',
        area: { path: [COMPANY, ['Server room', 'room']], note: 'The key is in the safe at reception.' },
        devices: [
          panel(24, 'panel-a'), manager(23, 'cm-a'), access(22, 'core-sw'),
          at(21, 'firewall', 'fw-01', 'forti-100f'), at(20, 'wlc', 'wifi-01', 'cisco-c9800-l'),
          at(18, 'server-1u', 'files-01', 'supermicro-5019d'), at(17, 'storage', 'backup-01', 'synology-rs422'),
          at(1, 'ups', 'ups-01', 'apc-srt2200'),
          { ru: 1, presetKey: 'pdu-full', name: 'pdu-01', side: 'rear', bay: 'right' },
        ],
      },
      wall('6u', 'Reception', [COMPANY, ['Reception', 'room']], 'Behind the front desk. Staffed from 08:00 to 18:00.', [
        panel(6, 'panel-r'), manager(5, 'cm-r'), access(4, 'reception-sw'), smallUps('ups-r'),
      ]),
    ],
    cables: [
      patch(['panel-a', 1], ['core-sw', 1], 14, DATA),
      patch(['files-01', 1], ['core-sw', 17], 2, SERVER),
      patch(['backup-01', 1], ['core-sw', 19], 2, SERVER),
      patch(['wifi-01', 1], ['core-sw', 21], 1, WIFI),
      patch(['fw-01', 2], ['core-sw', 22], 1, EDGE),
      patch(['panel-a', 23], ['core-sw', 23], 2, UPLINK),
      tie(['panel-a', 23], ['panel-r', 23], 2, 32),
      patch(['panel-r', 23], ['reception-sw', 23], 2, UPLINK),
      patch(['panel-r', 1], ['reception-sw', 1], 6, DATA),
    ],
  },
  {
    id: 'site-server-room',
    tier: 'site',
    label: 'Server room with three racks',
    hint: 'Three racks side by side in the server room, and a wall cabinet in the workshop',
    racks: [
      floor('Network', [WORKS, ['Server room', 'room']], 'The works office has the key. Keep the door shut for the cooling.', [
        at(42, 'fiber', 'fibre-1'), at(41, 'patch-48', 'panel-1', 'panduit-48'), manager(40, 'cm-1'),
        at(39, 'sw-48', 'core-1', 'arista-7050sx3-48'), manager(38, 'cm-2'), at(36, 'firewall', 'fw-1', 'palo-pa3220'), at(35, 'wlc', 'wifi-1', 'cisco-c9800-40'),
      ]),
      floor('Servers', [WORKS, ['Server room', 'room']], '', [
        ...[38, 36, 34].map((ru, i) => at(ru, 'server-2u', `host-${i + 1}`, 'dell-r750')),
      ]),
      floor('Storage', [WORKS, ['Server room', 'room']], '', [
        at(36, 'storage', 'disks-1', 'dell-me5024'), at(34, 'storage', 'backup-1', 'netapp-fas2750'), at(3, 'ups', 'ups-2', 'eaton-5px3000'),
      ]),
      wall('12u', 'Workshop', [WORKS, ['Workshop', 'room']], 'On the wall by the tool store. Dusty: change its filter in spring.', [
        at(12, 'fiber', 'fibre-w'), panel(11, 'panel-w'), manager(10, 'cm-w'), access(9, 'workshop-sw'), smallUps('ups-w'),
      ]),
    ],
    cables: [
      patch(['panel-1', 1], ['core-1', 1], 24, DATA),
      ...[1, 2, 3].map((i) => patch([`host-${i}`, 1], ['core-1', 23 + i * 2], 2, SERVER)),
      patch(['disks-1', 1], ['core-1', 33], 2, SERVER),
      patch(['backup-1', 1], ['core-1', 35], 2, SERVER),
      patch(['wifi-1', 1], ['core-1', 43], 1, WIFI),
      patch(['fw-1', 2], ['core-1', 44], 1, EDGE),
      patch(['core-1', 47], ['fibre-1', 1], 2, UPLINK),
      tie(['fibre-1', 1], ['fibre-w', 1], 2, 85),
      patch(['fibre-w', 1], ['workshop-sw', 23], 2, UPLINK),
      patch(['panel-w', 1], ['workshop-sw', 1], 14, DATA),
    ],
  },
  {
    id: 'site-tower',
    tier: 'site',
    label: 'Four floors, two cabinets on each',
    hint: 'A rack on the ground floor, and two wall cabinets in the cupboard of every floor above',
    racks: [
      floor('Main', [TOWER, ['Ground floor', 'floor'], ['Comms room', 'room']], 'Behind the front desk. Sign in with the caretaker.', [
        at(42, 'fiber', 'fibre-1'), manager(41, 'cm-1'), at(40, 'sw-48', 'core-1', 'arista-7050sx3-48'),
        at(38, 'firewall', 'fw-1', 'palo-pa3220'), at(37, 'wlc', 'wifi-1', 'cisco-c9800-40'), at(35, 'server-1u', 'files-1', 'supermicro-5019d'),
      ]),
      ...upstairs(2, 'First floor'), ...upstairs(3, 'Second floor'), ...upstairs(4, 'Third floor'),
    ],
    cables: [
      patch(['files-1', 1], ['core-1', 1], 2, SERVER),
      patch(['wifi-1', 1], ['core-1', 3], 1, WIFI),
      patch(['fw-1', 2], ['core-1', 4], 1, EDGE),
      patch(['core-1', 43], ['fibre-1', 1], 6, UPLINK),
      ...[2, 3, 4].flatMap(upstairsCables),
    ],
  },
  {
    id: 'site-halls',
    tier: 'site',
    label: 'Two halls with rows of racks',
    hint: 'A hall with two rows, a second hall, and the room where the lines come in',
    racks: [
      floor('A1', [CENTRE, ['Hall 1', 'room'], ['Row A', 'row']], 'Cold aisle between the rows. Badge and a visitor form.', [
        at(42, 'fiber', 'fibre-a'), manager(41, 'cm-a'), at(40, 'sw-48', 'core-a', 'arista-7050sx3-48'), at(38, 'firewall', 'fw-a', 'palo-pa3220'),
      ]),
      compute('A2', [CENTRE, ['Hall 1', 'room'], ['Row A', 'row']], '', 2),
      compute('B1', [CENTRE, ['Hall 1', 'room'], ['Row B', 'row']], '', 3),
      compute('B2', [CENTRE, ['Hall 1', 'room'], ['Row B', 'row']], '', 4),
      floor('C1', [CENTRE, ['Hall 2', 'room']], 'Half empty, for growth. Badge and a visitor form.', [
        at(42, 'fiber', 'fibre-c'), manager(41, 'cm-c'), at(40, 'sw-48', 'core-c', 'arista-7050sx3-48'),
      ]),
      compute('C2', [CENTRE, ['Hall 2', 'room']], '', 6),
      wall('12u', 'Lines in', [CENTRE, ['Entry room', 'room']], 'The lines of both carriers end here. Call the duty desk first.', [
        at(12, 'fiber', 'fibre-in'), manager(11, 'cm-in'), smallUps('ups-in'),
      ]),
    ],
    cables: [
      ...[2, 3, 4].map((n, i) => patch([`tor-${n}`, 47], ['core-a', 1 + i * 2], 2, UPLINK)),
      patch(['tor-6', 47], ['core-c', 1], 2, UPLINK),
      ...[2, 3, 4, 6].flatMap(computeCables),
      patch(['core-a', 41], ['fibre-a', 1], 4, UPLINK),
      patch(['core-c', 41], ['fibre-c', 1], 4, UPLINK),
      tie(['fibre-a', 1], ['fibre-c', 1], 4, 60),
      tie(['fibre-a', 9], ['fibre-in', 1], 2, 45),
      tie(['fibre-c', 9], ['fibre-in', 3], 2, 70),
    ],
  },
  {
    id: 'site-two-floors',
    tier: 'site',
    label: 'Office on two floors',
    hint: 'One wall cabinet on each floor, joined by two cables up the riser',
    racks: [
      wall('12u', 'Ground floor', [OFFICE, ['Ground floor', 'floor'], ['Comms cupboard', 'room']], 'Under the stairs. The caretaker has the key.', [
        panel(12, 'panel-g'), manager(11, 'cm-g'), access(10, 'sw-ground'),
        at(9, 'firewall', 'fw-01', 'forti-100f'), at(8, 'wlc', 'wifi-01', 'cisco-c9800-l'), at(6, 'storage', 'files-01', 'synology-rs422'),
        at(1, 'ups', 'ups-g', 'cyberpower-or1500'),
      ]),
      wall('9u', 'First floor', [OFFICE, ['First floor', 'floor'], ['Print room', 'room']], 'Over the paper store. Always open.', [
        panel(9, 'panel-f'), manager(8, 'cm-f'), access(7, 'sw-first'), smallUps('ups-f'),
      ]),
    ],
    cables: [
      patch(['panel-g', 1], ['sw-ground', 1], 16, DATA),
      patch(['files-01', 1], ['sw-ground', 19], 2, SERVER),
      patch(['wifi-01', 1], ['sw-ground', 21], 1, WIFI),
      patch(['fw-01', 2], ['sw-ground', 22], 1, EDGE),
      patch(['panel-g', 23], ['sw-ground', 23], 2, UPLINK),
      tie(['panel-g', 23], ['panel-f', 23], 2, 18),
      patch(['panel-f', 23], ['sw-first', 23], 2, UPLINK),
      patch(['panel-f', 1], ['sw-first', 1], 18, DATA),
    ],
  },
  {
    id: 'site-shop',
    tier: 'site',
    label: 'Shop with a back office',
    hint: 'The main cabinet on the back office wall, and a small one by the tills',
    racks: [
      wall('9u', 'Back office', [SHOP, ['Back office', 'room']], 'Ask the duty manager for the key.', [
        panel(9, 'panel-b'), manager(8, 'cm-b'), access(7, 'shop-sw'), at(6, 'firewall', 'fw-01', 'forti-100f'),
        at(4, 'storage', 'cctv-01', 'synology-rs422'), smallUps('ups-b'),
      ]),
      wall('6u', 'Tills', [SHOP, ['Shop floor', 'room']], 'Work on it before 09:00 or after 18:30.', [
        panel(6, 'panel-t'), manager(5, 'cm-t'), access(4, 'till-sw'), smallUps('ups-t'),
      ]),
    ],
    cables: [
      patch(['panel-b', 1], ['shop-sw', 1], 12, DATA),
      patch(['cctv-01', 1], ['shop-sw', 21], 1, SERVER),
      patch(['fw-01', 2], ['shop-sw', 22], 1, EDGE),
      patch(['panel-b', 23], ['shop-sw', 23], 2, UPLINK),
      tie(['panel-b', 23], ['panel-t', 23], 2, 24),
      patch(['panel-t', 23], ['till-sw', 23], 2, UPLINK),
      patch(['panel-t', 1], ['till-sw', 1], 4, DATA),
    ],
  },
  {
    id: 'site-school',
    tier: 'site',
    label: 'School with four rooms',
    hint: 'A comms room, and wall cabinets in the library, the science block and the sports hall',
    racks: [
      {
        name: 'Comms 1',
        rackPresetId: 'std-42u',
        area: { path: [SCHOOL, ['Comms room', 'room']], note: 'The site office has the key. No work during exams.' },
        devices: [
          at(42, 'fiber', 'fibre-1'), at(41, 'patch-48', 'panel-1', 'panduit-48'), manager(40, 'cm-1'),
          at(39, 'sw-48', 'main-sw', 'arista-7050sx3-48'), manager(38, 'cm-2'), at(36, 'sw-core', 'core-1', 'cisco-n9336c'),
          at(34, 'firewall', 'fw-1', 'palo-pa3220'), at(33, 'wlc', 'wifi-1', 'cisco-c9800-40'),
          at(30, 'server-1u', 'host-1', 'supermicro-5019d'), at(29, 'server-1u', 'host-2', 'supermicro-5019d'),
          at(26, 'storage', 'backup-1', 'dell-me5024'), at(1, 'ups', 'ups-1', 'eaton-5px3000'),
          { ru: 1, presetKey: 'pdu-full', name: 'pdu-1', side: 'rear', bay: 'right' },
        ],
      },
      wall('12u', 'Library', [SCHOOL, ['Library', 'room']], 'Behind the issue desk.', [
        at(12, 'fiber', 'fibre-l'), panel(11, 'panel-l'), manager(10, 'cm-l'), access(9, 'library-sw'), smallUps('ups-l'),
      ]),
      wall('15u', 'Science', [SCHOOL, ['Science block', 'room']], 'In the preparation room, over the sink.', [
        at(15, 'fiber', 'fibre-s'), at(14, 'patch-48', 'panel-s', 'panduit-48'), manager(13, 'cm-s'),
        at(12, 'sw-48', 'science-sw', 'ubnt-usw-pro-48'), manager(11, 'cm-s2'), smallUps('ups-s'),
      ]),
      wall('9u', 'Sports hall', [SCHOOL, ['Sports hall', 'room']], 'In the store room. Bring a ladder.', [
        at(9, 'fiber', 'fibre-h'), panel(8, 'panel-h'), manager(7, 'cm-h'), access(6, 'sports-sw'), smallUps('ups-h'),
      ]),
    ],
    cables: [
      patch(['panel-1', 1], ['main-sw', 1], 22, DATA),
      patch(['host-1', 1], ['main-sw', 37], 2, SERVER),
      patch(['host-2', 1], ['main-sw', 39], 2, SERVER),
      patch(['backup-1', 1], ['main-sw', 41], 2, SERVER),
      patch(['wifi-1', 1], ['main-sw', 43], 1, WIFI),
      patch(['fw-1', 2], ['main-sw', 44], 1, EDGE),
      patch(['main-sw', 45], ['fibre-1', 1], 4, UPLINK),
      tie(['fibre-1', 1], ['fibre-l', 1], 1, 65),
      tie(['fibre-1', 2], ['fibre-s', 1], 2, 140),
      tie(['fibre-1', 4], ['fibre-h', 1], 1, 210),
      patch(['fibre-l', 1], ['library-sw', 24], 1, UPLINK),
      patch(['fibre-s', 1], ['science-sw', 47], 2, UPLINK),
      patch(['fibre-h', 1], ['sports-sw', 24], 1, UPLINK),
      patch(['panel-l', 1], ['library-sw', 1], 16, DATA),
      patch(['panel-s', 1], ['science-sw', 1], 24, DATA),
      patch(['panel-h', 1], ['sports-sw', 1], 10, DATA),
    ],
  },
  {
    id: 'site-warehouse',
    tier: 'site',
    label: 'Warehouse and its office',
    hint: 'An open frame on the office wall, and two small cabinets among the shelves',
    racks: [
      wall('open-12u', 'Office frame', [YARD, ['Dispatch office', 'room']], 'Upstairs, over the loading bay. Locked at night.', [
        panel(12, 'panel-d'), manager(11, 'cm-d'), access(10, 'dispatch-sw'), at(9, 'firewall', 'fw-01', 'forti-100f'),
        at(8, 'wlc', 'wifi-01', 'cisco-c9800-l'), at(6, 'server-1u', 'stock-01', 'supermicro-5019d'), at(1, 'ups', 'ups-d', 'cyberpower-or1500'),
      ]),
      wall('6u', 'Aisle 4', [YARD, ['Warehouse', 'room']], 'Tell dispatch before you go in, and wear a hard hat.', [
        panel(6, 'panel-4'), manager(5, 'cm-4'), access(4, 'aisle-4-sw'), smallUps('ups-4'),
      ]),
      wall('6u', 'Aisle 12', [YARD, ['Warehouse', 'room']], '', [
        panel(6, 'panel-12'), manager(5, 'cm-12'), access(4, 'aisle-12-sw'), smallUps('ups-12'),
      ]),
    ],
    cables: [
      patch(['panel-d', 1], ['dispatch-sw', 1], 12, DATA),
      patch(['stock-01', 1], ['dispatch-sw', 17], 2, SERVER),
      patch(['wifi-01', 1], ['dispatch-sw', 19], 1, WIFI),
      patch(['fw-01', 2], ['dispatch-sw', 20], 1, EDGE),
      patch(['panel-d', 21], ['dispatch-sw', 21], 4, UPLINK),
      tie(['panel-d', 21], ['panel-4', 23], 2, 48),
      tie(['panel-d', 23], ['panel-12', 23], 2, 82),
      patch(['panel-4', 23], ['aisle-4-sw', 23], 2, UPLINK),
      patch(['panel-12', 23], ['aisle-12-sw', 23], 2, UPLINK),
      patch(['panel-4', 1], ['aisle-4-sw', 1], 5, WIFI),
      patch(['panel-12', 1], ['aisle-12-sw', 1], 5, WIFI),
    ],
  },
];
