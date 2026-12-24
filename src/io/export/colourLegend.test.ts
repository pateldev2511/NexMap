import { describe, expect, it } from 'vitest';
import { computeColourView } from '@/model/colourBy';
import { createDevice, createLink } from '@/model/schema';
import { buildDiagramSvg, type DiagramRenderOptions } from './diagram';

const device = (id: string, x: number, vendor?: string) => ({ ...createDevice('server', x, 0, 'l'), id, name: id, vendor });
function build(vendors: (string | undefined)[], opts: Partial<DiagramRenderOptions> = {}, colour = true) {
  const devices = vendors.map((v, i) => device(`d${i}`, i * 150, v));
  const links = devices.length > 1 ? [{ ...createLink('d0', 'd1', 'l'), id: 'k', color: '#ff00ff' }] : [];
  const view = computeColourView({ devices, links, vlans: [], subnets: [], locations: [], racks: [] }, 'vendor');
  return buildDiagramSvg(
    { devices, links, objects: [], projectName: 'P' },
    { background: '#ffffff', includeLabels: true, colour: colour ? view : null, ...opts },
    '2026-01-01',
  );
}
const parse = (svg: string) => new DOMParser().parseFromString(svg, 'image/svg+xml');

describe('colour by in exports', () => {
  for (const projection of ['flat', 'iso', 'blueprint'] as const)
    it(`${projection}: draws plates and a legend that fits the page`, () => {
      const doc = parse(build(['Cisco', 'Cisco', undefined], { projection }));
      expect(doc.querySelector('parsererror')).toBeNull();
      expect(doc.querySelectorAll('[data-groups]')).toHaveLength(3);
      const legend = doc.querySelector('[data-legend="vendor"]')!;
      expect(legend.textContent).toContain('Cisco');
      expect(legend.textContent).toContain('No vendor');
      const [x, y, w, h] = doc.documentElement.getAttribute('viewBox')!.split(' ').map(Number) as [number, number, number, number];
      const r = legend.querySelector('rect')!;
      const at = (k: string) => Number(r.getAttribute(k));
      expect(at('x') + at('width')).toBeLessThanOrEqual(x + w);
      expect(at('y')).toBeGreaterThanOrEqual(y);
      expect(at('y') + at('height')).toBeLessThanOrEqual(y + h);
    });

  it('replaces manual link colours only while the view is drawn', () => {
    expect(build(['A', 'A'])).not.toContain('#ff00ff');
    expect(build(['A', 'A'], {}, false)).toContain('#ff00ff');
    expect(build(['A', 'A'], {}, false)).not.toContain('data-legend');
  });

  it('escapes names from the file, and leaves the legend out when there is nothing to list', () => {
    const svg = build(['<script>"&', 'B']);
    expect(svg).not.toContain('<script>');
    expect(parse(svg).querySelector('parsererror')).toBeNull();
    expect(build([undefined, undefined])).not.toContain('data-legend');
  });

  it('runs a long legend into columns', () => {
    const svg = build(Array.from({ length: 30 }, (_, i) => `Vendor ${i}`));
    expect(svg).toContain('Vendor 29');
    expect(parse(svg).querySelector('parsererror')).toBeNull();
  });
});
