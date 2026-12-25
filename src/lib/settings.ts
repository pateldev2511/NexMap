/**
 * Every setting the Settings dialog offers, in one table: where it is stored, what it
 * may hold and what it falls back to. Per browser, never part of a document.
 *
 * Reads go through prefs.ts each time (blocked storage falls back to memory there), so
 * there is no second copy to drift. Look-and-feel settings are mirrored onto <html> as
 * attributes and CSS variables: nothing on the canvas re-renders to show them, and
 * exports, which build their own SVG, never see them.
 */
import { useSyncExternalStore } from 'react';
import { readPref, removePref, writePref } from './prefs';
import { ACCENT_TOKENS, DEFAULT_ACCENT, accentTokens, parseAccent, type ResolvedTheme } from './accent';

export type SectionId = 'appearance' | 'canvas' | 'cables' | 'input' | 'motion';

interface Def<T> {
  section: SectionId;
  /** Storage key. Some predate this table and must not change. */
  key: string;
  fallback: T;
  /** A valid value from untrusted input (storage text or JSON), or null. */
  parse: (raw: unknown) => T | null;
  /** Storage text for a value. */
  text: (value: T) => string;
}

function choice<const T extends string>(
  section: SectionId,
  key: string,
  options: readonly T[],
  fallback: NoInfer<T>,
): Def<T> {
  const parse = (raw: unknown) => options.find((o) => o === raw) ?? null;
  return { section, key, fallback, parse, text: (v) => v };
}

function flag(section: SectionId, key: string, fallback: boolean): Def<boolean> {
  const parse = (raw: unknown) =>
    raw === true || raw === '1' ? true : raw === false || raw === '0' ? false : null;
  return { section, key, fallback, parse, text: (v) => (v ? '1' : '0') };
}

function range(
  section: SectionId,
  key: string,
  min: number,
  max: number,
  fallback: number,
): Def<number> {
  const parse = (raw: unknown) => {
    const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() ? Number(raw) : NaN;
    return Number.isFinite(n) ? Math.round(Math.min(max, Math.max(min, n))) : null;
  };
  return { section, key, fallback, parse, text: String };
}

/** A cable colour, `#rrggbb`. '' means that new ones take the next colour of the palette in turn. */
function cable(key: string, fallback: string): Def<string> {
  const parse = (raw: unknown) => (typeof raw === 'string' && /^(?:#[0-9a-f]{6})?$/i.test(raw) ? raw.toLowerCase() : null);
  return { section: 'cables', key: `nexmap.cable.${key}`, fallback, parse, text: (v) => v };
}

const DEFS = {
  // Appearance
  theme: choice('appearance', 'nexmap.theme', ['light', 'dark', 'system'], 'light'),
  accent: {
    section: 'appearance',
    key: 'nexmap.accent',
    fallback: DEFAULT_ACCENT,
    parse: parseAccent,
    text: (v) => v,
  } as Def<string>,
  density: choice('appearance', 'nexmap.density', ['comfortable', 'compact'], 'comfortable'),
  textSize: choice('appearance', 'nexmap.textSize', ['small', 'normal', 'large', 'larger'], 'normal'),
  // Canvas
  grid: choice('canvas', 'nexmap.grid', ['dots', 'lines', 'none'], 'dots'),
  gridStrength: range('canvas', 'nexmap.gridStrength', 25, 200, 100),
  snapToGrid: flag('canvas', 'nexmap.snapToGrid', true),
  minimap: flag('canvas', 'nexmap.minimap', true),
  labelSize: choice('canvas', 'nexmap.labelSize', ['small', 'normal', 'large', 'larger'], 'normal'),
  showDescriptions: flag('canvas', 'nexmap.showDescriptions', true),
  showIps: flag('canvas', 'nexmap.showIps', false),
  showInterfaces: flag('canvas', 'nexmap.showInterfaces', true),
  linkStyle: choice('canvas', 'nexmap.linkStyle', ['straight', 'orthogonal', 'curved'], 'straight'),
  linkArrow: choice('canvas', 'nexmap.linkArrow', ['none', 'end', 'both'], 'end'),
  // Colours of new cables. Fibre by TIA-598: aqua for OM3 and OM4, lime for OM5, yellow for single-mode.
  cableCopper: cable('copper', ''),
  cableFibre: cable('fibre', '#12a5b3'),
  cableOm5: cable('om5', '#84b51a'),
  cableOs2: cable('os2', '#eab308'),
  cableDac: cable('dac', '#475569'),
  cableAoc: cable('aoc', '#f97316'),
  cableBreakout: cable('breakout', '#64748b'),
  cableStacking: cable('stacking', '#7c3aed'),
  cablePower: cable('power', '#111827'),
  cableConsole: cable('console', '#7dd3fc'),
  cableCoax: cable('coax', '#78350f'),
  cableUsb: cable('usb', '#94a3b8'),
  cablePhone: cable('phone', '#d6d3d1'),
  // Mouse & touchpad
  connectMode: choice('input', 'nexmap.connectMode', ['both', 'drag', 'click'], 'both'),
  wheelAction: choice('input', 'nexmap.wheelAction', ['pan', 'zoom'], 'pan'),
  zoomSpeed: range('input', 'nexmap.zoomSpeed', 25, 200, 100),
  invertZoom: flag('input', 'nexmap.invertZoom', false),
  // Sound & motion
  effects: flag('motion', 'nexmap.effects', true),
  volume: range('motion', 'nexmap.volume', 0, 100, 100),
  reduceMotion: flag('motion', 'nexmap.reduceMotion', false),
  motionLevel: choice('motion', 'nexmap.motionLevel', ['full', 'subtle', 'off'], 'full'),
};

type Defs = typeof DEFS;
export type SettingKey = keyof Defs;
export type SettingValue<K extends SettingKey> = Defs[K] extends Def<infer T> ? T : never;
export const SETTING_KEYS = Object.keys(DEFS) as SettingKey[];

const def = <K extends SettingKey>(k: K) => DEFS[k] as unknown as Def<SettingValue<K>>;

export function getSetting<K extends SettingKey>(key: K): SettingValue<K> {
  const d = def(key);
  return d.parse(readPref(d.key)) ?? d.fallback;
}

export function defaultOf<K extends SettingKey>(key: K): SettingValue<K> {
  return def(key).fallback;
}

const listeners = new Set<() => void>();
function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
function changed(): void {
  applySettings();
  for (const l of [...listeners]) l();
}

export function setSetting<K extends SettingKey>(key: K, value: SettingValue<K>): void {
  const d = def(key);
  writePref(d.key, d.text(d.parse(value) ?? d.fallback));
  changed();
}

/** Live value of one setting. */
export function useSetting<K extends SettingKey>(key: K): SettingValue<K> {
  const get = () => getSetting(key);
  return useSyncExternalStore(subscribe, get, get);
}

export function sectionIsDefault(section: SectionId): boolean {
  return SETTING_KEYS.every((k) => def(k).section !== section || getSetting(k) === defaultOf(k));
}

/** Live: is every setting of a section at its default? */
export function useSectionIsDefault(section: SectionId): boolean {
  const get = () => sectionIsDefault(section);
  return useSyncExternalStore(subscribe, get, get);
}

export function resetSection(section: SectionId): void {
  for (const k of SETTING_KEYS) if (def(k).section === section) removePref(def(k).key);
  changed();
}

// ── Applying to the page ────────────────────────────────────────────────────

const DARK_QUERY = '(prefers-color-scheme: dark)';

/** The theme on screen: 'system' follows the operating system. */
export function resolvedTheme(): ResolvedTheme {
  const t = getSetting('theme');
  if (t !== 'system') return t;
  return window.matchMedia?.(DARK_QUERY).matches ? 'dark' : 'light';
}

export function useResolvedTheme(): ResolvedTheme {
  return useSyncExternalStore(subscribe, resolvedTheme, resolvedTheme);
}

/** The top-bar toggle: always lands on an explicit theme, opposite to the one showing. */
export function toggleTheme(): void {
  setSetting('theme', resolvedTheme() === 'dark' ? 'light' : 'dark');
}

/** Interface scale per text size. Applied to the panels and dialogs, never the canvas. */
const TEXT_ZOOM = { small: 0.92, normal: 1, large: 1.12, larger: 1.25 } as const;
export const LABEL_SCALE = { small: 0.85, normal: 1, large: 1.25, larger: 1.5 } as const;

/** Grid colour: fades out below 100, darkens towards the text colour above it. */
export function gridInk(style: 'dots' | 'lines' | 'none', strength: number): string {
  if (style === 'none') return 'transparent';
  if (strength === 100) return '';
  if (strength < 100) return `color-mix(in srgb, var(--canvas-grid) ${strength}%, transparent)`;
  return `color-mix(in srgb, var(--canvas-grid), var(--chrome-fg) ${Math.round((strength - 100) * 0.4)}%)`;
}

/** Mirror the settings onto <html>. Safe to call at any time; defaults add nothing. */
export function applySettings(): void {
  const root = document.documentElement;
  const theme = resolvedTheme();
  const tokens = accentTokens(getSetting('accent'), theme);
  for (const t of ACCENT_TOKENS) {
    if (tokens) root.style.setProperty(t, tokens[t]);
    else root.style.removeProperty(t);
  }
  const attr = (name: string, value: string) => {
    // Unchanged writes still wake every MutationObserver on <html>.
    if (root.dataset[name] !== value) root.dataset[name] = value;
  };
  attr('theme', theme);
  attr('density', getSetting('density'));
  const textSize = getSetting('textSize');
  attr('textSize', textSize);
  root.style.setProperty('--ui-zoom', String(TEXT_ZOOM[textSize]));
  const grid = getSetting('grid');
  attr('grid', grid);
  const ink = gridInk(grid, getSetting('gridStrength'));
  if (ink) root.style.setProperty('--grid-ink', ink);
  else root.style.removeProperty('--grid-ink');
  attr('interfaceLabels', getSetting('showInterfaces') ? 'on' : 'off');
  attr('fx', getSetting('effects') ? 'on' : 'off');
  attr('reduceMotion', String(getSetting('reduceMotion')));
  attr('motion', getSetting('motionLevel'));
}

/** Call once before the first render: apply everything and follow the OS theme live. */
export function installSettings(): void {
  applySettings();
  window.matchMedia?.(DARK_QUERY).addEventListener?.('change', () => {
    if (getSetting('theme') === 'system') changed();
  });
}

// ── Grouped reads for hot or non-React code ─────────────────────────────────

export interface CardOptions {
  scale: number;
  descriptions: boolean;
  ips: boolean;
}
let card: CardOptions | null = null;
export function cardOptions(): CardOptions {
  const next: CardOptions = {
    scale: LABEL_SCALE[getSetting('labelSize')],
    descriptions: getSetting('showDescriptions'),
    ips: getSetting('showIps'),
  };
  if (!card || card.scale !== next.scale || card.descriptions !== next.descriptions || card.ips !== next.ips)
    card = next;
  return card;
}
/** What a device's name card shows. One stable object, so cards redraw only when it changes. */
export function useCardOptions(): CardOptions {
  return useSyncExternalStore(subscribe, cardOptions, cardOptions);
}

/** How scrolling zooms, for resolveWheel. */
export function getZoomOptions(): { speed: number; invert: boolean } {
  return { speed: getSetting('zoomSpeed') / 100, invert: getSetting('invertZoom') };
}

/** Style for a link the user draws. Empty at the defaults, so files don't grow. */
export function newLinkStyle(): { routing?: 'orthogonal' | 'curved'; arrow?: 'none' | 'both' } {
  const arrow = getSetting('linkArrow');
  const routing = getSetting('linkStyle');
  return {
    ...(routing !== 'straight' ? { routing } : {}),
    ...(arrow !== 'end' ? { arrow } : {}),
  };
}

// ── Export and import ───────────────────────────────────────────────────────

const FORMAT = 'nexmap-settings';
export const MAX_SETTINGS_FILE = 64 * 1024;

export function exportSettings(): string {
  const settings = Object.fromEntries(SETTING_KEYS.map((k) => [k, getSetting(k)]));
  return `${JSON.stringify({ format: FORMAT, version: 1, settings }, null, 2)}\n`;
}

export type SettingsImport = { ok: true; applied: number; skipped: number } | { ok: false; error: string };

/**
 * Apply a settings file. It is untrusted: only known settings are read, each value is
 * checked or clamped, and anything else is counted as skipped and left as it was.
 */
export function importSettings(text: string): SettingsImport {
  const notOurs = { ok: false as const, error: 'This is not a NexMap settings file.' };
  if (text.length > MAX_SETTINGS_FILE) return { ok: false, error: 'This file is too big to be a settings file.' };
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return notOurs;
  }
  if (!isRecord(doc) || doc.format !== FORMAT || !isRecord(doc.settings)) return notOurs;
  let applied = 0;
  let skipped = 0;
  for (const [name, raw] of Object.entries(doc.settings)) {
    const d = Object.hasOwn(DEFS, name) ? def(name as SettingKey) : null;
    const value = d?.parse(raw) ?? null;
    if (!d || value === null) {
      skipped++;
      continue;
    }
    writePref(d.key, (d.text as (v: unknown) => string)(value));
    applied++;
  }
  if (applied === 0) return { ok: false, error: 'No settings NexMap knows were found in this file.' };
  changed();
  return { ok: true, applied, skipped };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
