/**
 * Names of zones can be read: 4.5:1 or better on what is really behind them. The exports are
 * rasterised and their pixels measured, so this doesn't trust the code it tests about the
 * ground. (jsdom has no pixels; the canvas is checked by its own ground.)
 *
 * @vitest-environment jsdom
 */
import { readFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { buildSvg } from '@/io/export/buildSvg';
import { contrast, hex, type Rgb } from '@/lib/accent';
import { setSetting } from '@/lib/settings';
import { createDevice, createLink, createShapeObject } from '@/model/schema';
import type { CanvasObject } from '@/model/types';
import { CANVAS_GROUND, ZoneLabels } from './ZoneLabels';
import { groundAt, parsePaint } from './zoneLabel';

const FILLS: [string, string | undefined][] = [
  ['none of its own', undefined],
  ['pale', '#dbeafe'],
  ['very light', '#fffef5'],
  ['light yellow', '#fde047'],
  ['mid grey', '#808080'],
  ['strong red', '#dc2626'],
  ['strong green', '#16a34a'],
  ['dark', '#1e1b4b'],
  ['strong colour at 8%', 'rgba(220, 38, 38, 0.08)'],
  ['dark colour at 50%', '#1e1b4b80'],
  ['no fill', 'none'],
];
const zone = (fill: string | undefined, over: Partial<CanvasObject> = {}): CanvasObject =>
  ({ ...createShapeObject(0, 0, 320, 160, 'L'), id: 'z', label: 'Server room 2', fill, stroke: 'none', ...over }) as CanvasObject;

/** The drawing without the letters of the names, as pixels; and where each name runs. */
function measure(svg: string) {
  const name = /<g data-zone-name="">.*?<text x="([-\d.]+)" y="([-\d.]+)" fill="(#[0-9a-f]{6})"[^>]*font-size="(\d+)"[^>]*>([^<]*)<\/text><\/g>/.exec(svg)!;
  const [, x, y, ink, size, text] = name;
  const [left, top, w, h] = /viewBox="([^"]+)"/.exec(svg)![1]!.split(' ').map(Number) as [number, number, number, number];
  // Keep plates and pills, drop only the letters with their outline, and the zone's thin
  // border, which that outline keeps off the letters as it does a link.
  const bare = svg.replace(/(<g data-zone-name="">.*?)<text .*?<\/text>(<\/g>)/g, '$1$2').replace(/ filter="[^"]*"/g, '');
  const image = new Resvg(bare, { fitTo: { mode: 'original' } }).render();
  const at = (px: number, py: number) => {
    const i = (Math.round(py - top) * image.width + Math.round(px - left)) * 4;
    return [...image.pixels.subarray(i, i + 4)] as [number, number, number, number];
  };
  expect(Math.abs(w - image.width) + Math.abs(h - image.height)).toBeLessThanOrEqual(2);
  const long = text!.length * Number(size) * 0.55;
  const behind = [0.02, 0.2, 0.4, 0.6, 0.8, 0.98].map((t) => at(Number(x) + long * t, Number(y) - 4));
  return { ink: hex(ink!), behind };
}

describe('names of zones in exports', () => {
  const GROUNDS: [string, string | null][] = [['white', '#ffffff'], ['dark', '#0d1117'], ['grey', '#777777'], ['transparent', null]];
  for (const projection of ['flat', 'iso', 'blueprint'] as const)
    for (const modern of projection === 'blueprint' ? [false] : [false, true])
      it.each(GROUNDS.flatMap(([ground, background]) => FILLS.map(([what, fill]) => [ground, what, background, fill] as const)))(
        `${projection}${modern ? ', modern' : ''}: on %s, zone %s`,
        (_g, _w, background, fill) => {
          for (const over of [{}, { shape: 'ellipse' as const }, { width: 40 }]) {
            const { ink, behind } = measure(buildSvg([], [], { background, includeLabels: true, projection, modern, objects: [zone(fill, over)] }));
            for (const [r, g, b, a] of behind) {
              expect(a, 'something known is behind the name').toBe(255);
              expect(contrast(ink, [r, g, b])).toBeGreaterThanOrEqual(4.5);
            }
          }
        },
      );

  it('counts the zones under a zone, and an image under both', () => {
    const under = zone('#1e1b4b', { id: 'u', label: undefined, x: -20, y: -20, width: 500, height: 400 } as Partial<CanvasObject>);
    const { ink, behind } = measure(buildSvg([], [], { background: '#ffffff', includeLabels: true, objects: [under, zone('rgba(255,255,255,0.1)')] }));
    for (const [r, g, b] of behind) expect(contrast(ink, [r, g, b])).toBeGreaterThanOrEqual(4.5);
    const image = { id: 'i', kind: 'image', x: 0, y: 0, width: 400, height: 300, layerId: 'L', href: 'data:image/png;base64,AA' } as CanvasObject;
    expect(buildSvg([], [], { background: '#ffffff', includeLabels: true, objects: [image, zone('none')] })).toMatch(/data-zone-name=""><rect/);
  });

  it.each(['flat', 'iso', 'blueprint'] as const)('%s: links pass under the name, which is outlined in the ground', (projection) => {
    const [a, b] = [createDevice('router', -200, 0, 'L', { name: 'a' }), createDevice('router', 600, 10, 'L', { name: 'b' })];
    const svg = buildSvg([a, b], [createLink(a.id, b.id, 'L')], { background: '#ffffff', includeLabels: true, projection, objects: [zone('#dc2626')] });
    const name = svg.indexOf('data-zone-name');
    const lastLine = svg.lastIndexOf('stroke-linecap', name);
    expect(lastLine).toBeGreaterThan(0);
    const outline = /data-zone-name="">.*?paint-order="stroke" stroke="(#[0-9a-f]{6})"/.exec(svg)![1];
    if (projection !== 'iso') expect(outline).toBe(projection === 'blueprint' ? '#123e6b' : '#dc2626');
  });
});

describe('names of zones on the canvas', () => {
  afterEach(() => {
    cleanup();
    setSetting('theme', 'light');
  });

  it('knows the real colours of the canvas', () => {
    const css = readFileSync('src/styles/global.css', 'utf8');
    const all = (name: string) => [...css.matchAll(new RegExp(`${name}: (#[0-9a-f]{6});`, 'g'))].map((m) => m[1]);
    expect(all('--canvas-bg').slice(0, 2)).toEqual([CANVAS_GROUND.light.paper, CANVAS_GROUND.dark.paper]);
    expect(all('--accent').slice(0, 2)).toEqual([CANVAS_GROUND.light.accent, CANVAS_GROUND.dark.accent]);
  });

  for (const theme of ['light', 'dark'] as const)
    for (const projection of ['flat', 'iso', 'blueprint'] as const)
      it.each(FILLS)(`${theme}, ${projection}: zone %s`, (_w, fill) => {
        setSetting('theme', theme);
        const shapes = [zone(fill)];
        const { container } = render(
          <svg>
            <ZoneLabels shapes={shapes} images={[]} selection={new Set()} projection={projection} upright={() => ''} />
          </svg>,
        );
        const text = container.querySelector('text')!;
        const ink = hex(text.getAttribute('fill')!);
        const plate = container.querySelector('rect')?.getAttribute('fill');
        // The zone's own ground, worked out by hand: paper, then the fill at its strength.
        const paper = hex(projection === 'blueprint' ? '#123e6b' : CANVAS_GROUND[theme].paper);
        const p = projection === 'blueprint' ? null : parsePaint(fill ?? 'rgba(47, 107, 255, 0.08)')!;
        const inside = (p ? paper.map((v, i) => v + (p.rgb[i]! - v) * p.alpha) : paper) as Rgb;
        const grounds = plate ? [hex(plate)] : projection === 'iso' ? [inside, paper] : [inside];
        for (const g of grounds) expect(contrast(ink, g)).toBeGreaterThanOrEqual(4.5);
        expect(text.getAttribute('stroke')).toBe(plate ?? text.getAttribute('stroke'));
      });
});

describe('what is behind a point', () => {
  const setting = (objects: CanvasObject[]) => ({ objects, paper: '#ffffff', fillOf: (f?: string) => parsePaint(f ?? 'none') });
  it('stacks fills with their real strength', () => {
    expect(groundAt(setting([zone('rgb(0,0,0,50%)')]), { x: 5, y: 5 })).toEqual([127.5, 127.5, 127.5]);
    expect(groundAt(setting([zone('#000000')]), { x: 5, y: 500 })).toEqual([255, 255, 255]);
    expect(groundAt(setting([zone('var(--accent)')]), { x: 5, y: 5 })).toBeNull();
    expect(groundAt(setting([zone('var(--accent)'), zone('#010203')]), { x: 5, y: 5 })).toEqual([1, 2, 3]);
  });
  it('reads every way a colour is written', () => {
    expect(parsePaint('#fff')).toEqual({ rgb: [255, 255, 255], alpha: 1 });
    expect(parsePaint('#0000')).toEqual({ rgb: [0, 0, 0], alpha: 0 });
    expect(parsePaint('hsl(120, 100%, 50%)')!.rgb.map(Math.round)).toEqual([0, 255, 0]);
    expect(parsePaint('hsla(0 100% 50% / .25)')).toMatchObject({ alpha: 0.25 });
    expect(parsePaint('rebeccapurple')).toBeNull();
    expect(parsePaint('rgb(a, b, c)')).toBeNull();
  });
});
