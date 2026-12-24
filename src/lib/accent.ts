/**
 * Accent colours: from any one colour, the full set of accent tokens for a theme.
 *
 * The chosen colour is a starting point, not the final word. It is mixed towards
 * black (light theme) or white (dark theme) until it reads at 4.5:1 on every surface
 * accent text sits on, so no choice, however pale or dark, can make the app unreadable.
 * Pure maths: applying the tokens is settings.ts's job.
 */

export type ResolvedTheme = 'light' | 'dark';
export type Rgb = [number, number, number];

/** The app's own blue. Its tokens live in global.css, so choosing it sets nothing. */
export const DEFAULT_ACCENT = 'default';

export const ACCENT_SWATCHES: { value: string; name: string; color: string }[] = [
  { value: DEFAULT_ACCENT, name: 'Blue', color: '#2f6bff' },
  { value: '#5b5bd6', name: 'Indigo', color: '#5b5bd6' },
  { value: '#7f38c9', name: 'Violet', color: '#7f38c9' },
  { value: '#d6277a', name: 'Pink', color: '#d6277a' },
  { value: '#e0590b', name: 'Orange', color: '#e0590b' },
  { value: '#17924a', name: 'Green', color: '#17924a' },
  { value: '#0c8f86', name: 'Teal', color: '#0c8f86' },
  { value: '#56657a', name: 'Graphite', color: '#56657a' },
];

/** Surfaces accent text appears on: --chrome-bg, -2 and -3 in global.css. */
const SURFACES: Record<ResolvedTheme, Rgb[]> = {
  light: [hex('#ffffff'), hex('#f5f7fb'), hex('#eceff5')],
  dark: [hex('#11161f'), hex('#0b0f16'), hex('#1a212c')],
};
const SOFT_ALPHA: Record<ResolvedTheme, number> = { light: 0.1, dark: 0.16 };
const BLACK: Rgb = [0, 0, 0];
const WHITE: Rgb = [255, 255, 255];
/** Text on an accent fill when white would be too faint. */
const DARK_INK: Rgb = hex('#08111f');
export const MIN_CONTRAST = 4.5;

/** Normalise a colour setting: 'default' or lowercase #rrggbb; null for anything else. */
export function parseAccent(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim().toLowerCase();
  if (v === DEFAULT_ACCENT) return v;
  return /^#[0-9a-f]{6}$/.test(v) ? v : null;
}

export function hex(value: string): Rgb {
  const n = parseInt(value.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function toHex(c: Rgb): string {
  return `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
}

/** `a` with `t` (0..1) of `b` mixed in. */
export function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function luminance(c: Rgb): number {
  const f = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
}

/** WCAG contrast ratio, 1..21. */
export function contrast(a: Rgb, b: Rgb): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Mix towards `to` in small steps until `ok`, always ending on a rounded colour. */
function pushUntil(c: Rgb, to: Rgb, ok: (c: Rgb) => boolean): Rgb {
  for (let t = 0; t < 1; t += 0.02) {
    const m = hex(toHex(mix(c, to, t)));
    if (ok(m)) return m;
  }
  return to;
}

/** Does `c` read on every accent surface, including a surface tinted with itself? */
function readable(c: Rgb, theme: ResolvedTheme): boolean {
  return SURFACES[theme].every(
    (s) =>
      contrast(c, s) >= MIN_CONTRAST && contrast(c, mix(s, c, SOFT_ALPHA[theme])) >= MIN_CONTRAST,
  );
}

function shiftHue([r, g, b]: Rgb): Rgb {
  // A 12% lean towards the next channel round the wheel: enough for a gradient to
  // have direction without turning into a second colour.
  return mix([r, g, b], [b, r, g], 0.12);
}

const rgba = (c: Rgb, a: number) => `rgba(${c.join(', ')}, ${a})`;

/** Every token an accent sets. Also the list to clear when going back to the default. */
export const ACCENT_TOKENS = [
  '--accent',
  '--accent-strong',
  '--accent-fg',
  '--accent-soft',
  '--accent-ring',
  '--brand-grad',
  '--brand-grad-net',
  '--glow-accent',
  '--glow-soft',
  '--deck-grid',
  '--deck-glow-a',
] as const;
export type AccentToken = (typeof ACCENT_TOKENS)[number];

/** Tokens for a colour in a theme, or null for the built-in blue. */
export function accentTokens(
  accent: string,
  theme: ResolvedTheme,
): Record<AccentToken, string> | null {
  const value = parseAccent(accent);
  if (!value || value === DEFAULT_ACCENT) return null;
  const base = hex(value);
  const dark = theme === 'dark';
  const c = pushUntil(base, dark ? WHITE : BLACK, (x) => readable(x, theme));
  // Primary buttons carry white text in both themes, so their fill is always dark enough.
  const fill = (x: Rgb) => toHex(pushUntil(x, BLACK, (y) => contrast(y, WHITE) >= MIN_CONTRAST));
  const grad = `linear-gradient(135deg, ${fill(base)} 0%, ${fill(shiftHue(base))} 100%)`;
  return {
    '--accent': toHex(c),
    '--accent-strong': toHex(mix(c, dark ? WHITE : BLACK, 0.2)),
    '--accent-fg': contrast(c, WHITE) >= MIN_CONTRAST ? '#ffffff' : toHex(DARK_INK),
    '--accent-soft': rgba(c, SOFT_ALPHA[theme]),
    '--accent-ring': rgba(c, dark ? 0.5 : 0.4),
    '--brand-grad': grad,
    '--brand-grad-net': grad,
    '--glow-accent': `0 0 0 1px ${rgba(c, dark ? 0.5 : 0.4)}, 0 8px 30px ${rgba(c, dark ? 0.4 : 0.28)}`,
    '--glow-soft': `0 10px 40px ${rgba(c, dark ? 0.22 : 0.14)}`,
    '--deck-grid': rgba(c, 0.08),
    '--deck-glow-a': rgba(c, dark ? 0.3 : 0.16),
  };
}
