import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pasteCatcher, type PasteCatcher } from './pasteCatcher';

const press = (key: string, more: KeyboardEventInit = {}) =>
  (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more }));

describe('pasting on the canvas in WebKit', () => {
  let canvas: HTMLDivElement;
  let catcher: PasteCatcher;
  const field = () => document.querySelector<HTMLTextAreaElement>('[data-paste-catcher]')!;
  beforeEach(() => {
    vi.useFakeTimers();
    canvas = document.createElement('div');
    canvas.tabIndex = -1;
    document.body.append(canvas);
    canvas.focus();
    catcher = pasteCatcher();
  });
  afterEach(() => {
    catcher.remove();
    canvas.remove();
    vi.useRealTimers();
  });

  it('takes the focus for the shortcut only, and gives it back with the paste', () => {
    press('v');
    press('c', { ctrlKey: true });
    expect(document.activeElement).toBe(canvas);
    press('v', { metaKey: true });
    expect(document.activeElement).toBe(field());
    const e = new Event('paste', { bubbles: true });
    const seen: boolean[] = [];
    window.addEventListener('paste', (x) => seen.push(catcher.caught(x as ClipboardEvent)), { once: true });
    field().dispatchEvent(e);
    expect(seen).toEqual([true]);
    expect(document.activeElement).toBe(canvas);
  });

  it('leaves text fields alone, and gives the focus back when nothing is pasted', () => {
    const input = document.createElement('input');
    document.body.append(input);
    input.focus();
    press('v', { ctrlKey: true });
    expect(document.activeElement).toBe(input);
    input.remove();
    canvas.focus();
    press('v', { ctrlKey: true });
    vi.advanceTimersByTime(1000);
    expect(document.activeElement).toBe(canvas);
    press('v', { ctrlKey: true });
    press('Escape');
    expect(document.activeElement).toBe(canvas);
  });
});
