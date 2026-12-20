import { useEffect, useState } from 'react';
import { getMotionLevel, getReduceMotion, type MotionLevel } from '@/lib/prefs';

/**
 * How much the home screen may move, from the two switches the app already has:
 * Reduced motion (the Settings toggle or the system preference) turns everything
 * off; otherwise the Settings motion dial decides. `off` means a static page with
 * ordinary scrolling.
 */
export function readHomeMotion(): MotionLevel {
  const systemReduce =
    typeof matchMedia === 'function' &&
    matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (systemReduce || getReduceMotion()) return 'off';
  return getMotionLevel();
}

/** Live value of {@link readHomeMotion}: follows the system setting and Settings. */
export function useHomeMotion(): MotionLevel {
  const [level, setLevel] = useState<MotionLevel>(readHomeMotion);

  useEffect(() => {
    const update = () => setLevel(readHomeMotion());
    const mq =
      typeof matchMedia === 'function'
        ? matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    mq?.addEventListener?.('change', update);
    // Settings writes these attributes on <html> when either switch changes.
    const mo = new MutationObserver(update);
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-reduce-motion', 'data-motion'],
    });
    update();
    return () => {
      mq?.removeEventListener?.('change', update);
      mo.disconnect();
    };
  }, []);

  return level;
}
