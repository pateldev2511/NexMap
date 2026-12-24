/**
 * Scroll story maths for the home screen (pure, tested).
 *
 * The page has anchors down its length: the middle of the hero, then the middle of
 * each story step. The "stage" is where the middle of the viewport sits among them:
 * 0 at the hero, 1 at the first step, and so on, with fractions in between. The
 * 3D scene eases toward this number, so the same value drives every scroll effect.
 */

/** Clamp to [0, 1]. */
export function clamp01(n: number): number {
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

/**
 * Hold near each anchor, move in between: the first and last `hold` of every
 * segment are flat, so a step's text can be read without the scene drifting.
 */
export function withHold(fraction: number, hold = 0.18): number {
  const span = 1 - hold * 2;
  if (span <= 0) return fraction < 0.5 ? 0 : 1;
  const t = clamp01((fraction - hold) / span);
  return t * t * (3 - 2 * t); // smoothstep
}

/**
 * The stage for a viewport whose middle is at `y` (in the scroller's content
 * coordinates), given the anchors' positions in ascending order.
 */
export function stageAt(y: number, anchors: readonly number[], hold = 0.18): number {
  const last = anchors.length - 1;
  if (last < 0) return 0;
  const first = anchors[0] ?? 0;
  if (y <= first) return 0;
  for (let i = 0; i < last; i++) {
    const a = anchors[i] ?? 0;
    const b = anchors[i + 1] ?? a;
    if (y < b) return b > a ? i + withHold((y - a) / (b - a), hold) : i;
  }
  return last;
}

/** How far through the whole story the viewport is, 0 to 1 (drives the cable). */
export function storyProgress(y: number, anchors: readonly number[]): number {
  const first = anchors[0];
  const end = anchors[anchors.length - 1];
  if (first === undefined || end === undefined || end <= first) return 0;
  return clamp01((y - first) / (end - first));
}
