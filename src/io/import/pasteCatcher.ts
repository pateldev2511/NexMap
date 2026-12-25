/**
 * Pasting on the canvas in WebKit (Safari, GNOME Web). It sends a paste to the page only while
 * something is focused that text can go into, and the canvas isn't that. So the moment the
 * shortcut is pressed, an empty field out of sight gets the focus, and gives it back right after.
 */
import { isTextTarget } from '@/input/router';

/** The engine of Safari, and of every browser on an iPhone or iPad. */
export const isWebKit = (): boolean => typeof navigator !== 'undefined' && /^Apple/.test(navigator.vendor ?? '');

/** When no paste follows the shortcut, the focus goes back after this. */
const WAIT_MS = 600;

export interface PasteCatcher {
  /** Whether this paste landed in the field, so it is meant for the canvas. */
  caught: (e: ClipboardEvent) => boolean;
  remove: () => void;
}

export function pasteCatcher(): PasteCatcher {
  const field = document.createElement('textarea');
  field.tabIndex = -1;
  field.setAttribute('aria-hidden', 'true');
  field.dataset.pasteCatcher = '';
  // Fixed and in view, or the browser would scroll to it.
  field.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none;border:0;padding:0;resize:none;font-size:16px';
  document.body.append(field);
  let before: Element | null = null;
  let timer = 0;
  const giveBack = () => {
    window.clearTimeout(timer);
    field.value = '';
    if (document.activeElement === field) {
      const to = before as (Element & Partial<HTMLElement>) | null;
      if (to?.isConnected && to.focus) to.focus({ preventScroll: true });
      if (document.activeElement === field) field.blur();
    }
    before = null;
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (document.activeElement === field) {
      // Another key before the paste came: it belongs to the canvas.
      if (!e.metaKey && !e.ctrlKey) giveBack();
      return;
    }
    if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'v' || isTextTarget(e.target)) return;
    before = document.activeElement;
    field.focus({ preventScroll: true });
    timer = window.setTimeout(giveBack, WAIT_MS);
  };
  window.addEventListener('keydown', onKeyDown, true);
  return {
    caught(e) {
      if (e.target !== field) return false;
      giveBack();
      return true;
    },
    remove() {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown, true);
      field.remove();
    },
  };
}
