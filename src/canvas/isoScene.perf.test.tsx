/**
 * Perf pins for the isometric canvas. Its floor was once some 280 full-screen <line>s inside
 * the moving scene: with a graphics card, panning 400 devices ran at 58 fps and at over 1,000
 * without them. The lattice is now one pattern tile behind the scene, and the scene is one
 * group, so moving the view moves one layer.
 *
 * (ResizeObserver is stubbed globally in src/test/setup.ts.)
 */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import { Canvas } from './Canvas';
import { useProjectStore } from '@/store/projectStore';

// jsdom measures 0×0 and the canvas culls at size 0 — give it a viewport.
Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 1000 });
Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, value: 800 });

const s = () => useProjectStore.getState();

describe('isometric scene', () => {
  beforeEach(() => {
    s().newProject('2026-01-01T00:00:00.000Z');
    const a = s().addDeviceAt('router', 100, 100);
    const b = s().addDeviceAt('switch', 400, 200);
    s().connect(a, b);
    act(() => s().setProjection('iso'));
  });

  it('draws the floor as one pattern, whatever the zoom', () => {
    const { container } = render(<Canvas />);
    const surface = container.querySelector('[data-canvas-surface]')!;
    for (let i = 0; i < 12; i++) fireEvent.wheel(surface, { deltaY: 120, ctrlKey: true });
    expect(container.querySelectorAll('#nexmap-grid path')).toHaveLength(1);
    expect(container.querySelectorAll('svg line').length).toBeLessThan(5);
    expect(Number(container.querySelector('#nexmap-grid')!.getAttribute('width'))).toBeGreaterThanOrEqual(26);
  });

  it('moves the scene as one group, and holds the traffic animation meanwhile', () => {
    const { container } = render(<Canvas />);
    fireEvent.wheel(container.querySelector('[data-canvas-surface]')!, { deltaX: 40, deltaY: 40 });
    const moving = container.querySelectorAll<SVGGElement>('[data-moving]');
    expect(moving).toHaveLength(1);
    expect(moving[0]!.style.willChange).toBe('transform');
    expect(moving[0]!.querySelector('[data-strand]')).not.toBeNull();
    expect(moving[0]!.querySelector('[data-sprite]')).not.toBeNull();
  });

  it('nothing drawn once per cable or device blends as a group of its own', () => {
    const css = readFileSync('src/canvas/Canvas.module.css', 'utf8');
    for (const name of ['linkShadow', 'linkCasing', 'linkGloss', 'link', 'linkFlow', 'plainShadow', 'infoLeader']) {
      const rule = new RegExp(`^\\.${name} \\{([^}]*)\\}`, 'm').exec(css)![1]!;
      expect(rule, name).not.toMatch(/(^|[\s;])(opacity|filter|transform):/);
    }
  });
});
