/** "Colour by" on the canvas: what it draws, and that it stays off the per-frame path. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Canvas } from '../Canvas';
import { keyboardRouter } from '@/input/router';
import { useProjectStore } from '@/store/projectStore';
import { useColourStore } from './colourStore';

Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 1000 });
Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, value: 800 });

const s = () => useProjectStore.getState();
const count = (k: '__deviceNodeRenders' | '__linkLayerRenders') =>
  (globalThis as unknown as Record<string, number | undefined>)[k] ?? 0;

let ids: string[] = [];
let detach = () => {};
beforeEach(() => {
  detach = keyboardRouter.install();
  s().newProject('2026-01-01T00:00:00.000Z');
  ids = ['Cisco', 'Dell', ''].map((vendor, i) => {
    const id = s().addDeviceAt('server', 120 + i * 200, 200);
    s().updateDevice(id, {}, { name: `d${i}`, vendor });
    return id;
  });
  s().connect(ids[0]!, ids[1]!);
  s().clearSelection();
  s().runValidation();
  act(() => useColourStore.getState().setBy('vendor'));
});
afterEach(() => {
  act(() => useColourStore.getState().setBy(null));
  detach();
});

const groups = (c: HTMLElement) => ids.map((id) => c.querySelector(`[data-id="${id}"] [data-groups]`)?.getAttribute('data-groups'));
const dimmed = (c: HTMLElement) => ids.map((id) => /dimmed/.test(c.querySelector(`[data-id="${id}"]`)!.getAttribute('class')!));

describe('colour by on the canvas', () => {
  it('puts a plate behind every device, in flat and isometric, with ungrouped ones neutral', () => {
    const { container } = render(<Canvas />);
    expect(groups(container)).toEqual(['Cisco', 'Dell', 'none']);
    act(() => s().setProjection('iso'));
    expect(groups(container)).toEqual(['Cisco', 'Dell', 'none']);
    act(() => s().setProjection('flat'));
  });

  it('isolates from the legend, and Escape clears the selection first, then the groups', () => {
    const { container } = render(<Canvas />);
    fireEvent.click(screen.getByRole('button', { name: /^Cisco/ }));
    expect(dimmed(container)).toEqual([false, true, true]);
    fireEvent.click(screen.getByRole('button', { name: /^No vendor/ }));
    expect(dimmed(container)).toEqual([false, true, false]);
    act(() => s().select([ids[1]!]));
    expect(dimmed(container)[1]).toBe(false); // what you selected is never dimmed
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(s().selection.size).toBe(0);
    expect(dimmed(container)).toEqual([false, true, false]);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(dimmed(container)).toEqual([false, false, false]);
  });

  it('pan frames redraw no device or link; a drag redraws only the moved device', () => {
    const { container } = render(<Canvas />);
    const surface = container.querySelector('[data-canvas-surface]')!;
    const nodes = count('__deviceNodeRenders');
    const links = count('__linkLayerRenders');
    for (let i = 0; i < 20; i++) fireEvent.wheel(surface, { deltaX: 4, deltaY: 6, deltaMode: 0 });
    expect(count('__deviceNodeRenders')).toBe(nodes);
    expect(count('__linkLayerRenders')).toBe(links);

    act(() => s().select([ids[0]!]));
    act(() => s().beginDrag());
    act(() => s().dragTo(10, 0, true, 1));
    const before = count('__deviceNodeRenders');
    for (let i = 2; i < 12; i++) act(() => s().dragTo(i * 10, 0, true, 1));
    // StrictMode is off here: one render per frame, for the one device that moved.
    expect(count('__deviceNodeRenders') - before).toBeLessThanOrEqual(10);
    act(() => s().endDrag());
    const settled = count('__deviceNodeRenders');
    act(() => s().runValidation());
    expect(count('__deviceNodeRenders')).toBe(settled); // same groups, same objects
  });

  it('steps aside for the stress-test', () => {
    const { container } = render(<Canvas />);
    act(() => s().setFlowMode(true));
    expect(container.querySelector('[data-groups]')).toBeNull();
    act(() => s().setFlowMode(false));
    expect(container.querySelector('[data-groups]')).not.toBeNull();
  });
});
