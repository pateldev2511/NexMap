/**
 * Pinching a trackpad in Safari. Other browsers report it as Ctrl+wheel; Safari sends gesture
 * events of its own, and zooms the whole page when nobody takes them.
 *
 * An iPhone or iPad sends them for two fingers on the glass too. Those arrive as pointer events
 * as well, which the canvases already follow, so here they only keep the page still.
 */
type GestureEvt = Event & { scale?: number; clientX?: number; clientY?: number };

/** `onPinch` gets how much larger to draw since the last event, and where. Returns the way to stop. */
export function followSafariPinch(el: HTMLElement, onPinch: (factor: number, clientX: number, clientY: number) => void): () => void {
  let last = 1;
  const touches = new Set<number>();
  const down = (e: PointerEvent) => {
    if (e.pointerType === 'touch') touches.add(e.pointerId);
  };
  const up = (e: PointerEvent) => {
    touches.delete(e.pointerId);
  };
  const start = (e: Event) => {
    e.preventDefault();
    last = (e as GestureEvt).scale || 1;
  };
  const change = (e: Event) => {
    e.preventDefault();
    const { scale, clientX, clientY } = e as GestureEvt;
    const now = scale || last;
    const factor = now / last;
    last = now;
    if (touches.size > 0 || factor === 1) return;
    const r = el.getBoundingClientRect();
    onPinch(factor, clientX ?? r.left + r.width / 2, clientY ?? r.top + r.height / 2);
  };
  const end = (e: Event) => {
    e.preventDefault();
    last = 1;
  };
  el.addEventListener('gesturestart', start);
  el.addEventListener('gesturechange', change);
  el.addEventListener('gestureend', end);
  el.addEventListener('pointerdown', down, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', up, true);
  return () => {
    el.removeEventListener('gesturestart', start);
    el.removeEventListener('gesturechange', change);
    el.removeEventListener('gestureend', end);
    el.removeEventListener('pointerdown', down, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('pointercancel', up, true);
  };
}
