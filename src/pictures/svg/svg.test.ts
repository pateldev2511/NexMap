import { describe, expect, it } from 'vitest';
import { pathBox } from './box';
import { fitted, transformOf } from './paint';
import { length, readSvg, SVG_LIMITS } from './read';

const NS = 'xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"';
const svg = (inner: string, attrs = 'viewBox="0 0 10 5"') => `<svg ${NS} ${attrs}>${inner}</svg>`;
const names = (n: { name: string; children: unknown[] }): string[] => [n.name, ...(n.children as (typeof n)[]).flatMap(names)];

describe('readSvg', () => {
  it('drops what could run, and keeps no handler that anything would call', () => {
    const { root } = readSvg(svg('<script>alert(1)</script><foreignObject><p>x</p></foreignObject><metadata><x/></metadata><g onclick="x()"><path d="M0 0"/></g>'));
    expect(names(root)).toEqual(['svg', 'g', 'path']);
  });
  it('refuses entities and internal document types, and steps over a plain one', () => {
    expect(() => readSvg(`<!DOCTYPE svg [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;">]>${svg('<text>&b;</text>')}`)).toThrow(/defines entities/);
    expect(() => readSvg(`<!DOCTYPE svg [ <!ELEMENT a ANY> ]>${svg('')}`)).toThrow(/defines entities/);
    const plain = '<?xml version="1.0"?><!-- made by hand --><!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">';
    expect(readSvg(plain + svg('')).box.w).toBe(10);
  });
  it('has limits for depth, elements and length', () => {
    expect(() => readSvg(svg('<g>'.repeat(500) + '</g>'.repeat(500)))).toThrow(/too much in it/);
    expect(() => readSvg(svg('<g/>'.repeat(SVG_LIMITS.elements + 1)))).toThrow(/too much in it/);
    expect(() => readSvg(svg(' '.repeat(SVG_LIMITS.characters)))).toThrow(/too long/);
  });
  it('damaged ones get a sentence', () => {
    for (const bad of ['<svg', svg('<g>'), '<html></html>', `<svg ${NS}`, svg('</g>')]) expect(() => readSvg(bad), bad).toThrow(/damaged/);
  });
  it('finds its size, or says it has none', () => {
    expect(readSvg(svg('', 'viewBox="-5,2 20 10" width="1" height="900"')).box).toEqual({ x: -5, y: 2, w: 20, h: 10 });
    expect(readSvg(svg('', 'width="1in" height="48px"')).box).toEqual({ x: 0, y: 0, w: 96, h: 48 });
    for (const attrs of ['', 'width="100%" height="100%"', 'viewBox="0 0 0 5"', 'width="-4" height="3"', 'viewBox="0 0 1e300 1"', 'viewBox="0 0 NaN 1"']) expect(() => readSvg(svg('', attrs)), attrs).toThrow(/how large it is/);
  });
  it('applies styles by weight, the element\'s own last, and only what it can draw', () => {
    const { root } = readSvg(
      svg(`<style>/* x */ .a{fill:red;behavior:url(x)} path{fill:blue;stroke:green} #p.a{fill:teal} @media print{.a{fill:black}} g .a{fill:pink}</style>
           <path id="p" class="a b" fill="white" stroke="black"/><path class="a" style="fill: lime !important; cursor: url(https://example.com)"/>`),
    );
    expect(root.children.map((c) => c.style)).toEqual([{ fill: 'teal', stroke: 'green' }, { fill: 'lime', stroke: 'green' }]);
  });
  it('a long run without an attribute in it takes no time', () => {
    const t = performance.now();
    readSvg(svg(`<g ${'a'.repeat(400_000)} ${'b '.repeat(200_000)}/><g x${' '.repeat(400_000)}/>`));
    expect(performance.now() - t).toBeLessThan(3000);
  });
});

describe('pathBox', () => {
  const box = (d: string) => {
    const b = pathBox(d);
    return b && [b.x, b.y, b.w, b.h].map((n) => Math.round(n * 1000) / 1000);
  };
  it('lines, relative and absolute, with numbers run together', () => {
    expect(box('M10 10h20v5H5z')).toEqual([5, 10, 25, 5]);
    expect(box('m1.5.5.5.5-3-2')).toEqual([-1, -1, 3, 2]);
    expect(box('M0 0 10 0 10 10')).toEqual([0, 0, 10, 10]);
    expect(box('M5 5z l3 3')).toEqual([5, 5, 3, 3]);
  });
  it('curves by where they go, not by their handles', () => {
    expect(box('M0 0C0 10 10 10 10 0')).toEqual([0, 0, 10, 7.5]);
    expect(box('M0 0Q5 10 10 0')).toEqual([0, 0, 10, 5]);
    expect(box('M0 0Q5 10 10 0T20 0')).toEqual([0, -5, 20, 10]);
    expect(box('M0 0c0 10 10 10 10 0s10-10 10 0')).toEqual([0, -7.5, 20, 15]);
  });
  it('arcs, turned ones and ones too small for their ends included', () => {
    expect(box('M0 10A10 10 0 0 1 20 10')).toEqual([0, 0, 20, 10]);
    expect(box('M0 10A10 10 0 0 0 20 10')).toEqual([0, 10, 20, 10]);
    expect(box('M10 0a10 10 0 1 0 .001 0z')!.map(Math.round)).toEqual([0, 0, 20, 20]);
    expect(box('M0 0A1 1 0 0 1 20 0')).toEqual([0, -10, 20, 10]);
    expect(box('M0 0a5 5 0 01 10 0')).toEqual([0, -5, 10, 5]);
  });
  it('stops at a mistake, and at nothing has none', () => {
    expect(box('M0 0L10 10L x')).toEqual([0, 0, 10, 10]);
    for (const d of ['', 'M5 5', 'x', 'none']) expect(box(d)).toBeNull();
  });
});

it('transforms and lengths', () => {
  const at = (t: string, x: number, y: number) => {
    const [a, b, c, d, e, f] = transformOf(t);
    return [a * x + c * y + e, b * x + d * y + f].map((n) => Math.round(n * 1e6) / 1e6);
  };
  expect(at('translate(10 20) scale(2)', 1, 1)).toEqual([12, 22]);
  expect(at('rotate(90 10 10)', 20, 10)).toEqual([10, 20]);
  expect(at('matrix(1,0,0,1,5,6)skewX(45)', 0, 1)).toEqual([6, 7]);
  expect(at('scale(x) rotate(3)', 4, 5)).toEqual([4, 5]);
  expect(fitted({ x: 0, y: 0, w: 10, h: 10 }, { x: 0, y: 0, w: 40, h: 20 }, undefined)).toEqual([2, 0, 0, 2, 10, 0]);
  expect(fitted({ x: 0, y: 0, w: 10, h: 10 }, { x: 0, y: 0, w: 40, h: 20 }, 'xMinYMin slice')).toEqual([4, 0, 0, 4, 0, 0]);
  expect([length('2cm'), length('50%'), length('1e2'), length('4 apples')]).toEqual([(96 / 2.54) * 2, null, 100, null]);
});
