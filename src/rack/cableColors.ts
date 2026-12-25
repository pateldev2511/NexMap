/** The colours of cables: which one a new cable gets, and their plain names for screen readers and black print. */
import { getSetting, type SettingKey } from '@/lib/settings';
import { familyOf } from '@/model/cableKind';

/** Contrast-safe 8-swatch cable palette. */
export const CABLE_COLORS = ['#2563eb', '#16a34a', '#dc2626', '#f59e0b', '#7c3aed', '#06b6d4', '#6b7280', '#111827'] as const;

/** One on from the last cable's colour, so that two bundles don't become one blur. */
export const nextInTurn = (last: string | undefined): string => CABLE_COLORS[(CABLE_COLORS.findIndex((c) => c === last) + 1) % CABLE_COLORS.length]!;

/** The kinds with a colour of their own in Settings, by the setting that holds it. */
export const COLOUR_SETTINGS = {
  cableCopper: 'Copper',
  cableFibre: 'OM3 and OM4 fibre',
  cableOm5: 'OM5 fibre',
  cableOs2: 'OS2 fibre',
  cableDac: 'DAC',
  cableAoc: 'AOC',
  cableBreakout: 'Breakout',
  cableStacking: 'Stacking',
  cablePower: 'Power cord',
  cableConsole: 'Console',
  cableCoax: 'Coax',
  cableUsb: 'USB',
  cablePhone: 'Telephone',
} as const satisfies Partial<Record<SettingKey, string>>;

/** The colour set for a kind of cable, or '' when its colours go by turns. */
export function colourOfKind(kind: string | undefined): string {
  if (kind === 'om5') return getSetting('cableOm5');
  if (kind === 'os2') return getSetting('cableOs2');
  const family = familyOf(kind);
  if (family === 'unknown') return '';
  return getSetting(`cable${family.charAt(0).toUpperCase()}${family.slice(1)}` as keyof typeof COLOUR_SETTINGS);
}

/** What a new cable of this kind is coloured, given the last one. */
export const newCableColour = (kind: string | undefined, last: string | undefined): string => colourOfKind(kind) || nextInTurn(last);


/** The palette's own names (CABLE_COLORS hexes). */
const NAMES: Record<string, string> = {
  '#2563eb': 'blue',
  '#16a34a': 'green',
  '#dc2626': 'red',
  '#f59e0b': 'amber',
  '#7c3aed': 'violet',
  '#06b6d4': 'cyan',
  '#6b7280': 'gray',
  '#111827': 'black',
};

/** A name for any `#rrggbb`: the palette's own, else the nearest everyday one. Anything else comes back as is. */
export function cableColorName(hex: string): string {
  const key = hex.trim().toLowerCase();
  const known = Object.hasOwn(NAMES, key) ? NAMES[key] : undefined;
  if (known) return known;
  if (!/^#[0-9a-f]{6}$/.test(key)) return hex;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(key.slice(i, i + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const light = (max + min) / 2;
  if (light < 0.12) return 'black';
  if (light > 0.94) return 'white';
  if (d < 0.12) return 'gray';
  const h = 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4);
  if (h >= 15 && h < 48 && light < 0.36) return 'brown';
  if (h < 15 || h >= 345) return light > 0.7 ? 'pink' : 'red';
  if (h < 36) return 'orange';
  if (h < 48) return 'amber';
  if (h < 70) return 'yellow';
  if (h < 165) return 'green';
  if (h < 200) return 'cyan';
  if (h < 252) return 'blue';
  if (h < 290) return 'violet';
  return 'pink';
}
