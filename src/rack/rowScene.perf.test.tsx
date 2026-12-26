/**
 * M4f perf pin: pan/zoom in the row view must NOT re-render the scene.
 *
 * The row svg's viewport is a CSS transform on the <svg>; everything inside
 * (rack shells, device art via dangerouslySetInnerHTML, cables, budgets) is
 * the memoized RowScene. If a viewport frame re-rendered it, every pan frame
 * would regenerate N racks × M devices of innerHTML strings — the exact hot
 * path this milestone kills. RowScene bumps globalThis.__rowSceneRenders in
 * test mode; wheel-panning here must leave that counter untouched.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { createRackCable } from '@/model/schema';
import { RackRow } from './RackRow';
import * as art from './rackDeviceArt';
import { useProjectStore } from '@/store/projectStore';

const NOW = '2026-01-01T00:00:00.000Z';
const s = () => useProjectStore.getState();
const renders = () => (globalThis as { __rowSceneRenders?: number }).__rowSceneRenders ?? 0;

function buildTwoRacks() {
  s().newProject(NOW);
  const rackA = s().addRack('Rack A');
  const rackB = s().addRack('Rack B');
  const d1 = s().addDeviceAt('switch', 0, 0);
  const d2 = s().addDeviceAt('server', 0, 200);
  s().placeInRack(d1, rackA, { ru: 10, ruSpan: 1, mount: 'rack', side: 'front', bay: 'full', depth: 'full' });
  s().placeInRack(d2, rackA, { ru: 5, ruSpan: 2, mount: 'rack', side: 'front', bay: 'full', depth: 'full' });
  return { rackA, rackB };
}

function renderRow() {
  const racks = s().racksAll();
  const devices = s().devicesAll();
  return render(
    <RackRow
      racks={racks}
      devices={devices}
      cables={[]}
      selectedId={null}
      searchHits={new Set()}
      showRear={false}
      colorBy="gear"
      onFocusRack={() => {}}
      onSelect={() => {}}
      onReorder={() => {}}
    />,
  );
}

describe('RowScene memoization (M4f)', () => {
  beforeEach(() => {
    (globalThis as { __rowSceneRenders?: number }).__rowSceneRenders = 0;
    buildTwoRacks();
  });

  it('wheel-pan frames pan the viewport WITHOUT re-rendering the scene', () => {
    const { container } = renderRow();
    const surface = container.querySelector('[data-canvas-surface]')!;
    const svg = surface.querySelector('svg')!;
    expect(renders()).toBeGreaterThan(0); // scene rendered at least once

    const styleBefore = svg.getAttribute('style');
    const before = renders();
    // 30 pan frames — the wheel contract pans on plain wheel.
    for (let i = 0; i < 30; i++) {
      fireEvent.wheel(surface, { deltaX: 3, deltaY: 7, deltaMode: 0 });
    }
    // The pan must have REALLY happened (transform moved) — otherwise a
    // detached wheel listener would make the render assertion pass vacuously.
    expect(svg.getAttribute('style')).not.toBe(styleBefore);
    expect(renders()).toBe(before);
  });

  it('picking a device touches no cable, and draws no device again', () => {
    const [a, b] = s().devicesAll();
    const ends = [a!, b!].map((d) => ({ deviceId: d.id, ifaceId: d.interfaces?.[0]?.id ?? 'none' }));
    const cables = [createRackCable(ends[0]!, ends[1]!, '#2563eb', { id: 'c' })];
    const still = { racks: s().racksAll(), devices: s().devicesAll(), cables, searchHits: new Set<string>(), showRear: false, colorBy: 'gear' as const, onFocusRack: () => {}, onSelect: () => {}, onReorder: () => {} };
    const view = render(<RackRow {...still} selectedId={null} />);
    const drawn = [...view.container.querySelectorAll('[data-cable-id] *, [data-dev-id] > g *')];
    expect(drawn.length).toBeGreaterThan(5);
    const changed: MutationRecord[] = [];
    const watch = new MutationObserver((m) => changed.push(...m));
    for (const g of view.container.querySelectorAll('[data-cable-id], [data-dev-id] > g')) watch.observe(g, { subtree: true, childList: true, attributes: true });
    const faces = vi.spyOn(art, 'deviceFaceParts');
    view.rerender(<RackRow {...still} selectedId={a!.id} />);
    changed.push(...watch.takeRecords());
    expect(changed).toEqual([]);
    expect(faces).not.toHaveBeenCalled();
    expect(view.container.querySelector(`[data-dev-id="${b!.id}"]`)!.getAttribute('opacity')).toBe('0.42');
  });

  it('a model change DOES re-render the scene (memo is not stuck)', () => {
    const view = renderRow();
    const before = renders();
    const d3 = s().addDeviceAt('firewall', 0, 400);
    s().placeInRack(d3, s().racksAll()[0]!.id, {
      ru: 20, ruSpan: 1, mount: 'rack', side: 'front', bay: 'full', depth: 'full',
    });
    // Parent (here: the test) hands down fresh arrays like RackDesigner's
    // rev-memoized selectors do.
    view.rerender(
      <RackRow
        racks={s().racksAll()}
        devices={s().devicesAll()}
        cables={[]}
        selectedId={null}
        searchHits={new Set()}
        showRear={false}
        colorBy="gear"
        onFocusRack={() => {}}
        onSelect={() => {}}
        onReorder={() => {}}
      />,
    );
    expect(renders()).toBeGreaterThan(before);
    expect(view.container.querySelectorAll('g[data-dev-id]').length).toBe(3);
  });
});
