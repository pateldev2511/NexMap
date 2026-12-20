import { createRef, type MutableRefObject } from 'react';
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetPrefsMemoryForTests, setMotionLevel, setReduceMotion } from '@/lib/prefs';
import DefaultSiteScene, { SiteScene, type SiteSceneHandle, type SiteSceneStatus } from './SiteScene';
import { DEFAULT_FAILED_LINK, LINK_ORDER, NODES } from './siteModel';

/** jsdom has no canvas: a context where every method does nothing and any property can be set. */
function stubContext() {
  const calls: Record<string, number> = {};
  const target: Record<string | symbol, unknown> = {};
  const ctx = new Proxy(target, {
    get(t, key) {
      if (key in t) return t[key];
      return () => {
        if (typeof key === 'string') calls[key] = (calls[key] ?? 0) + 1;
      };
    },
    set(t, key, value) {
      t[key] = value;
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

function useContext(ctx: CanvasRenderingContext2D | null) {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ctx) as never);
}

/** A hand-cranked requestAnimationFrame, so a test decides when frames happen. */
function manualFrames() {
  let queue: FrameRequestCallback[] = [];
  let now = 1000;
  const request = vi.fn((cb: FrameRequestCallback) => {
    queue.push(cb);
    return queue.length;
  });
  vi.stubGlobal('requestAnimationFrame', request);
  vi.stubGlobal('cancelAnimationFrame', vi.fn(() => {
    queue = [];
  }));
  return {
    request,
    pending: () => queue.length,
    run(frames: number) {
      for (let i = 0; i < frames; i++) {
        const batch = queue;
        queue = [];
        now += 16;
        for (const cb of batch) cb(now);
      }
    },
  };
}

function mount(stage = 0) {
  const stageRef: MutableRefObject<number> = { current: stage };
  const handle = createRef<SiteSceneHandle>();
  const onStatus = vi.fn<(s: SiteSceneStatus) => void>();
  const view = render(<SiteScene ref={handle} stageRef={stageRef} className="scene" onStatus={onStatus} />);
  const last = () => onStatus.mock.calls[onStatus.mock.calls.length - 1]?.[0];
  return { ...view, stageRef, handle, onStatus, last };
}

beforeEach(() => {
  localStorage.clear();
  resetPrefsMemoryForTests();
  delete document.documentElement.dataset.reduceMotion;
  delete document.documentElement.dataset.motion;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('SiteScene', () => {
  it('is the default export too', () => {
    expect(DefaultSiteScene).toBe(SiteScene);
  });

  it('mounts a decorative canvas in a wrapper that fills its parent, and unmounts cleanly', () => {
    const { ctx } = stubContext();
    useContext(ctx);
    const frames = manualFrames();
    const { container, unmount } = mount();
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper).toHaveClass('scene');
    expect(wrapper.style.position).toBe('relative');
    expect(wrapper.style.width).toBe('100%');
    expect(wrapper.style.height).toBe('100%');
    const canvas = wrapper.querySelector('canvas')!;
    expect(canvas).toHaveAttribute('aria-hidden', 'true');
    expect(canvas).not.toHaveAttribute('tabindex');
    frames.run(3);
    expect(() => unmount()).not.toThrow();
    // Nothing is left asking for frames.
    expect(frames.pending()).toBe(0);
  });

  it('lets a finger on the canvas scroll the page', () => {
    useContext(stubContext().ctx);
    manualFrames();
    const { container } = mount();
    expect(container.querySelector('canvas')!.style.touchAction).toBe('pan-y');
  });

  it('accepts a sheet area to fit the plan into, and ignores one that is hidden or tiny', () => {
    useContext(stubContext().ctx);
    const frames = manualFrames();
    const stageRef: MutableRefObject<number> = { current: 3 };
    const sheet = document.createElement('div');
    document.body.append(sheet);
    const rect = vi.spyOn(sheet, 'getBoundingClientRect');
    const box = (w: number, h: number) =>
      ({ left: 40, top: 60, width: w, height: h, right: 40 + w, bottom: 60 + h, x: 40, y: 60, toJSON: () => ({}) });
    rect.mockReturnValue(box(330, 300));
    const view = render(<SiteScene stageRef={stageRef} docFrameRef={{ current: sheet }} />);
    expect(() => act(() => frames.run(10))).not.toThrow();
    expect(rect).toHaveBeenCalled();
    rect.mockReturnValue(box(0, 0));
    act(() => {
      window.dispatchEvent(new Event('resize'));
      frames.run(3);
    });
    view.unmount();
    render(<SiteScene stageRef={stageRef} docFrameRef={{ current: null }} />).unmount();
    sheet.remove();
  });

  it('survives a browser that gives it no 2D context', () => {
    useContext(null);
    const { handle, last, unmount } = mount();
    act(() => handle.current!.failNext());
    expect(last()?.failedLink).toBe(LINK_ORDER[0]);
    act(() => handle.current!.heal());
    expect(last()?.failedLink).toBeNull();
    expect(() => unmount()).not.toThrow();
  });

  it('reports a healthy site on mount', () => {
    useContext(stubContext().ctx);
    manualFrames();
    const { onStatus } = mount();
    expect(onStatus).toHaveBeenCalledTimes(1);
    expect(onStatus).toHaveBeenLastCalledWith({
      failedLink: null,
      failedLabel: null,
      cutOff: [],
      total: NODES.length,
    });
  });

  it('failNext() fails a link and reports what it cuts off; heal() clears it', () => {
    useContext(stubContext().ctx);
    manualFrames();
    const { handle, last } = mount();
    act(() => handle.current!.failNext());
    expect(last()).toEqual({
      failedLink: DEFAULT_FAILED_LINK,
      failedLabel: 'CORE-1 to ACC-B',
      cutOff: ['ACC-B', 'AP-2', 'PC-4', 'PC-5', 'PC-6'],
      total: NODES.length,
    });
    // The next link has a backup beside it: failed, but nobody is cut off.
    act(() => handle.current!.failNext());
    expect(last()?.failedLink).toBe(LINK_ORDER[1]);
    expect(last()?.cutOff).toEqual([]);
    act(() => handle.current!.heal());
    expect(last()).toEqual({ failedLink: null, failedLabel: null, cutOff: [], total: NODES.length });
  });

  it('fails the default link when the story reaches the test chapter, and mends it after', () => {
    useContext(stubContext().ctx);
    const frames = manualFrames();
    const { stageRef, last, handle } = mount();
    stageRef.current = 2;
    act(() => frames.run(120));
    expect(last()?.failedLink).toBe(DEFAULT_FAILED_LINK);
    stageRef.current = 3;
    act(() => frames.run(120));
    expect(last()?.failedLink).toBeNull();

    // A link the visitor chose outlives the chapter, until it is healed.
    act(() => handle.current!.failNext());
    stageRef.current = 0;
    act(() => frames.run(200));
    expect(last()?.failedLink).toBe(LINK_ORDER[0]);
    act(() => handle.current!.heal());
    expect(last()?.failedLink).toBeNull();
  });

  it('heal() during the test chapter keeps the default failure mended until the story moves on', () => {
    useContext(stubContext().ctx);
    const frames = manualFrames();
    const { stageRef, last, handle } = mount(2);
    act(() => frames.run(5));
    expect(last()?.failedLink).toBe(DEFAULT_FAILED_LINK);
    act(() => handle.current!.heal());
    act(() => frames.run(30));
    expect(last()?.failedLink).toBeNull();
    stageRef.current = 0;
    act(() => frames.run(200));
    stageRef.current = 2;
    act(() => frames.run(200));
    expect(last()?.failedLink).toBe(DEFAULT_FAILED_LINK);
  });

  describe('motion policy', () => {
    it('runs no animation loop with Reduced motion on: a still frame, redrawn per chapter', () => {
      vi.useFakeTimers();
      setReduceMotion(true);
      const { ctx, calls } = stubContext();
      useContext(ctx);
      const frames = manualFrames();
      const { stageRef, last, handle, unmount } = mount();
      expect(frames.request).not.toHaveBeenCalled();
      const drawn = calls.clearRect ?? 0;
      expect(drawn).toBeGreaterThan(0);
      // No packets are drawn on a still frame (they are the only circles in the hero view).
      expect(calls.arc ?? 0).toBe(0);

      // Scrolling within a chapter redraws nothing.
      stageRef.current = 0.3;
      act(() => vi.advanceTimersByTime(400));
      expect(calls.clearRect).toBe(drawn);

      // Reaching the test chapter redraws once, with the default failure.
      stageRef.current = 2.1;
      act(() => vi.advanceTimersByTime(400));
      expect(calls.clearRect).toBe(drawn + 1);
      expect(last()?.failedLink).toBe(DEFAULT_FAILED_LINK);

      act(() => handle.current!.failNext());
      expect(last()?.failedLink).toBe(LINK_ORDER[1]);
      act(() => handle.current!.heal());
      expect(last()?.failedLink).toBeNull();

      expect(frames.request).not.toHaveBeenCalled();
      unmount();
      const after = calls.clearRect;
      stageRef.current = 0;
      vi.advanceTimersByTime(1000);
      expect(calls.clearRect).toBe(after);
    });

    it('runs no animation loop when the system asks for reduced motion', () => {
      vi.stubGlobal(
        'matchMedia',
        vi.fn((query: string) => ({
          matches: query.includes('prefers-reduced-motion'),
          media: query,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        })),
      );
      useContext(stubContext().ctx);
      const frames = manualFrames();
      mount();
      expect(frames.request).not.toHaveBeenCalled();
    });

    it('runs no animation loop with the motion dial at off', () => {
      setMotionLevel('off');
      useContext(stubContext().ctx);
      const frames = manualFrames();
      mount();
      expect(frames.request).not.toHaveBeenCalled();
    });

    it('animates the camera but draws no packets at subtle', () => {
      setMotionLevel('subtle');
      const { ctx, calls } = stubContext();
      useContext(ctx);
      const frames = manualFrames();
      mount();
      expect(frames.request).toHaveBeenCalled();
      act(() => frames.run(5));
      expect(calls.arc ?? 0).toBe(0);
    });

    it('draws packets at full', () => {
      const { ctx, calls } = stubContext();
      useContext(ctx);
      const frames = manualFrames();
      mount();
      act(() => frames.run(2));
      expect(calls.arc ?? 0).toBeGreaterThan(0);
    });

    it('stops the loop when the setting changes while mounted, and starts it again', async () => {
      useContext(stubContext().ctx);
      const frames = manualFrames();
      mount();
      act(() => frames.run(2));
      expect(frames.pending()).toBe(1);
      await act(async () => {
        setReduceMotion(true);
        await Promise.resolve();
      });
      expect(frames.pending()).toBe(0);
      await act(async () => {
        setReduceMotion(false);
        await Promise.resolve();
      });
      expect(frames.pending()).toBe(1);
    });
  });
});
