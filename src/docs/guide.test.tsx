/**
 * The user guide in docs/guide covers what the app has. Every list here comes from the app
 * itself: the running dialogs, menus and palettes where that is possible, else the table or
 * the source the app reads. A feature that is added without a word in the guide fails here,
 * and the message says which page to edit.
 *
 * Also: every link, anchor, picture and menu entry of the guide resolves, the tables made
 * from the code are current, and the examples in it really import.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { App } from '@/App';
import { ACCENT_SWATCHES } from '@/lib/accent';
import { GUIDE } from '@/lib/links';
import { parseCsv } from '@/lib/csv';
import { parseNexText } from '@/lib/nextext';
import { FIELD_CHOICES } from '@/labels/labelContent';
import { CONFIG_SYNTAXES } from '@/io/deviceConfig';
import {
  autoMap,
  buildDevices,
  buildLinks,
  buildSubnets,
  buildVlans,
  detectCsvKind,
  DEVICE_FIELDS,
  LINK_FIELDS,
  unusedColumns,
} from '@/io/import/csvImport';
import { looksLikeNetbox, parseGraphml, parseNetboxJson, parseNmapXml, parseTopologyJson } from '@/io/import/graphImport';
import { readCommandOutput } from '@/io/import/mergePlan';
import { MAX_VISIO_DEVICES, MAX_VISIO_PAGES, MAX_VISIO_SHAPES } from '@/io/import/visioImport';
import { packageTextFiles } from '@/io/export/zip';
import { RULES_EXTENSION } from '@/io/rulesFile';
import { COLOUR_BY } from '@/model/colourBy';
import { BUILT_IN_INVARIANTS, MAX_RULE_MIN } from '@/model/invariants';
import { LOCATION_KINDS } from '@/model/location';
import { parseRuleIntent } from '@/model/ruleIntent';
import { DEVICE_TYPES, MAX_RACK_UNITS } from '@/model/schema';
import { buildTemplate } from '@/model/templates';
import { FAMILIES } from '@/model/cableKind';
import { PART_LABEL } from '@/model/parts';
import { NO_AREA } from '@/rack/areas';
import { COLOUR_SETTINGS } from '@/rack/cableColors';
import { DEVICE_LAYOUTS } from '@/rack/deviceLayouts';
import { LENGTH_UNKNOWN } from '@/rack/buildRackSvg';
import { WALL_PRESETS } from '@/rack/rackTypes';
import { LIMITS, MAX_NAME, MAX_NAMED } from '@/persistence/snapshotModel';
import { MIN_PASSWORD } from '@/persistence/vault';
import { MAX_QTY, parsePartsList } from '@/rack/partsList';
import { COLOR_BY_MODES } from '@/rack/rackColorBy';
import { rackPaletteCommands } from '@/rack/rackCommands';
import { SITE_LEVELS } from '@/model/sites';
import { BELONGS_LABEL } from '@/model/topologyRole';
import { FACINGS } from '@/rack/wall';
import { useProjectStore } from '@/store/projectStore';
import { AboutDialog } from '@/ui/dialogs/AboutDialog';
import { ExportDialog } from '@/ui/dialogs/ExportDialog';
import { ImportDialog } from '@/ui/dialogs/ImportDialog';
import { SettingsDialog } from '@/ui/dialogs/SettingsDialog';
import { ShortcutsDialog } from '@/ui/dialogs/ShortcutsDialog';
import { GROUPS } from '@/ui/LeftSidebar/libraryGroups';
import { guideTables, putTable } from './guideTables';

const DIR = 'docs/guide/';
const pages = new Map(
  readdirSync(DIR)
    .filter((f) => f.endsWith('.md'))
    .map((f) => [f, readFileSync(DIR + f, 'utf8')]),
);
const source = (path: string) => readFileSync(`src/${path}`, 'utf8');

/** Words as a reader sees them: no markup, straight quotes, one space, any case. */
const plain = (s: string) =>
  s
    .replace(/<\/?(?:kbd|picture|source|img)[^>]*>/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*`>\\]/g, ' ')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .toLowerCase();
const read = (page: string) => {
  const text = pages.get(page);
  if (text === undefined) throw new Error(`docs/guide/${page} is gone. If it moved, change this test.`);
  return plain(text);
};

/** Fail with one line for every name the page (or pages) does not mention. */
function covers(page: string, what: string, names: Iterable<string>, also: string[] = []): void {
  const text = [page, ...also].map(read).join(' ');
  const list = [...new Set(names)];
  expect(list.length, `no ${what} were found in the app: this test looks in the wrong place`).toBeGreaterThan(0);
  const missing = list.filter((n) => !text.includes(plain(n).trim()));
  if (missing.length)
    throw new Error(
      `The guide does not mention ${missing.length === 1 ? 'this' : 'these'} ${what}. ` +
        `Describe ${missing.length === 1 ? 'it' : 'them'} in docs/guide/${page}, by the name the app shows:\n` +
        missing.map((m) => `  - ${m}`).join('\n'),
    );
}

const project = () => useProjectStore.getState().loadDoc(buildTemplate('branch-office', '2026-01-01T00:00:00.000Z'));

/** The whole app, in one designer, past its start screens. */
async function openApp(mode: 'network' | 'rack') {
  localStorage.clear();
  localStorage.setItem('nexmap.mode', mode);
  localStorage.setItem('nexmap.lastVersion', '999.0.0'); // no notes about an update over it
  render(<App />);
  await screen.findByRole('button', { name: 'More actions' });
  act(project);
}
const press = (init: KeyboardEventInit) => fireEvent.keyDown(window, init);

/** What a palette row is called, without the hint beside it. */
const rowNames = () =>
  screen.getAllByRole('option').map((o) => o.querySelector('span:not([aria-hidden])')?.textContent?.trim() ?? '');

afterEach(cleanup);

describe('what the app offers is in the guide', () => {
  it('the top bar, the More menu and the panels', async () => {
    await openApp('network');
    const bar = within(screen.getByRole('banner'))
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-label') ?? b.textContent ?? '')
      // Named by what they do; the guide lists them with "Views" and "Command".
      .filter((n) => !/^(More actions|Save current view|Open command menu)$/.test(n));
    covers('the-screen.md', 'buttons of the top bar', bar);

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    const menu = within(screen.getByRole('menu')).getAllByRole('button').map((b) => b.textContent ?? '');
    covers('the-screen.md', 'entries of the More menu', menu.filter((m) => m !== 'Performance harness'));

    await screen.findByRole('button', { name: /^Inventory/ });
    const panels = [...source('ui/BottomPanel/BottomPanel.tsx').matchAll(/\{ key: '\w+', label: '([^']+)', count/g)].map((m) => m[1]!);
    covers('the-screen.md', 'panels', panels);
  });

  it('the canvas tools and the bar beside a selection', () => {
    const tools = [...source('canvas/CanvasToolbar.tsx').matchAll(/\{tool\('\w+', '\w+', '\w', '([^']+)'\)\}/g)].map((m) => m[1]!);
    covers('the-screen.md', 'canvas tools', [...tools, 'Blueprint view', 'Tidy up', 'Color by', 'TEST', 'Help']);
    const canvas = source('canvas/Canvas.tsx');
    const bar = [...canvas.matchAll(/\bicon\('([^']+)'/g)].map((m) => m[1]!);
    covers('arrange.md', 'buttons beside a selection', bar);
    const menus = [...canvas.matchAll(/\blabel: '([^']+)'/g)].map((m) => m[1]!).filter((m) => m !== 'Paste');
    covers('links.md', 'right-click entries', menus, ['arrange.md']);
    covers('notes.md', 'formatting buttons of a note', ['Bold', 'Italic', 'Code', 'Bulleted list', 'Numbered list', 'Code block', 'Attach leader', 'Detach leader']);
  });

  it('every command of the command palette', async () => {
    await openApp('network');
    act(() => {
      const s = useProjectStore.getState();
      s.toggleInvariant('every-device-addressed');
    });
    press({ key: 'k', ctrlKey: true });
    const dialog = await screen.findByRole('dialog', { name: 'Command palette' });
    expect(dialog).toBeTruthy();
    const counted = /\b\d+ /g;
    expect(screen.getAllByRole('option').length).toBeGreaterThan(80);
    const names = rowNames()
      // One pattern each in the guide: devices, examples, rules and rule fixes by name.
      .map((n) =>
        n
          .replace(/^Add (?:Router|Switch|Firewall|Server|AP|LB|Storage|PC|Cloud)$/, 'Add Router')
          .replace(/^Insert: .*/, 'Insert: Home Wi-Fi')
          .replace(/^(Declare rule|Retract rule|Lock in rule): .*/, '$1: …')
          .replace(/^Restore \d+ declared rules?$/, 'Restore … declared rules'),
      )
      .map((n) => (/^(Assign gateways|Resolve|Draw|Name|Prune|Clear|Fix all) \d/.test(n) ? n.replace(counted, '') : n));
    covers('command-palette.md', 'commands', names);
    // The Rack Designer's own.
    covers('command-palette.md', 'commands of the Rack Designer', rackPaletteCommands(true).map((c) => c.label));
  });

  it('every device', () => {
    expect(GROUPS.flatMap((g) => g.types).sort()).toEqual([...DEVICE_TYPES].sort());
    covers('devices.md', 'groups of the library', GROUPS.map((g) => g.name));
  });

  it('every field of the Inspector', () => {
    const inspector = source('ui/Inspector/Inspector.tsx');
    const cut = (from: string, to?: string) => inspector.slice(inspector.indexOf(from), to ? inspector.indexOf(to) : undefined);
    const fields = (code: string) => [...code.matchAll(/<Field label="([^"]+)"/g)].map((m) => m[1]!);
    covers('devices.md', 'fields of a device', fields(cut('function DeviceInspector', 'function LinkInspector')));
    covers('links.md', 'fields of a connection', fields(cut('function LinkInspector', 'function ObjectInspector')), []);
    covers('notes.md', 'fields of a note, zone or picture', fields(cut('function ObjectInspector', 'function ProjectInspector')));
  });

  it('every setting and its choices', () => {
    render(<SettingsDialog onClose={() => {}} />);
    const dialog = screen.getByRole('dialog');
    const code = source('ui/dialogs/SettingsDialog.tsx');
    const labels = [...code.matchAll(/^ {10}label: '([^']+)'/gm)].map((m) => m[1]!);
    for (const l of labels) expect(within(dialog).getAllByText(l).length, l).toBeGreaterThan(0);
    const sections = within(dialog).getAllByRole('heading', { level: 3 }).map((h) => h.textContent!);
    const choices = [...code.matchAll(/value: '[\w-]+'(?: as const)?, label: '([^']+)'/g)].map((m) => m[1]!);
    covers('settings.md', 'settings', [...sections, ...labels, ...choices, ...ACCENT_SWATCHES.map((a) => a.name)]);
  });

  it('every export format, its options and what is in the package', () => {
    project();
    render(<ExportDialog onClose={() => {}} />);
    const dialog = screen.getByRole('dialog');
    const formats = [...source('ui/dialogs/ExportDialog.tsx').matchAll(/\{ key: '[\w-]+', label: '([^']+)' \}/g)].map((m) => m[1]!);
    const options = new Set<string>();
    for (const f of formats) {
      fireEvent.click(within(dialog).getByRole('button', { name: f }));
      dialog.querySelectorAll('label').forEach((l) => options.add(l.firstChild?.nodeType === 3 ? l.textContent!.trim() : ''));
    }
    options.delete('');
    covers('export.md', 'export formats', formats);
    covers('export.md', 'export options', options);
    const doc = useProjectStore.getState().getDocument();
    const files = Object.keys(packageTextFiles({ doc: { ...doc, invariants: ['every-device-named'] }, projectName: 'x' }));
    covers('export.md', 'files of the ZIP package', [...files, 'diagram.svg', 'diagram.png', 'diagram.pdf']);
    const chapters = [...source('io/export/networkDoc.ts').matchAll(/title: '([A-Z][^']+)'/g)].map((m) => m[1]!);
    covers('export.md', 'chapters of the documentation', chapters);
  });

  it('every import format', () => {
    render(<ImportDialog onClose={() => {}} />);
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    const types = input.accept.split(',').filter((t) => t.startsWith('.'));
    covers('import.md', 'file types the Import window takes', types);
    // Everything it says it can read from a switch.
    fireEvent.click(screen.getByRole('button', { name: 'Paste command output' }));
    const commands = [...document.querySelector('details')!.textContent!.matchAll(/show [a-z]+(?: [a-z-]+)*?(?=,|\.|:| and |[A-Z]|$)/g)].map((m) => m[0].trim());
    covers('import-output.md', 'commands', [...commands, 'arp -a', 'ip neigh', 'lldpctl']);
  });

  it('every check, by its message', () => {
    // The longest piece of fixed text in each message, which is what a reader would look up.
    const fixed = (literal: string) =>
      literal
        .split(/\$\{(?:[^{}]|\{[^{}]*\})*\}/)
        .map((s) => s.replace(/\\/g, '').trim())
        .sort((a, b) => b.length - a.length)[0]!;
    const found: string[] = [];
    const grab = (path: string, key: string) => {
      const re = new RegExp(`code:\\s*'([\\w-]+)',(?:(?!code:)[\\s\\S])*?${key}:?\\s*(?:\\n\\s*)?(['\`])((?:(?!\\2)[\\s\\S])*)\\2`, 'g');
      for (const m of source(path).matchAll(re)) found.push(fixed(m[3]!));
    };
    grab('model/validate.ts', 'message');
    grab('lib/health.ts', 'message');
    const cabling = [...source('rack/rackHealth.ts').matchAll(/push\(\s*'rack-[\w-]+',\s*(['`])((?:(?!\1)[\s\S])*)\1/g)].map((m) => fixed(m[2]!));
    const pairs = [...source('model/validate.ts').matchAll(/[?:] `\$\{port\} ([^`$]+?)[.,;]/g)].map((m) => m[1]!);
    const codes = new Set([...(source('model/validate.ts') + source('lib/health.ts')).matchAll(/code: '([\w-]+)'/g)].map((m) => m[1]));
    expect(new Set(found).size + pairs.length, 'some check has a message this test cannot read').toBeGreaterThanOrEqual(codes.size - 2);
    const words = (s: string) => s.replace(/^\W+|[ —]+$/g, '').split(/ — |; |\. (?=[A-Z])/)[0]!;
    covers('findings.md', 'findings', [...found, ...pairs, ...cabling].map(words).filter((s) => s.length > 8));
  });

  it('every note of the path check and every verdict', () => {
    const code = source('sim/reachability.ts');
    const bits = [...code.matchAll(/text:\s*(?:\n\s*)?`((?:[^`\\]|\\.)*)`/g)].map((m) =>
      m[1]!
        .split(/\$\{(?:[^{}]|\{[^{}]*\})*\}/)
        .map((s) => s.trim())
        .sort((a, b) => b.length - a.length)[0]!,
    );
    const start = (s: string) => s.replace(/^[^a-z]*/i, '').split(/ — |, |\. |; /).sort((a, b) => b.length - a.length)[0]!;
    covers('failures.md', 'notes of the path check', bits.map(start).filter((s) => s.length > 6));
    const verdicts = [...source('ui/BottomPanel/ReachPanel.tsx').matchAll(/\{ label: '([^']+)', icon/g)].map((m) => m[1]!);
    covers('failures.md', 'verdicts', verdicts);
  });

  it('every rule', () => {
    covers('rules.md', 'built-in rules', BUILT_IN_INVARIANTS.map((r) => r.label));
    const kinds = [...source('ui/BottomPanel/BottomPanel.tsx').matchAll(/<option value="(?:connectivity|isolation|placement|count|naming)">([^<]+)</g)].map((m) => m[1]!);
    expect(kinds).toHaveLength(5);
    covers('rules.md', 'kinds of rule', kinds);
    covers('rules.md', 'file types for rules', [RULES_EXTENSION]);
  });

  it('every colouring, layer kind, version reason, label field and configuration', () => {
    covers('views.md', 'ways to colour the diagram', COLOUR_BY.map((c) => c.label));
    covers('racks.md', 'ways to colour a rack', COLOR_BY_MODES.map((c) => c.label));
    covers('places.md', 'kinds of place', LOCATION_KINDS);
    covers('areas.md', 'words for walls and rooms', ['On the floor', 'On a wall', 'How it is built', NO_AREA, LENGTH_UNKNOWN, 'New room…', 'One room', ...WALL_PRESETS.map((p) => `${p.ruHeight}U`)]);
    covers('areas.md', 'ways the ports of a bracket face', ['Ports face', ...FACINGS.map((f) => f.label)]);
    covers('sites.md', 'things that count as a site', SITE_LEVELS.map((l) => l.one));
    covers('devices.md', 'places where a device belongs', Object.values(BELONGS_LABEL));
    covers('versions.md', 'reasons a version is kept', [...source('persistence/snapshotModel.ts').matchAll(/^ {2}'?(?:auto|opened|before-[a-z]+)'?: '([^']+)'/gm)].map((m) => m[1]!));
    covers('cable-kinds.md', 'kinds of cable', Object.values(FAMILIES).map((f) => f.label));
    covers('cabling.md', 'connectors', ['RJ45', 'SFP28', 'SFP56', 'QSFP', 'OSFP', 'MPO', 'BNC', 'Stacking', 'RJ11']);
    covers('ports.md', 'parts of a device', Object.values(PART_LABEL).filter((l) => !['Ports', 'Empty bay', 'Storage adapter'].includes(l)));
    covers('ports.md', 'ready-made layouts', DEVICE_LAYOUTS.map((l) => l.label));
    covers('settings.md', 'colours of cables', Object.values(COLOUR_SETTINGS));
    covers('labels.md', 'fields of a label', Object.values(FIELD_CHOICES).flat().map((f) => f.label));
    covers('configurations.md', 'configuration syntaxes', CONFIG_SYNTAXES.flatMap((s) => [s.label, `.${s.ext}`]));
  });

  it('every suggestion and control of the Rack Designer', () => {
    const rack = source('rack/RackDesigner.tsx');
    const tabs = [...rack.matchAll(/\['(placement|hardware|power|cabling|asset)'/g)].map((m) => m[1]!);
    covers('racks.md', 'tabs of a device', tabs.length ? tabs : ['Placement', 'Hardware', 'Power', 'Cabling', 'Asset']);
    const titled = [...source('rack/rackInsights.ts').matchAll(/title:\s*(?:[^,]*\?\s*)?(?:\n\s*)?(['`])([^'`]+)\1/g)]
      .map((m) => m[2]!.replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, '…').split('…').map((s) => s.trim()).sort((a, b) => b.length - a.length)[0]!)
      .filter((s) => s.length > 5);
    covers('power.md', 'suggestions', titled);
    const exports = [...rack.slice(rack.indexOf('className={styles.exportPresetGrid}')).matchAll(/<b>([^<]+)<\/b>/g)].map((m) => m[1]!);
    covers('rack-lists.md', 'exports of a rack', exports);
  });

  it('the limits, with their numbers', () => {
    const n = (v: number) => v.toLocaleString('en-US');
    covers('limits.md', 'limits', [
      `1 to ${n(MAX_RACK_UNITS)} U`,
      `1 to ${MAX_RULE_MIN}`,
      `${n(MAX_VISIO_PAGES)} pages, ${n(MAX_VISIO_SHAPES)} shapes a page, ${n(MAX_VISIO_DEVICES)} devices`,
      `At least ${MIN_PASSWORD} characters`,
      `${LIMITS.maxAutomatic} for each project`,
      `${MAX_NAMED} for each project`,
      `${MAX_NAME} characters`,
      `Pieces in one line of a parts list | ${MAX_QTY}`,
    ]);
  });
});

describe('the app leads to the guide', () => {
  it.each([
    ['About', AboutDialog],
    ['the shortcuts window', ShortcutsDialog],
  ])('%s has a plain link that opens in a new tab', (_, Dialog) => {
    render(<Dialog onClose={() => {}} />);
    const link = screen.getByRole('link', { name: 'Read the guide' });
    expect(link).toHaveAttribute('href', GUIDE);
    expect(GUIDE).toBe('https://nexmap.xyz/docs/web/');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
  });
});

/** GitHub's anchors, which the website uses too. */
function anchors(markdown: string): Set<string> {
  const seen = new Map<string, number>();
  const out = new Set<string>();
  for (const m of markdown.replace(/^```[\s\S]*?^```/gm, '').matchAll(/^#{1,6} (.+)$/gm)) {
    const slug = m[1]!
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, '')
      .replace(/ /g, '-');
    const n = seen.get(slug) ?? 0;
    seen.set(slug, n + 1);
    out.add(n ? `${slug}-${n}` : slug);
  }
  return out;
}

/** Width and height of a WebP picture. */
function webpSize(path: string): { w: number; h: number } {
  const b = readFileSync(path);
  const kind = b.toString('latin1', 12, 16);
  if (kind === 'VP8X') return { w: b.readUIntLE(24, 3) + 1, h: b.readUIntLE(27, 3) + 1 };
  if (kind === 'VP8L') {
    const bits = b.readUInt32LE(21);
    return { w: (bits & 0x3fff) + 1, h: ((bits >> 14) & 0x3fff) + 1 };
  }
  return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
}

describe('the guide holds together', () => {
  const nav = JSON.parse(readFileSync(`${DIR}nav.json`, 'utf8')) as {
    title: string;
    version: string;
    sections: { title: string; pages: { file: string; title: string; summary: string }[] }[];
  };
  const listed = nav.sections.flatMap((s) => s.pages);
  const pictures = readdirSync(`${DIR}images`);

  it('nav.json has every page exactly once, and this version', () => {
    expect(listed.map((p) => p.file).sort(), 'docs/guide/nav.json').toEqual([...pages.keys()].sort());
    expect(nav.version, 'the version in docs/guide/nav.json').toBe(__APP_VERSION__);
    expect(nav.title).toBeTruthy();
    for (const p of listed) {
      expect(p.title, p.file).toBeTruthy();
      expect(p.summary, p.file).toMatch(/^[^.]+.*\.$/);
    }
  });

  it('every link, anchor and picture resolves', () => {
    const bad: string[] = [];
    const check = (file: string, text: string, dir: string) => {
      for (const m of text.replace(/^```[\s\S]*?^```/gm, '').matchAll(/\]\(([^)\s]+)\)|(?:src|srcset|href)="([^"]+)"/g)) {
        const target = m[1] ?? m[2]!;
        if (/^(https?|mailto):/.test(target)) continue;
        const [path, anchor] = target.split('#') as [string, string?];
        const full = path ? `${dir}${path}` : `${dir}${file}`;
        if (!existsSync(full)) bad.push(`${file}: ${target} does not exist`);
        else if (anchor && full.endsWith('.md') && !anchors(readFileSync(full, 'utf8')).has(anchor)) bad.push(`${file}: ${target} has no such heading`);
      }
    };
    for (const [file, text] of pages) check(file, text, DIR);
    check('README.md', readFileSync('docs/README.md', 'utf8'), 'docs/');
    check('README.md', readFileSync('README.md', 'utf8'), '');
    expect(bad).toEqual([]);
  });

  it('pictures are WebP for light and dark, small enough, described and used', () => {
    const all = [...pages.values()].join('\n');
    const problems: string[] = [];
    for (const f of pictures) {
      const path = `${DIR}images/${f}`;
      if (!all.includes(`images/${f}`)) problems.push(`${f} is not used by any page: delete it`);
      if (!/-(light|dark)\.webp$/.test(f)) problems.push(`${f} is not called …-light.webp or …-dark.webp`);
      if (statSync(path).size > 160_000) problems.push(`${f} is over 160 KB`);
      if (webpSize(path).w > 1600) problems.push(`${f} is wider than 1600 px`);
    }
    for (const [file, text] of pages)
      for (const m of text.matchAll(/<img [^>]*>/g))
        if ((/alt="([^"]*)"/.exec(m[0])?.[1] ?? '').length < 25) problems.push(`${file}: ${m[0]} needs a real description`);
    expect(problems).toEqual([]);
  });

  it('pages keep to what the website can show, and to a readable length', () => {
    const problems: string[] = [];
    for (const [file, text] of pages) {
      const prose = text.replace(/^```[\s\S]*?^```/gm, '').replace(/`[^`\n]*`/g, '');
      if ((prose.match(/^# /gm) ?? []).length !== 1) problems.push(`${file}: needs exactly one # heading`);
      const html = prose.match(/<(?!\/?(?:picture|source|img|kbd)\b)\/?[a-z][^>]*>|<!--/gi);
      if (html) problems.push(`${file}: raw HTML ${html[0]}`);
      const words = plain(text).split(' ').length;
      if (words < 400 || words > 2500) problems.push(`${file}: ${words} words; split it or join it with another page`);
      if (/<kbd>Ctrl<\/kbd>/.test(text) && !/<kbd>Cmd<\/kbd>/.test(text)) problems.push(`${file}: say once that Ctrl is Cmd on a Mac`);
    }
    expect(problems).toEqual([]);
  });

  it('the tables made from the code are current', () => {
    const old = guideTables().filter((t) => putTable(pages.get(t.page)!, t.heading, t.markdown) !== pages.get(t.page));
    expect(old.map((t) => `docs/guide/${t.page}: ${t.heading}`), 'run `npm run docs:tables`').toEqual([]);
  });
});

describe('the examples in the guide work', () => {
  const blocks = (page: string, lang: string) =>
    [...pages.get(page)!.matchAll(new RegExp(`^\`\`\`${lang}\\n([\\s\\S]*?)^\`\`\``, 'gm'))].map((m) => m[1]!);

  it('spreadsheets', () => {
    const samples = blocks('import-tables.md', 'csv').map((text) => ({ ...parseCsv(text) }));
    expect(samples.map((s) => detectCsvKind(s.headers))).toEqual(['devices', 'links', 'subnets', 'vlans']);
    const [d, l, s, v] = samples as [(typeof samples)[0], (typeof samples)[0], (typeof samples)[0], (typeof samples)[0]];
    const map = autoMap(d.headers, DEVICE_FIELDS);
    const devices = buildDevices(d.rows, map, 'layer');
    const links = buildLinks(l.rows, autoMap(l.headers, LINK_FIELDS), devices.devices, 'layer');
    expect([devices.warnings, links.warnings, buildSubnets(s.rows, s.headers).warnings, buildVlans(v.rows, v.headers).warnings].flat()).toEqual([]);
    expect(unusedColumns(d.headers, d.rows, map)).toEqual([]);
    expect(devices.devices).toHaveLength(3);
    expect(links.links).toHaveLength(2);
  });

  it('NexText, rules and parts lists', () => {
    for (const text of blocks('nextext.md', 'nextext')) expect(parseNexText(text).diagnostics).toEqual([]);
    const sentences = blocks('rules.md', 'rules')[0]!.trim().split('\n');
    for (const s of sentences) expect(parseRuleIntent(s, ['Core', 'Access', 'Guest', 'Camera'], ['CCTV']), s).not.toBeNull();
    const parts = parsePartsList(blocks('racks.md', 'parts')[0]!);
    expect(parts.filter((p) => !p.preset).map((p) => p.raw)).toEqual([]);
  });

  it('diagrams, scans and command output', () => {
    const [graphml, nmap] = blocks('import.md', 'xml') as [string, string];
    const [netbox, own] = blocks('import.md', 'json') as [string, string];
    expect(looksLikeNetbox(netbox)).toBe(true);
    for (const [r, devices, links] of [
      [parseGraphml(graphml, 'l'), 2, 1],
      [parseNmapXml(nmap, 'l'), 1, 0],
      [parseNetboxJson(netbox, 'l'), 1, 0],
      [parseTopologyJson(own, 'l'), 2, 1],
    ] as const) {
      expect(r.warnings).toEqual([]);
      expect([r.devices.length, r.links.length]).toEqual([devices, links]);
    }
    const out = readCommandOutput(blocks('import-output.md', 'show')[0]!, 'l');
    expect(out.warnings).toEqual([]);
    expect(out.devices.map((d) => d.name)).toEqual(['core-sw1']);
    expect([...out.devices[0]!.facts!.vlans.keys()]).toEqual([10, 30]);
  });
});

