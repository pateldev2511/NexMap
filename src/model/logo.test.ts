import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BLUEPRINT } from '@/canvas/blueprintArt';
import { APP_PAPER, CANVAS_PAPER } from '@/ui/logo/LogoMark';
import { BLACK, picture, pngHref, WHITE } from '@/test/logos';
import { brandOf, changeLogo, cleanOrganisation, hasPicture, logoFor, PLATE, visibleShare } from './logo';
import { LIMITS } from '@/pictures/limits';
import { loadDocument } from './migrate';
import { redactDocument } from './redact';
import { createEmptyDocument } from './schema';

const NOW = '2026-01-01T00:00:00.000Z';
const doc = () => createEmptyDocument(NOW);
const withLogo = (change: Parameters<typeof changeLogo>[2]) => {
  const d = doc();
  return { ...d, ...changeLogo(d.project, d.assets, change) };
};

describe('the logo in a document', () => {
  it('a project without one has nothing of it in its file', () => {
    expect(brandOf(doc().project, [])).toBeNull();
    const back = changeLogo(withLogo({ light: picture(), organisation: 'X' }).project, [], { light: null, organisation: '' });
    expect(back.project).not.toHaveProperty('logo');
  });

  it('survives a save and a load, and keeps what it does not know', () => {
    const light = picture();
    const d = withLogo({ light, organisation: ' Quill\u0000haven\n Ltd ' });
    d.assets.push({ id: 'a1', kind: 'stamp', data: 1 }, 'text', null, 7);
    (d.project.logo as Record<string, unknown>).later = true;
    const r = loadDocument(JSON.stringify(d));
    if (!r.ok) throw new Error(r.message);
    expect(brandOf(r.doc.project, r.doc.assets)).toEqual({ light, organisation: 'Quill haven Ltd' });
    const next = changeLogo(r.doc.project, r.doc.assets, { light: null });
    expect(next.assets).toEqual([{ id: 'a1', kind: 'stamp', data: 1 }, 'text', null, 7]);
    expect(next.project.logo).toEqual({ organisation: 'Quill haven Ltd', later: true });
  });

  it('damaged and hostile entries are kept, not shown, and never throw', () => {
    const good = pngHref(10, 10);
    for (const href of [undefined, 5, '', 'https://example.com/a.png', 'data:image/svg+xml;base64,PHN2Zy8+', `${good}" onload="x`, good.replace('png', 'webp'), 'data:image/png;base64,AAAA', pngHref(60000, 60000), `data:image/png;base64,${'A'.repeat(LIMITS.storedBytes * 2)}`]) {
      const entry = { id: 'l', kind: 'picture', href, edge: 'no' };
      const project = { ...doc().project, logo: { light: 'l' } };
      expect(brandOf(project, [entry]), String(href).slice(0, 40)).toBeNull();
      // Changing something else leaves it where it is.
      const next = changeLogo(project, [entry], { organisation: 'Quillhaven' });
      expect(next.assets).toEqual([entry]);
      expect(next.project.logo).toEqual({ light: 'l', organisation: 'Quillhaven' });
    }
    for (const logo of [null, 'x', 5, [], { light: {} }, { light: 'gone' }]) expect(brandOf({ ...doc().project, logo } as never, [])).toBeNull();
    expect(brandOf({ ...doc().project, logo: { light: 'l' } }, 'nonsense' as never)).toBeNull();
    const bad = { ...doc(), assets: { not: 'a list' }, project: { ...doc().project, logo: { light: 'l', organisation: {} } } };
    expect(loadDocument(JSON.stringify(bad)).ok).toBe(true);
  });

  it('believes the picture about its size, not what is written beside it', () => {
    const p = { ...picture(BLACK, 30, 20), width: 1e9, height: -1 };
    expect(brandOf({ ...doc().project, logo: { light: p.id } }, [p])!.light).toMatchObject({ width: 30, height: 20 });
  });

  it('a replaced picture goes, one that both sides use stays until the last', () => {
    const both = picture();
    const d = withLogo({ light: both, dark: both });
    expect(d.assets).toHaveLength(1);
    const one = changeLogo(d.project, d.assets, { light: picture(WHITE) });
    expect(one.assets).toHaveLength(2);
    expect(changeLogo(one.project, one.assets, { dark: null }).assets).toHaveLength(1);
  });

  it('one that something else still uses stays', () => {
    const p = picture();
    const d = withLogo({ light: p });
    expect(changeLogo(d.project, d.assets, { light: null }, (id) => id === p.id).assets).toEqual([p]);
    expect(changeLogo(d.project, d.assets, { light: null }).assets).toEqual([]);
  });

  it('a safe copy has neither the logo nor the name', () => {
    const d = withLogo({ light: picture(), organisation: 'Quillhaven' });
    const out = redactDocument(d, { hideHardware: false }, NOW).doc;
    expect(JSON.stringify(out)).not.toMatch(/Quillhaven|"logo"|data:image/);
  });

  it('cuts a very long name between characters', () => {
    expect([...cleanOrganisation('🏢'.repeat(500))]).toHaveLength(80);
    expect(cleanOrganisation('a‮b')).toBe('a b');
  });
});

describe('which picture, and what is behind it', () => {
  const light = picture(BLACK);
  const dark = picture(WHITE);
  it('takes the one for the background, else the other, on a plate where it would be lost', () => {
    const both = { light, dark, organisation: '' };
    expect(logoFor(both, '#ffffff')).toEqual({ picture: light, plate: null, borrowed: false });
    expect(logoFor(both, '#0d1117')).toEqual({ picture: dark, plate: null, borrowed: false });
    expect(logoFor({ light, organisation: '' }, '#0d1117')).toEqual({ picture: light, plate: PLATE.pale, borrowed: true });
    expect(logoFor({ dark, organisation: '' }, '#ffffff')).toEqual({ picture: dark, plate: PLATE.dark, borrowed: true });
    // Black on blueprint paper can be made out, but not read.
    expect(logoFor({ light, organisation: '' }, '#123e6b')!.plate).toBe(PLATE.pale);
  });
  it('no plate where it is seen anyway, or has a background of its own', () => {
    const red = { light: picture([{ color: '#dc2626', share: 1 }]), organisation: '' };
    const box = { light: picture([]), organisation: '' };
    for (const paper of ['#ffffff', '#0d1117']) for (const b of [red, box]) expect(logoFor(b, paper)!.plate).toBeNull();
    // Half black, half white: neither plate would help.
    const mixed = { light: picture([{ color: '#000000', share: 0.5 }, { color: '#ffffff', share: 0.5 }]), organisation: '' };
    expect(logoFor(mixed, '#ffffff')!.plate).toBeNull();
  });
  it('a name without a picture is no picture', () => {
    expect(logoFor({ organisation: 'Quillhaven' }, '#ffffff')).toBeNull();
    expect(hasPicture({ organisation: 'Quillhaven' })).toBe(false);
    expect(visibleShare(BLACK, 'nonsense')).toBe(1);
  });
});

it('the colours a logo stands on in the app are those of the app', () => {
  const css = readFileSync('src/styles/global.css', 'utf8');
  const [light, dark] = [css.slice(0, css.indexOf("[data-theme='dark'] {")), css.slice(css.indexOf("[data-theme='dark'] {"))];
  const value = (from: string, name: string) => new RegExp(`--${name}: (#[0-9a-f]{6})`).exec(from)![1];
  expect(APP_PAPER).toEqual({ light: value(light, 'chrome-bg'), dark: value(dark, 'chrome-bg') });
  expect(CANVAS_PAPER).toEqual({ light: value(light, 'canvas-bg'), dark: value(dark, 'canvas-bg'), blueprint: BLUEPRINT.paper });
});
