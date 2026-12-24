import { describe, expect, it } from 'vitest';
import {
  ACCENT_SWATCHES,
  ACCENT_TOKENS,
  accentTokens,
  contrast,
  hex,
  mix,
  parseAccent,
  type ResolvedTheme,
} from './accent';

const SURFACES: Record<ResolvedTheme, string[]> = {
  light: ['#ffffff', '#f5f7fb', '#eceff5'],
  dark: ['#11161f', '#0b0f16', '#1a212c'],
};

describe('parseAccent', () => {
  it('accepts the default and six-digit hex, nothing else', () => {
    expect(parseAccent('default')).toBe('default');
    expect(parseAccent(' #A1B2C3 ')).toBe('#a1b2c3');
    for (const bad of ['', 'red', '#fff', '#12345g', '#1234567', 'url(x)', 7, null, {}])
      expect(parseAccent(bad)).toBeNull();
  });
});

describe('accentTokens', () => {
  it('leaves the built-in blue to global.css', () => {
    expect(accentTokens('default', 'light')).toBeNull();
    expect(accentTokens('nonsense', 'dark')).toBeNull();
  });

  const awkward = ['#ffffff', '#000000', '#ffff00', '#00ff00', '#0000ff', '#808080', '#ffe4e1'];
  const all = [...ACCENT_SWATCHES.map((s) => s.value).filter((v) => v !== 'default'), ...awkward];

  it.each(['light', 'dark'] as const)('reads at 4.5:1 everywhere in the %s theme', (theme) => {
    for (const value of all) {
      const t = accentTokens(value, theme)!;
      expect(Object.keys(t).sort()).toEqual([...ACCENT_TOKENS].sort());
      const c = hex(t['--accent']);
      for (const s of SURFACES[theme]) {
        expect(contrast(c, hex(s)), `${value} on ${s}`).toBeGreaterThanOrEqual(4.5);
        const tinted = mix(hex(s), c, theme === 'dark' ? 0.16 : 0.1);
        expect(contrast(c, tinted), `${value} on tinted ${s}`).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrast(c, hex(t['--accent-fg'])), `text on ${value}`).toBeGreaterThanOrEqual(4.5);
      for (const stop of t['--brand-grad'].match(/#[0-9a-f]{6}/g)!)
        expect(contrast(hex(stop), hex('#ffffff')), `button ${value}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps a colour that already reads well exactly as chosen', () => {
    expect(accentTokens('#7f38c9', 'light')!['--accent']).toBe('#7f38c9');
  });
});
