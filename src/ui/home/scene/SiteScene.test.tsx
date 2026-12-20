import { createRef, type MutableRefObject } from 'react';
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetPrefsMemoryForTests, setMotionLevel, setReduceMotion } from '@/lib/prefs';
import DefaultSiteScene, { SiteScene, type SiteSceneHandle, type SiteSceneStatus } from './SiteScene';
import { blankFrameState, createRenderer } from './sceneRenderer';
import { DEFAULT_FAILED_LINK, LINKS, LINK_ORDER, LINK_PATHS, NODES } from './siteModel';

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

/** The same, for helpers: a name the hooks lint rule does not take for a React hook. */
const provideContext = useContext;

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

  describe('clicking the scene', () => {
    const WIDTH = 900;
    const HEIGHT = 700;

    afterEach(() => {
      // Back to the sizes jsdom inherits from Element (always 0).
      const proto = HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
      delete proto.clientWidth;
      delete proto.clientHeight;
    });

    /** Give the canvas a size (jsdom lays nothing out) and a twin renderer to aim with. */
    function sizedScene() {
      setMotionLevel('off');
      Object.defineProperty(HTMLCanvasElement.prototype, 'clientWidth', {
        configurable: true,
        get: () => WIDTH,
      });
      Object.defineProperty(HTMLCanvasElement.prototype, 'clientHeight', {
        configurable: true,
        get: () => HEIGHT,
      });
      vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({
        left: 0, top: 0, right: WIDTH, bottom: HEIGHT, x: 0, y: 0, width: WIDTH, height: HEIGHT,
        toJSON: () => ({}),
      });
      provideContext(stubContext().ctx);
      const view = mount();
      // The still frame at stage 0 is drawn from exactly this state, so this renderer
      // puts everything where the mounted one did.
      const aim = createRenderer(stubContext().ctx);
      aim.setSize(WIDTH, HEIGHT, 1);
      aim.draw(blankFrameState());
      const canvas = view.container.querySelector('canvas')!;
      const click = (p: { x: number; y: number }) =>
        act(() => {
          canvas.dispatchEvent(new MouseEvent('click', { clientX: p.x, clientY: p.y, bubbles: true }));
        });
      return { ...view, aim, click };
    }

    it('cuts the cable that is clicked', () => {
      const { aim, click, last } = sizedScene();
      const link = LINKS.findIndex((l) => l.id === LINK_ORDER[1]);
      const pts = LINK_PATHS[link]!.pts;
      let spot: { x: number; y: number } | null = null;
      for (let k = 0; k + 3 < pts.length && !spot; k += 2) {
        const p = aim.project((pts[k]! + pts[k + 2]!) / 2, (pts[k + 1]! + pts[k + 3]!) / 2, 0);
        if (aim.hitTest(p.x, p.y, 2) === link) spot = p;
      }
      expect(spot).not.toBeNull();
      click(spot!);
      expect(last()?.failedLink).toBe(LINK_ORDER[1]);
    });

    it('does not cut a cable that runs behind the device that was clicked', () => {
      const { aim, click, onStatus } = sizedScene();
      expect(onStatus).toHaveBeenCalledTimes(1);
      for (const n of NODES) {
        if (n.kind === 'internet' || n.kind === 'ap') continue;
        // On the floor under the device, where its cables end, and on its lid.
        click(aim.project(n.pos[0], n.pos[1], 0));
        click(aim.project(n.pos[0], n.pos[1], n.size[2]));
      }
      // Nothing was cut: the scene never reported anything but the healthy site.
      expect(onStatus).toHaveBeenCalledTimes(1);
    });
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

    describe('at subtle, where nothing moves by itself', () => {
      /** Run frames until the loop stops asking for more; fails if it never does. */
      const settle = (frames: ReturnType<typeof manualFrames>) => {
        for (let i = 0; i < 600 && frames.pending() > 0; i++) act(() => frames.run(1));
        expect(frames.pending(), 'the loop goes idle').toBe(0);
      };

      const mountSubtle = (stage = 0) => {
        setMotionLevel('subtle');
        const { ctx, calls } = stubContext();
        provideContext(ctx);
        const frames = manualFrames();
        const view = mount(stage);
        const canvas = view.container.querySelector('canvas')!;
        /** Frames asked for and frames drawn, so far. */
        const work = () => ({
          asked: frames.request.mock.calls.length,
          drawn: calls.clearRect ?? 0,
        });
        return { ...view, frames, canvas, work };
      };

      it('stops drawing and stops asking for frames once the scene is at rest', () => {
        const { frames, work } = mountSubtle();
        settle(frames);
        const idle = work();
        expect(idle.drawn).toBeGreaterThan(0);
        // Time passes; nothing changes; nothing happens.
        act(() => frames.run(60));
        expect(work()).toEqual(idle);
      });

      it('wakes for a scroll, eases to the new stage, and rests again', () => {
        const { frames, work, stageRef, last } = mountSubtle();
        settle(frames);
        const idle = work();

        stageRef.current = 2;
        act(() => {
          window.dispatchEvent(new Event('scroll'));
        });
        expect(frames.pending()).toBe(1);
        act(() => frames.run(3));
        // Still easing: one draw per frame, and another frame on order.
        expect(work().drawn).toBe(idle.drawn + 3);
        expect(frames.pending()).toBe(1);
        settle(frames);
        expect(last()?.failedLink).toBe(DEFAULT_FAILED_LINK);
        const rested = work();
        act(() => frames.run(60));
        expect(work()).toEqual(rested);
      });

      it('wakes when told the stage moved without a scroll', () => {
        const { frames, work, stageRef, handle } = mountSubtle();
        settle(frames);
        const idle = work();
        stageRef.current = 1;
        act(() => handle.current!.wake());
        expect(frames.pending()).toBe(1);
        settle(frames);
        expect(work().drawn).toBeGreaterThan(idle.drawn);
      });

      it('wakes for the pointer and for a cut or a repair, then rests', () => {
        const { frames, work, canvas, handle, last } = mountSubtle();
        settle(frames);

        act(() => {
          canvas.dispatchEvent(new MouseEvent('pointermove', { clientX: 10, clientY: 10 }));
        });
        expect(frames.pending()).toBe(1);
        settle(frames);
        act(() => {
          canvas.dispatchEvent(new MouseEvent('pointerleave'));
        });
        expect(frames.pending()).toBe(1);
        settle(frames);

        // A cut fades in over several frames rather than jumping.
        const before = work();
        act(() => handle.current!.failNext());
        expect(last()?.failedLink).toBe(LINK_ORDER[0]);
        expect(frames.pending()).toBe(1);
        settle(frames);
        expect(work().drawn).toBeGreaterThan(before.drawn + 5);
        act(() => handle.current!.heal());
        expect(frames.pending()).toBe(1);
        settle(frames);

        const rested = work();
        act(() => frames.run(60));
        expect(work()).toEqual(rested);
      });

      it('redraws once, without starting the loop, when the theme changes', async () => {
        const { frames, work } = mountSubtle();
        settle(frames);
        const idle = work();
        await act(async () => {
          document.documentElement.dataset.theme = 'dark';
          await Promise.resolve();
        });
        delete document.documentElement.dataset.theme;
        expect(work()).toEqual({ asked: idle.asked, drawn: idle.drawn + 1 });
      });
    });

    it('keeps drawing at full, where packets and lights are always moving', () => {
      const { ctx, calls } = stubContext();
      useContext(ctx);
      const frames = manualFrames();
      mount();
      act(() => frames.run(300));
      const drawn = calls.clearRect ?? 0;
      act(() => frames.run(10));
      expect(calls.clearRect).toBe(drawn + 10);
      expect(frames.pending()).toBe(1);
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
