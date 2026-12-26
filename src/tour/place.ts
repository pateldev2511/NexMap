/** Where the card of a tour stands: never on what it points at, and always whole. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export type Tail = 'left' | 'right' | 'top' | 'bottom' | null;

const EDGE = 12;
const GAP = 16;
/** Up to this width the card is as wide as the screen. */
export const PHONE = 640;

const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(v, Math.max(low, high)));
const meets = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export function placeCard(target: Box | null, card: { w: number; h: number }, view: { w: number; h: number }, stands: 'beside' | 'away'): { x: number; y: number; tail: Tail } {
  const right = view.w - card.w - EDGE;
  const low = view.h - card.h - EDGE;
  if (view.w <= PHONE) {
    // Across the screen, at its foot; or at its head when the foot is what it is about.
    const x = Math.max(0, (view.w - card.w) / 2);
    const foot = { x, y: low, ...card };
    const onFoot = target !== null && meets(target, { ...foot, y: low - GAP });
    return { x, y: onFoot ? clamp(target.y - card.h - GAP, EDGE, low) : low, tail: null };
  }
  if (!target) return { x: right, y: low - 40, tail: null };
  const cx = target.x + target.w / 2;
  const cy = target.y + target.h / 2;
  if (stands === 'beside') {
    const y = clamp(cy - card.h / 2, EDGE, low);
    const x = clamp(cx - card.w / 2, EDGE, right);
    const ways: { x: number; y: number; tail: Tail; fits: boolean }[] = [
      { x: target.x - card.w - GAP, y, tail: 'right', fits: target.x - card.w - GAP >= EDGE },
      { x: target.x + target.w + GAP, y, tail: 'left', fits: target.x + target.w + GAP <= right },
      { x, y: target.y + target.h + GAP, tail: 'top', fits: target.y + target.h + GAP <= low },
      { x, y: target.y - card.h - GAP, tail: 'bottom', fits: target.y - card.h - GAP >= EDGE },
    ];
    // Away from the middle first, where the work is.
    const order = cx < view.w / 3 ? [1, 0, 2, 3] : cx > (view.w * 2) / 3 ? [0, 2, 3, 1] : cy < view.h / 4 ? [2, 0, 1, 3] : cy > (view.h * 3) / 4 ? [3, 0, 1, 2] : [0, 1, 2, 3];
    const way = order.map((i) => ways[i]!).find((w) => w.fits);
    if (way) return { x: way.x, y: way.y, tail: way.tail };
  }
  // Over the panel at the other side of the window.
  const y = clamp(low - 44, EDGE, low);
  return { x: cx > view.w / 2 ? EDGE : right, y, tail: null };
}
