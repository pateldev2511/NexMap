import { useEffect, useRef, type RefObject } from 'react';

/** The part of Lenis the home screen uses (keeps the import lazy and the type small). */
type Scroller = {
  scrollTo(
    target: number | HTMLElement,
    options?: { offset?: number; immediate?: boolean },
  ): void;
  destroy(): void;
};

/**
 * Smooth, eased wheel scrolling for the home screen (the bundled `lenis` library).
 *
 * Lenis only smooths how the scroll position gets there: the page still scrolls a
 * real element, so the keyboard, the scrollbar, touch, find-in-page and assistive
 * tech all behave as usual, and every scroll effect reads the ordinary scroll
 * position. It loads after first paint and is skipped entirely when motion is off,
 * where the browser's own scrolling takes over.
 */
export function useSmoothScroll(
  wrapper: RefObject<HTMLElement>,
  content: RefObject<HTMLElement>,
  enabled: boolean,
) {
  const lenisRef = useRef<Scroller | null>(null);

  useEffect(() => {
    const el = wrapper.current;
    const inner = content.current;
    if (!enabled || !el || !inner) return;
    let cancelled = false;
    let instance: Scroller | null = null;
    void import('lenis')
      .then(({ default: Lenis }) => {
        if (cancelled) return;
        instance = new Lenis({
          wrapper: el,
          content: inner,
          autoRaf: true,
          lerp: 0.11,
          wheelMultiplier: 0.95,
          // Lists inside the page (quick launch results) keep their own scrolling.
          allowNestedScroll: true,
        });
        lenisRef.current = instance;
      })
      .catch(() => {
        /* Native scrolling is already working; nothing to recover. */
      });
    return () => {
      cancelled = true;
      instance?.destroy();
      lenisRef.current = null;
    };
  }, [wrapper, content, enabled]);

  /** Scroll an element to the top of the page, smoothly when smoothing is on. */
  function scrollToEl(target: HTMLElement | null, offset = 0) {
    if (!target) return;
    const lenis = lenisRef.current;
    if (lenis) {
      lenis.scrollTo(target, { offset });
      return;
    }
    const el = wrapper.current;
    if (!el) return;
    const top =
      target.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
    el.scrollTo({ top: top + offset, behavior: enabled ? 'smooth' : 'auto' });
  }

  return { scrollToEl };
}
