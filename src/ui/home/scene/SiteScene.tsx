import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { MutableRefObject, RefObject } from 'react';
import { getMotionLevel, getReduceMotion } from '@/lib/prefs';
import firewallUrl from '@/assets/home/faceplate-firewall.svg';
import patchUrl from '@/assets/home/faceplate-patch.svg';
import routerUrl from '@/assets/home/faceplate-router.svg';
import serverUrl from '@/assets/home/faceplate-server.svg';
import switchUrl from '@/assets/home/faceplate-switch.svg';
import { DEG, LAST_STAGE, clamp, damp, smoothstep } from './projection';
import {
  FALLBACK_PALETTE,
  blankFrameState,
  createRenderer,
  plateSize,
  type PlateKind,
  type ScenePalette,
  type Texture,
} from './sceneRenderer';
import {
  DEFAULT_FAILED_LINK,
  LINKS,
  NODES,
  blastRadius,
  deadLinks,
  linkLabel,
  nextLink,
  nodeById,
} from './siteModel';

/**
 * SiteScene — the home screen's "from the room to the map" illustration: a small comms
 * room drawn as a technical model that tips up into the network diagram of itself as
 * the page scrolls, then has a link cut to show what goes dark.
 *
 * Canvas 2D with its own orthographic projection (projection.ts); no dependencies. The
 * canvas is decorative and hidden from assistive technology, so the parent should offer
 * real buttons wired to the handle's `failNext()` / `heal()`.
 *
 * Motion policy: with Reduced motion on (the app setting or the system one), or the
 * motion dial at "off", there is no animation loop at all: one still frame, redrawn
 * only when the scroll chapter, size, theme or failure changes. "Subtle" keeps the
 * camera moves and drops the packets and blinking lights; nothing in it moves by itself,
 * so its loop runs only while something is settling (the camera after a scroll, the
 * pointer lean, a cut or repair fading) and then asks for no more frames until it is
 * woken. "Full" has packets and blinking lights and so keeps drawing. The loop also
 * stops while the tab is hidden or the canvas is scrolled out of view.
 */

export type SiteSceneHandle = {
  failNext(): void;
  heal(): void;
  /**
   * Tell the scene that `stageRef` changed. It also listens for scrolling itself, so
   * this only matters when the stage moves without a scroll (a relayout, a test).
   */
  wake(): void;
};

export type SiteSceneStatus = {
  failedLink: string | null;
  failedLabel: string | null;
  /** device names */
  cutOff: string[];
  total: number;
};

export type SiteSceneProps = {
  /**
   * Scroll story position 0..3, written by the parent on scroll. Read on every frame
   * that is drawn; call the handle's `wake()` after writing it outside a scroll event.
   */
  stageRef: MutableRefObject<number>;
  className?: string;
  /** Called when the failed link (default or user-chosen) or its blast radius changes. */
  onStatus?: (s: SiteSceneStatus) => void;
  /**
   * An element the page lays over the scene: the free area of its drawing sheet. In the
   * last chapter the plan is fitted inside it. Without it (or while it is hidden or
   * smaller than 120 px either way) the plan just shrinks in place.
   */
  docFrameRef?: RefObject<HTMLElement | null>;
};

type MotionMode = 'static' | 'subtle' | 'full';

const REDUCED_QUERY = '(prefers-reduced-motion: reduce)';
const MAX_YAW_NUDGE = 8 * DEG;
const MAX_PITCH_NUDGE = 3 * DEG;
/** The default failure shows while the story is nearer "test" than its neighbours. */
const TEST_FROM = 1.5;
const TEST_TO = 2.5;
const STATIC_POLL_MS = 150;
/** The pointer lean counts as settled within this much of where it is heading (of ±1). */
const LEAN_SETTLED = 0.001;
/** A sheet area smaller than this (it is hidden on phones) is ignored. */
const MIN_DOC_FRAME = 120;

const PLATE_URLS: Record<PlateKind, string> = {
  switch: switchUrl,
  router: routerUrl,
  firewall: firewallUrl,
  patch: patchUrl,
  server: serverUrl,
};

function systemReducedMotion(): MediaQueryList | null {
  try {
    return typeof window.matchMedia === 'function'
      ? window.matchMedia(REDUCED_QUERY)
      : null;
  } catch {
    return null;
  }
}

function readMotionMode(): MotionMode {
  if (getReduceMotion() || systemReducedMotion()?.matches) return 'static';
  const level = getMotionLevel();
  return level === 'off' ? 'static' : level;
}

function readPalette(): ScenePalette {
  let style: CSSStyleDeclaration | null = null;
  try {
    style = getComputedStyle(document.documentElement);
  } catch {
    style = null;
  }
  const read = (name: string, fallback: string) =>
    style?.getPropertyValue(name).trim() || fallback;
  const f = FALLBACK_PALETTE;
  return {
    bg: read('--canvas-bg', f.bg),
    grid: read('--canvas-grid', f.grid),
    fg: read('--chrome-fg', f.fg),
    fgMuted: read('--chrome-fg-muted', f.fgMuted),
    fgSubtle: read('--chrome-fg-subtle', f.fgSubtle),
    border: read('--chrome-border-strong', f.border),
    accent: read('--accent', f.accent),
    accent2: read('--accent-2', f.accent2),
    warn: read('--sev-warn', f.warn),
    error: read('--sev-error', f.error),
    font: read('--font-mono-pre', f.font),
  };
}

/** Draw a loaded faceplate once at 2x, then halve it down, so any size on screen is sharp. */
function rasterise(img: HTMLImageElement, w: number, h: number): Texture | null {
  const mips: HTMLCanvasElement[] = [];
  let source: CanvasImageSource = img;
  for (const factor of [2, 1, 0.5, 0.25]) {
    const c = document.createElement('canvas');
    c.width = Math.round(w * factor);
    c.height = Math.round(h * factor);
    const g = c.getContext('2d');
    if (!g) return null;
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(source, 0, 0, c.width, c.height);
    source = c;
    mips.unshift(c);
  }
  return { mips, w, h };
}

export const SiteScene = forwardRef<SiteSceneHandle, SiteSceneProps>(function SiteScene(
  { stageRef, className, onStatus, docFrameRef },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const controls = useRef<SiteSceneHandle | null>(null);
  const statusRef = useRef(onStatus);

  const docRef = useRef(docFrameRef);

  useEffect(() => {
    statusRef.current = onStatus;
  }, [onStatus]);

  useEffect(() => {
    docRef.current = docFrameRef;
  }, [docFrameRef]);

  useImperativeHandle(
    ref,
    () => ({
      failNext: () => controls.current?.failNext(),
      heal: () => controls.current?.heal(),
      wake: () => controls.current?.wake(),
    }),
    [],
  );

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = cv.getContext('2d');
    } catch {
      ctx = null;
    }
    // Without a 2D context nothing can be drawn, but the failure state still works, so
    // the page's buttons and readout do too.
    const renderer = ctx ? createRenderer(ctx) : null;
    const st = blankFrameState();

    let disposed = false;
    let mode: MotionMode = 'static';
    let raf = 0;
    let poll = 0;
    let lastTime = 0;
    let onScreen = true;
    let width = 0;
    let height = 0;
    let lastRounded = Number.NaN;

    const readStage = () => {
      const s = stageRef.current;
      return Number.isFinite(s) ? clamp(s, 0, LAST_STAGE) : 0;
    };
    let eased = readStage();
    st.stage = eased;

    // ---- failure state ---------------------------------------------------------------

    /** The link the visitor chose to cut; wins over the story's default until healed. */
    let userFailed: string | null = null;
    /** The visitor healed the default failure; stays healed until the story moves on. */
    let suppressDefault = false;
    /** What is failed right now, from either source. */
    let failed: string | null = null;
    /** Whether the last look at the story was inside the test chapter. */
    let wasTesting = false;

    const emitStatus = () => {
      statusRef.current?.({
        failedLink: failed,
        failedLabel: failed === null ? null : linkLabel(failed),
        cutOff: blastRadius(failed).map((id) => nodeById(id)?.name ?? id),
        total: NODES.length,
      });
    };

    const clearFailureMarks = () => {
      st.failedLink = -1;
      st.cutNodes.fill(0);
      st.deadLinks.fill(0);
    };

    const markFailure = (id: string) => {
      const cut = new Set(blastRadius(id));
      const dead = new Set(deadLinks(id));
      st.failedLink = LINKS.findIndex((l) => l.id === id);
      NODES.forEach((n, i) => {
        st.cutNodes[i] = cut.has(n.id) ? 1 : 0;
      });
      LINKS.forEach((l, i) => {
        st.deadLinks[i] = dead.has(l.id) ? 1 : 0;
      });
    };

    /** Work out what is failed at this point in the story; tell the parent if it changed. */
    const syncFailure = (stage: number) => {
      const testing = stage >= TEST_FROM && stage < TEST_TO;
      // A repair lasts until the story leaves the test chapter, not merely while the camera
      // is still easing into it: a quick "Repair it" must not be undone a moment later.
      if (wasTesting && !testing) suppressDefault = false;
      wasTesting = testing;
      const next =
        userFailed ?? (testing && !suppressDefault ? DEFAULT_FAILED_LINK : null);
      if (next === failed) return;
      failed = next;
      if (next !== null) markFailure(next);
      emitStatus();
    };

    // ---- drawing ---------------------------------------------------------------------

    /** Where the page's sheet area is, relative to the canvas. It doesn't move on scroll. */
    const measureDocFrame = () => {
      if (!renderer) return;
      const el = docRef.current?.current ?? null;
      if (!el) {
        renderer.setDocFrame(null);
        return;
      }
      const box = el.getBoundingClientRect();
      const own = cv.getBoundingClientRect();
      renderer.setDocFrame(
        box.width < MIN_DOC_FRAME || box.height < MIN_DOC_FRAME
          ? null
          : { x: box.left - own.left, y: box.top - own.top, w: box.width, h: box.height },
      );
    };

    const paintStatic = () => {
      const stage = Math.round(readStage());
      lastRounded = stage;
      eased = stage;
      if (stage > 2) measureDocFrame();
      syncFailure(stage);
      if (failed === null) clearFailureMarks();
      st.stage = stage;
      st.yawOffset = 0;
      st.pitchOffset = 0;
      st.time = 0;
      st.packets = false;
      st.blink = false;
      st.failAmount = failed === null ? 0 : 1;
      renderer?.draw(st);
    };

    const pointer = {
      inside: false,
      coarse: false,
      x: 0,
      y: 0,
      nx: 0,
      ny: 0,
      tx: 0,
      ty: 0,
    };

    /** Find the cable under the pointer; returns whether the highlight changed. */
    const updateHover = (): boolean => {
      const hit =
        renderer && pointer.inside && !pointer.coarse
          ? renderer.hitTest(pointer.x, pointer.y, 7)
          : -1;
      if (hit === st.hoverLink) return false;
      st.hoverLink = hit;
      cv.style.cursor = hit >= 0 ? 'pointer' : '';
      return true;
    };

    const frame = (t: number) => {
      raf = 0;
      if (disposed || mode === 'static') return;
      const now = t / 1000;
      const dt = lastTime > 0 ? clamp(now - lastTime, 0, 0.05) : 1 / 60;
      lastTime = now;

      const target = readStage();
      const before = eased;
      eased = damp(eased, target, 7, dt);
      // Heading into the last chapter: the page may have laid itself out since the last look.
      if (before <= 2 && eased > 2) measureDocFrame();
      if (Math.abs(eased - target) < 0.0005) eased = target;
      syncFailure(eased);

      const want = failed === null ? 0 : 1;
      st.failAmount = damp(st.failAmount, want, 9, dt);
      if (Math.abs(st.failAmount - want) < 0.004) st.failAmount = want;
      if (failed === null && st.failAmount === 0 && st.failedLink !== -1)
        clearFailureMarks();

      // The pointer leans the camera a little, only while the scene is still a room.
      const lean = 1 - smoothstep(0.6, 1.2, eased);
      const leanX = pointer.inside ? pointer.tx : 0;
      const leanY = pointer.inside ? pointer.ty : 0;
      pointer.nx = damp(pointer.nx, leanX, 5, dt);
      pointer.ny = damp(pointer.ny, leanY, 5, dt);
      // Once the room has flattened the lean shows nothing, so there is nothing to ease.
      if (lean === 0 || Math.abs(pointer.nx - leanX) < LEAN_SETTLED) pointer.nx = leanX;
      if (lean === 0 || Math.abs(pointer.ny - leanY) < LEAN_SETTLED) pointer.ny = leanY;
      st.yawOffset = pointer.nx * MAX_YAW_NUDGE * lean;
      st.pitchOffset = -pointer.ny * MAX_PITCH_NUDGE * lean;

      st.stage = eased;
      st.time = now;
      st.packets = mode === 'full';
      st.blink = mode === 'full';
      renderer?.draw(st);
      // The highlight is part of the drawing, so a change to it needs one more frame.
      const hoverChanged = updateHover();
      // Packets and blinking lights never rest. Without them a frame is only worth
      // drawing while something is still on its way somewhere.
      const moving =
        mode === 'full' ||
        hoverChanged ||
        eased !== readStage() ||
        st.failAmount !== want ||
        pointer.nx !== leanX ||
        pointer.ny !== leanY;
      if (moving) raf = requestAnimationFrame(frame);
    };

    const stop = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    };

    const start = () => {
      if (disposed || raf || mode === 'static' || !onScreen || document.hidden) return;
      lastTime = 0;
      raf = requestAnimationFrame(frame);
    };

    /** Something the loop draws from has changed: run it (again) until it settles. */
    const wake = () => start();

    /** Redraw now, outside the loop: after a resize, a theme change, a texture arriving. */
    const repaint = () => {
      if (disposed) return;
      if (mode === 'static') paintStatic();
      else renderer?.draw(st);
    };

    /** (Re)read the motion settings and run the loop, or the still frame, to match. */
    const configure = () => {
      stop();
      if (poll) window.clearInterval(poll);
      poll = 0;
      mode = renderer ? readMotionMode() : 'static';
      if (mode === 'static') {
        pointer.nx = 0;
        pointer.ny = 0;
        // No loop to watch the scroll position, so look at it now and then: a redraw
        // happens only when the story reaches another chapter.
        poll = window.setInterval(() => {
          if (Math.round(readStage()) !== lastRounded) paintStatic();
        }, STATIC_POLL_MS);
        paintStatic();
      } else {
        start();
      }
    };

    const resize = () => {
      const w = cv.clientWidth;
      const h = cv.clientHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const pw = Math.max(1, Math.round(w * dpr));
      const ph = Math.max(1, Math.round(h * dpr));
      measureDocFrame();
      if (w === width && h === height && cv.width === pw && cv.height === ph) {
        if (eased > 2) repaint();
        return;
      }
      width = w;
      height = h;
      cv.width = pw;
      cv.height = ph;
      renderer?.setSize(w, h, dpr);
      repaint();
    };

    // ---- the handle and the pointer --------------------------------------------------

    const failureChanged = () => {
      if (mode === 'static') paintStatic();
      else {
        syncFailure(eased);
        // The loop fades the change in, unless it may not run (off-screen, hidden tab):
        // then nothing fades, so jump there.
        wake();
        if (!raf) {
          st.failAmount = failed === null ? 0 : 1;
          if (failed === null) clearFailureMarks();
          renderer?.draw(st);
        }
      }
    };

    const heal = () => {
      userFailed = null;
      suppressDefault = true;
      failureChanged();
    };

    controls.current = {
      failNext() {
        userFailed = nextLink(failed);
        failureChanged();
      },
      heal,
      wake,
    };

    const place = (e: PointerEvent | MouseEvent) => {
      const rect = cv.getBoundingClientRect();
      pointer.x = e.clientX - rect.left;
      pointer.y = e.clientY - rect.top;
      pointer.tx = rect.width > 0 ? clamp((pointer.x / rect.width) * 2 - 1, -1, 1) : 0;
      pointer.ty = rect.height > 0 ? clamp((pointer.y / rect.height) * 2 - 1, -1, 1) : 0;
    };

    const onPointerMove = (e: PointerEvent) => {
      pointer.coarse = e.pointerType === 'touch';
      pointer.inside = !pointer.coarse;
      place(e);
      if (mode !== 'static') wake();
      else if (updateHover()) renderer?.draw(st);
    };

    const onPointerDown = (e: PointerEvent) => {
      pointer.coarse = e.pointerType === 'touch';
    };

    const onPointerLeave = () => {
      pointer.inside = false;
      if (mode !== 'static') wake();
      else if (updateHover()) renderer?.draw(st);
    };

    const onClick = (e: MouseEvent) => {
      if (!renderer) return;
      place(e);
      const hit = renderer.hitTest(pointer.x, pointer.y, pointer.coarse ? 16 : 8);
      const id = hit >= 0 ? LINKS[hit]?.id : undefined;
      if (id === undefined) {
        // A click on the bare floor mends whatever is broken.
        if (failed !== null) heal();
      } else if (id === failed) {
        heal();
      } else {
        userFailed = id;
        failureChanged();
      }
    };

    cv.addEventListener('pointermove', onPointerMove, { passive: true });
    cv.addEventListener('pointerdown', onPointerDown, { passive: true });
    cv.addEventListener('pointerleave', onPointerLeave);
    cv.addEventListener('click', onClick);
    // The page writes the stage from its scroll handler. Scroll events don't bubble, so
    // catch them on the way down; the frame this asks for runs after that handler.
    window.addEventListener('scroll', wake, { capture: true, passive: true });

    // ---- the world outside -----------------------------------------------------------

    renderer?.setPalette(readPalette());

    const rootObserver = new MutationObserver((records) => {
      let theme = false;
      let motion = false;
      for (const r of records) {
        if (r.attributeName === 'data-theme') theme = true;
        else motion = true;
      }
      if (theme) {
        renderer?.setPalette(readPalette());
        repaint();
      }
      if (motion) configure();
    });
    rootObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-reduce-motion', 'data-motion'],
    });

    const reducedQuery = systemReducedMotion();
    reducedQuery?.addEventListener?.('change', configure);

    const resizeObserver =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize);
    resizeObserver?.observe(cv);
    // The sheet area can change size without the canvas doing so.
    const docEl = docRef.current?.current ?? null;
    if (docEl) resizeObserver?.observe(docEl);
    window.addEventListener('resize', resize);

    const onVisibility = () => {
      if (document.hidden) stop();
      else start();
    };
    document.addEventListener('visibilitychange', onVisibility);

    let viewObserver: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      viewObserver = new IntersectionObserver(
        (entries) => {
          onScreen = entries[entries.length - 1]?.isIntersecting ?? true;
          if (onScreen) start();
          else stop();
        },
        { threshold: 0 },
      );
      viewObserver.observe(cv);
    }

    // Faceplates: flat fills stand in until each image has loaded (or if one never does).
    const images: HTMLImageElement[] = [];
    if (renderer) {
      for (const kind of Object.keys(PLATE_URLS) as PlateKind[]) {
        const img = new Image();
        img.decoding = 'async';
        img.onload = () => {
          if (disposed) return;
          const size = plateSize(kind);
          let texture: Texture | null = null;
          try {
            texture = rasterise(img, size.w, size.h);
          } catch {
            texture = null;
          }
          if (texture) {
            renderer.setTexture(kind, texture);
            repaint();
          }
        };
        img.src = PLATE_URLS[kind];
        images.push(img);
      }
      // Canvas text doesn't wait for a web font: ask for it, then redraw the labels.
      try {
        void document.fonts
          ?.load(`600 12px ${readPalette().font}`)
          .then(repaint)
          .catch(() => undefined);
      } catch {
        /* the fallback monospace font is fine */
      }
    }

    resize();
    emitStatus();
    configure();

    return () => {
      disposed = true;
      stop();
      if (poll) window.clearInterval(poll);
      controls.current = null;
      rootObserver.disconnect();
      resizeObserver?.disconnect();
      viewObserver?.disconnect();
      reducedQuery?.removeEventListener?.('change', configure);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
      cv.removeEventListener('pointermove', onPointerMove);
      cv.removeEventListener('pointerdown', onPointerDown);
      cv.removeEventListener('pointerleave', onPointerLeave);
      cv.removeEventListener('click', onClick);
      window.removeEventListener('scroll', wake, { capture: true });
      cv.style.cursor = '';
      for (const img of images) img.onload = null;
    };
  }, [stageRef]);

  return (
    <div
      className={className}
      style={{ position: 'relative', width: '100%', height: '100%' }}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        // pan-y: a finger on the scene scrolls the page; a tap still reaches `click`.
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          display: 'block',
          touchAction: 'pan-y',
        }}
      />
    </div>
  );
});

export default SiteScene;
