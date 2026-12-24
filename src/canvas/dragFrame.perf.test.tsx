/**
 * Perf pin (#79): a drag frame's derived scene work scales with what is on screen
 * (and the selection), never with the total object count — and renders that do not
 * touch the model (hover, a lasso stroke) rebuild none of it.
 *
 * Structural, not wall-clock: we count calls into the store's per-item visibility
 * check (`isLayerVisible`, called once per culled-in item when the scene lists are
 * built) and into the cull queries themselves.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, fireEvent, act } from '@testing-library/react';
import { Canvas } from './Canvas';
import { useProjectStore } from '@/store/projectStore';

// (ResizeObserver is stubbed globally in src/test/setup.ts.)
Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 1000 });
Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, value: 800 });

if (typeof window.PointerEvent === 'undefined') {
  class PointerEventStub extends MouseEvent {
    readonly pointerId: number;
    readonly pointerType: string;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 0;
      this.pointerType = init.pointerType ?? 'mouse';
    }
  }
  (window as unknown as { PointerEvent: unknown }).PointerEvent = PointerEventStub;
}

const NOW = '2026-01-01T00:00:00.000Z';
const s = () => useProjectStore.getState();
const FRAMES = 12;

/** A design with 4 on-screen devices (2 linked) plus `offscreen` devices far away. */
function seed(offscreen: number): string {
  const moving = s().addDeviceAt('router', 200, 200);
  const a = s().addDeviceAt('switch', 400, 200);
  s().addDeviceAt('server', 300, 400);
  s().addDeviceAt('server', 500, 400);
  s().connect(moving, a);
  for (let i = 0; i < offscreen; i++) {
    const x = 40_000 + (i % 50) * 200;
    const y = 40_000 + Math.floor(i / 50) * 200;
    const id = s().addDeviceAt('server', x, y);
    if (i % 2 === 1) s().connect(id, s().devicesAll().at(-2)!.id);
  }
  return moving;
}

/** Spy the store's per-item and cull calls; survives setState (methods are copied). */
function spies() {
  const sp = {
    vis: vi.spyOn(s(), 'isLayerVisible'),
    devices: vi.spyOn(s(), 'visibleDevices'),
    objects: vi.spyOn(s(), 'visibleObjects'),
    links: vi.spyOn(s(), 'visibleLinks'),
  };
  // A spy copied into the state by setState outlives its test, and comes back with its calls.
  for (const spy of Object.values(sp)) spy.mockClear();
  return sp;
}

/** Opening a design frames all of it; these tests need most of it to stay out of view. */
function startWithOneDevice() {
  s().newProject(NOW);
  s().setFlowMode(false);
  s().setProjection('flat');
  s().addDeviceAt('router', 0, 0);
}

/** isLayerVisible calls made by FRAMES drag frames of one selected device. */
function dragFrameVisCalls(offscreen: number): { vis: number; queries: number } {
  startWithOneDevice();
  const view = render(<Canvas />);
  let moving = '';
  act(() => {
    moving = seed(offscreen);
    s().select([moving]);
  });
  const sp = spies();
  act(() => s().beginDrag());
  sp.vis.mockClear();
  sp.devices.mockClear();
  for (let i = 1; i <= FRAMES; i++) act(() => s().dragTo(i * 3, i * 2, true));
  const out = { vis: sp.vis.mock.calls.length, queries: sp.devices.mock.calls.length };
  act(() => s().endDrag());
  view.unmount();
  vi.restoreAllMocks();
  return out;
}

describe('drag-frame derived work (#79)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('does not scale with the total object count', () => {
    const small = dragFrameVisCalls(20);
    const large = dragFrameVisCalls(1500);
    // Not vacuous: each frame really rebuilt the culled lists (a moved node can
    // enter or leave the view, so they must)…
    expect(small.queries).toBeGreaterThanOrEqual(FRAMES);
    expect(small.vis).toBeGreaterThan(0);
    // …but the per-item work is the on-screen set, identical with 75x more
    // off-screen devices and links.
    expect(large.vis).toBe(small.vis);
    expect(large.queries).toBe(small.queries);
  });
});

describe('renders that do not change the model reuse the scene lists (#79)', () => {
  beforeEach(startWithOneDevice);
  afterEach(() => vi.restoreAllMocks());

  it('a long lasso stroke runs no cull queries and still selects what it encloses', () => {
    const { container } = render(<Canvas />);
    act(() => {
      seed(200);
      s().setMode('lasso');
    });
    const svg = container.querySelector('[data-canvas-surface] > svg') as SVGSVGElement;
    expect(svg).not.toBeNull();
    const sp = spies();
    const ptr = { pointerId: 3, pointerType: 'mouse', button: 0, buttons: 1 };
    // A rectangle-ish loop around the upper three devices (200..470 x 180..280 and
    // the server at 300,400), drawn with many points, like a real stroke.
    const corners = [
      [150, 150],
      [600, 150],
      [600, 330],
      [150, 330],
      [150, 150],
    ] as const;
    fireEvent.pointerDown(svg, { ...ptr, clientX: corners[0][0], clientY: corners[0][1] });
    let moves = 0;
    for (let c = 0; c < corners.length - 1; c++) {
      const [x0, y0] = corners[c]!;
      const [x1, y1] = corners[c + 1]!;
      for (let t = 1; t <= 50; t++) {
        fireEvent.pointerMove(svg, {
          ...ptr,
          clientX: x0 + ((x1 - x0) * t) / 50,
          clientY: y0 + ((y1 - y0) * t) / 50,
        });
        moves++;
      }
    }
    // The stroke draws as it goes (O(1) per point; points accumulate)…
    const poly = container.querySelector('polygon');
    expect(poly).not.toBeNull();
    expect(poly!.getAttribute('points')!.split(' ').length).toBe(moves + 1);
    // …without a single scene-list rebuild for any of those renders.
    expect(sp.devices).not.toHaveBeenCalled();
    expect(sp.objects).not.toHaveBeenCalled();
    expect(sp.links).not.toHaveBeenCalled();
    expect(sp.vis).not.toHaveBeenCalled();

    fireEvent.pointerUp(svg, { ...ptr, buttons: 0, clientX: 150, clientY: 150 });
    expect(container.querySelector('polygon')).toBeNull();
    // The two devices fully inside the loop (router + switch at y=200) are selected;
    // the servers at y=400 and every off-screen device are not.
    const sel = [...s().selection];
    const names = sel.map((id) => s().getDevice(id)?.type).sort();
    expect(names).toEqual(['router', 'switch']);
  });
});
