import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { GUIDED_EXAMPLE } from '@/model/templates';
import { readNews } from '@/news/notes';
import { ACTS } from './acts';
import { TARGETS, TOURS, type Target, type Words } from './steps';
import { isDue, markSeen, tourOf, toursSeen, useTour } from './tour';

/** Everything the app draws, without the tours themselves. */
const source = (function read(dir: string): string {
  return readdirSync(dir)
    .map((name) => join(dir, name))
    .filter((path) => !path.includes('/tour/') && !/\.test\./.test(path))
    .map((path) => (statSync(path).isDirectory() ? read(path) : /\.tsx?$/.test(path) ? readFileSync(path, 'utf8') : ''))
    .join('\n');
})('src');

const tours = Object.entries(TOURS);
const steps = tours.flatMap(([key, t]) => t.steps.map((s, i) => [`${key} ${i + 1}`, s] as const));

/** The value of a mark may be made of a name and a variable. */
function isInSource(attribute: string, value: string | undefined): boolean {
  if (value === undefined) return source.includes(attribute);
  if (source.includes(`${attribute}="${value}"`)) return true;
  const made = [...source.matchAll(new RegExp(`${attribute}=\\{(?:\`([^\`]*)\`|([\\w.]+))\\}`, 'g'))];
  return made.some(([, text]) => {
    if (text === undefined) return source.includes(`'${value}'`) || source.includes(`"${value}"`);
    const [before, after] = text.split(/\$\{[^}]*\}/);
    return text.includes('${') && value.startsWith(before!) && value.endsWith(after!);
  });
}

describe('the steps', () => {
  it.each(steps)('%s points at things that are in the app, and does things that are known', (_, step) => {
    expect(step.at.length).toBeGreaterThan(0);
    for (const name of step.at) {
      const marks = [...TARGETS[name].matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)];
      expect(marks.length).toBeGreaterThan(0);
      for (const [, attribute, value] of marks) {
        if (attribute === 'role' || attribute === 'aria-label' || attribute === 'aria-expanded') continue;
        expect(isInSource(attribute!, value), `${name}: ${attribute}="${value}"`).toBe(true);
      }
    }
    for (const act of [step.ready, step.try?.act, step.last?.act]) if (act) expect(ACTS).toHaveProperty(act);
  });

  it('would notice a mark that is gone', () => {
    expect(isInSource('data-tour', 'more')).toBe(true);
    expect(isInSource('data-tour', 'tool-connect')).toBe(true);
    expect(isInSource('data-tour', 'nowhere')).toBe(false);
    expect(isInSource('data-gear', 'sw-0')).toBe(false);
  });

  it('are few, short, and say something', () => {
    const words = (w: Words) => (typeof w === 'string' ? [w] : [w.mouse, w.touch]);
    for (const [, t] of tours) expect(t.steps.length).toBeLessThanOrEqual(6);
    for (const [name, s] of steps) {
      expect(s.title.length, name).toBeLessThanOrEqual(40);
      for (const text of words(s.text)) expect(text.length, name).toBeLessThanOrEqual(120);
      if (s.try && typeof s.try.words !== 'function') for (const text of words(s.try.words)) expect(text.length, name).toBeLessThanOrEqual(90);
    }
    const repair = JSON.stringify(TOURS.repair);
    expect(repair).toContain(GUIDED_EXAMPLE.fixedGateway);
    expect(repair).toContain(GUIDED_EXAMPLE.name);
  });

  it('every target is used, by a step or by what one does', () => {
    const acts = readFileSync('src/tour/acts.ts', 'utf8');
    const used = new Set<Target>(steps.flatMap(([, s]) => [...s.at]));
    for (const name of Object.keys(TARGETS) as Target[]) expect(used.has(name) || acts.includes(`'${name}'`) || acts.includes(`TARGETS.${name}`), name).toBe(true);
  });
});

describe('which tour, and when', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  it('each comes once by itself, and never to a browser that a program drives', () => {
    vi.stubGlobal('navigator', { webdriver: false });
    expect(isDue('diagram')).toBe(true);
    useTour.getState().begin('diagram');
    expect(isDue('diagram')).toBe(false);
    expect(isDue('racks')).toBe(true);
    markSeen('racks', 'diagram');
    expect(toursSeen()).toEqual(['diagram', 'racks']);
    localStorage.clear();
    vi.stubGlobal('navigator', { webdriver: true });
    expect(isDue('diagram')).toBe(false);
    useTour.getState().end();
  });

  it('the versions that have one are in the changelog', () => {
    const versions = readNews(readFileSync('CHANGELOG.md', 'utf8')).map((n) => n.version);
    expect(tourOf(versions)).toBe('cables');
    expect(tourOf(['0.13.1'])).toBe('cables');
    // Most people come to it from before it, so the next version shows it as well.
    expect(tourOf(['0.14.0'])).toBe('cables');
    expect(tourOf(['0.12.0', '0.99.0'])).toBeNull();
  });
});
