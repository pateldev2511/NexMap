import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { resetPrefsMemoryForTests } from './prefs';
import {
  MAX_SETTINGS_FILE,
  SETTING_KEYS,
  applySettings,
  defaultOf,
  exportSettings,
  getSetting,
  getZoomOptions,
  gridInk,
  importSettings,
  installSettings,
  newLinkStyle,
  resetSection,
  resolvedTheme,
  sectionIsDefault,
  setSetting,
  toggleTheme,
  useCardOptions,
  useSetting,
} from './settings';

const root = document.documentElement;

/** A fake OS theme that can change while the app is open. */
function fakeSystemTheme(dark: boolean) {
  const listeners = new Set<() => void>();
  const mq = {
    matches: dark,
    addEventListener: (_: string, l: () => void) => listeners.add(l),
    removeEventListener: (_: string, l: () => void) => listeners.delete(l),
  };
  vi.stubGlobal('matchMedia', () => mq);
  return (next: boolean) => {
    mq.matches = next;
    for (const l of listeners) l();
  };
}

beforeEach(() => {
  localStorage.clear();
  resetPrefsMemoryForTests();
  root.removeAttribute('style');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetPrefsMemoryForTests();
});

describe('reading and writing', () => {
  it('falls back to the default for missing or nonsense values', () => {
    for (const k of SETTING_KEYS) expect(getSetting(k)).toBe(defaultOf(k));
    localStorage.setItem('nexmap.theme', 'purple');
    localStorage.setItem('nexmap.gridStrength', 'lots');
    localStorage.setItem('nexmap.accent', 'url(javascript:1)');
    localStorage.setItem('nexmap.snapToGrid', 'maybe');
    for (const k of SETTING_KEYS) expect(getSetting(k)).toBe(defaultOf(k));
  });

  it('clamps numbers', () => {
    setSetting('volume', 900);
    expect(getSetting('volume')).toBe(100);
    localStorage.setItem('nexmap.zoomSpeed', '-5');
    expect(getSetting('zoomSpeed')).toBe(25);
  });

  it('keeps the storage keys and values older versions wrote', () => {
    localStorage.setItem('nexmap.effects', '0');
    localStorage.setItem('nexmap.reduceMotion', '1');
    localStorage.setItem('nexmap.wheelAction', 'zoom');
    localStorage.setItem('nexmap.connectMode', 'drag');
    expect(getSetting('effects')).toBe(false);
    expect(getSetting('reduceMotion')).toBe(true);
    expect(getSetting('wheelAction')).toBe('zoom');
    expect(getSetting('connectMode')).toBe('drag');
  });

  it('works for the session when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    setSetting('theme', 'dark');
    expect(getSetting('theme')).toBe('dark');
    expect(root.dataset.theme).toBe('dark');
  });

  it('resets one section and leaves the others', () => {
    setSetting('grid', 'lines');
    setSetting('minimap', false);
    setSetting('theme', 'dark');
    expect(sectionIsDefault('canvas')).toBe(false);
    resetSection('canvas');
    expect(sectionIsDefault('canvas')).toBe(true);
    expect(getSetting('theme')).toBe('dark');
  });

  it('updates hooks live, and only when the value they show changed', () => {
    let cards = 0;
    const setting = renderHook(() => useSetting('grid'));
    const card = renderHook(() => {
      cards++;
      return useCardOptions();
    });
    act(() => setSetting('grid', 'none'));
    expect(setting.result.current).toBe('none');
    expect(cards).toBe(1); // a grid change never redraws device cards
    act(() => setSetting('labelSize', 'large'));
    expect(card.result.current.scale).toBe(1.25);
    expect(cards).toBe(2);
  });
});

describe('on the page', () => {
  it('sets accent tokens for the theme on screen, and removes them for the default', () => {
    setSetting('accent', '#17924a');
    const light = root.style.getPropertyValue('--accent');
    setSetting('theme', 'dark');
    expect(root.style.getPropertyValue('--accent')).not.toBe(light);
    setSetting('accent', 'default');
    expect(root.style.getPropertyValue('--accent')).toBe('');
  });

  it('follows the system theme live, but only when asked to', () => {
    const setSystem = fakeSystemTheme(false);
    installSettings();
    setSystem(true);
    expect(root.dataset.theme).toBe('light');
    setSetting('theme', 'system');
    expect(root.dataset.theme).toBe('dark');
    setSystem(false);
    expect(root.dataset.theme).toBe('light');
    toggleTheme(); // lands on the opposite of what is showing
    expect(getSetting('theme')).toBe('dark');
  });

  it('grid strength fades below 100 and darkens above it', () => {
    expect(gridInk('dots', 100)).toBe('');
    expect(gridInk('none', 100)).toBe('transparent');
    expect(gridInk('lines', 50)).toContain('50%, transparent');
    expect(gridInk('lines', 200)).toContain('var(--chrome-fg) 40%');
  });
});

describe('theme-boot.js', () => {
  // The blocking script in index.html can't import this module, so hold them together.
  const boot = readFileSync('public/theme-boot.js', 'utf8');
  it.each([
    [null, false],
    [null, true],
    ['light', true],
    ['dark', false],
    ['system', true],
    ['system', false],
    ['purple', true],
  ])('agrees with resolvedTheme() for %s, system dark: %s', (stored, dark) => {
    fakeSystemTheme(dark);
    if (stored) localStorage.setItem('nexmap.theme', stored);
    new Function(boot)();
    expect(root.dataset.theme).toBe(resolvedTheme());
  });
  it('is loaded by the page before the app', () => {
    const html = readFileSync('index.html', 'utf8');
    expect(html.indexOf('/theme-boot.js')).toBeGreaterThan(0);
    expect(html.indexOf('/theme-boot.js')).toBeLessThan(html.indexOf('/src/main.tsx'));
  });
});

describe('grouped reads', () => {
  it('link style is empty at the defaults', () => {
    expect(newLinkStyle()).toEqual({});
    setSetting('linkStyle', 'orthogonal');
    setSetting('linkArrow', 'none');
    expect(newLinkStyle()).toEqual({ routing: 'orthogonal', arrow: 'none' });
  });
  it('zoom options are a multiplier and a direction', () => {
    setSetting('zoomSpeed', 150);
    setSetting('invertZoom', true);
    expect(getZoomOptions()).toEqual({ speed: 1.5, invert: true });
  });
});

describe('settings file', () => {
  it('round-trips every setting', () => {
    setSetting('theme', 'system');
    setSetting('accent', '#17924a');
    setSetting('gridStrength', 175);
    setSetting('snapToGrid', false);
    const file = exportSettings();
    for (const s of ['appearance', 'canvas', 'input', 'motion'] as const) resetSection(s);
    expect(importSettings(file)).toEqual({ ok: true, applied: SETTING_KEYS.length, skipped: 0 });
    expect(getSetting('theme')).toBe('system');
    expect(getSetting('accent')).toBe('#17924a');
    expect(getSetting('gridStrength')).toBe(175);
    expect(getSetting('snapToGrid')).toBe(false);
  });

  const file = (settings: unknown) => JSON.stringify({ format: 'nexmap-settings', version: 1, settings });

  it('clamps numbers and skips what it does not know or cannot read', () => {
    const r = importSettings(
      file({
        volume: 1e9,
        theme: { toString: 'dark' },
        accent: '#fff;} body{display:none',
        toString: 'x',
        constructor: 1,
        minimap: false,
        evil: '<img src=x>',
      }),
    );
    expect(r).toEqual({ ok: true, applied: 2, skipped: 5 });
    expect(getSetting('volume')).toBe(100);
    expect(getSetting('minimap')).toBe(false);
    expect(getSetting('theme')).toBe('light');
    expect(getSetting('accent')).toBe('default');
  });

  it('cannot reach storage outside the known settings', () => {
    importSettings(`{"format":"nexmap-settings","settings":{"__proto__":{"a":1},"nexmap.mode":"rack","grid":"none"}}`);
    expect(localStorage.getItem('nexmap.mode')).toBeNull();
    expect(({} as Record<string, unknown>).a).toBeUndefined();
  });

  it.each([
    ['', 'not a NexMap'],
    ['[]', 'not a NexMap'],
    ['{"format":"nexmap","settings":{}}', 'not a NexMap'],
    [file([]), 'not a NexMap'],
    [file({}), 'No settings'],
    [' '.repeat(MAX_SETTINGS_FILE + 1), 'too big'],
  ])('refuses a file that is not one of ours', (text, why) => {
    const r = importSettings(text);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain(why);
    applySettings();
    expect(localStorage.length).toBe(0);
  });
});
