import { useCallback, useEffect, useRef, type RefObject } from 'react';

/** How long after the last viewport change to wait before re-drawing crisply. */
const SETTLE_MS = 140;

/**
 * Keep panning and zooming a big SVG on the graphics card.
 *
 * `will-change: transform` lets the browser move and scale the picture it already has instead
 * of repainting thousands of shapes per frame. Left on, zoomed content would stay blurry (it
 * is a scaled bitmap), so it is dropped as soon as the gesture settles and the browser
 * re-draws once at the new scale. Call the returned function on every viewport change.
 */
export function useGestureLayer(ref: RefObject<HTMLElement | SVGElement | null>): () => void {
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return useCallback(() => {
    const el = ref.current;
    if (!el) return;
    if (el.style.willChange !== 'transform') {
      el.style.willChange = 'transform';
      el.setAttribute('data-moving', ''); // for styles: hold animations that would repaint it
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      el.style.willChange = '';
      el.removeAttribute('data-moving');
    }, SETTLE_MS);
  }, [ref]);
}
