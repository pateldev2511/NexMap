import { describe, expect, it, vi } from 'vitest';
import { followSafariPinch } from './safariPinch';

const gesture = (type: string, scale: number) => Object.assign(new Event(type, { bubbles: true, cancelable: true }), { scale, clientX: 30, clientY: 40 });
const touch = (type: string, pointerId: number, pointerType = 'touch') => Object.assign(new Event(type, { bubbles: true }), { pointerId, pointerType });

describe('pinching in Safari', () => {
  const setup = () => {
    const el = document.createElement('div');
    document.body.append(el);
    const onPinch = vi.fn();
    return { el, onPinch, stop: followSafariPinch(el, onPinch) };
  };

  it('gives the change since the last event, and keeps the page from zooming', () => {
    const { el, onPinch } = setup();
    const events = [gesture('gesturestart', 1), gesture('gesturechange', 1.5), gesture('gesturechange', 3), gesture('gestureend', 3)];
    for (const e of events) el.dispatchEvent(e);
    expect(onPinch.mock.calls).toEqual([[1.5, 30, 40], [2, 30, 40]]);
    expect(events.every((e) => e.defaultPrevented)).toBe(true);
    // The next pinch starts from 1 again.
    el.dispatchEvent(gesture('gesturestart', 1));
    el.dispatchEvent(gesture('gesturechange', 0.5));
    expect(onPinch).toHaveBeenLastCalledWith(0.5, 30, 40);
  });

  it('leaves fingers on the glass to the pointer events, or a pinch would count twice', () => {
    const { el, onPinch } = setup();
    el.dispatchEvent(touch('pointerdown', 1));
    el.dispatchEvent(touch('pointerdown', 2));
    const e = gesture('gesturechange', 2);
    el.dispatchEvent(e);
    expect(onPinch).not.toHaveBeenCalled();
    expect(e.defaultPrevented).toBe(true);
    window.dispatchEvent(touch('pointerup', 1));
    window.dispatchEvent(touch('pointercancel', 2));
    el.dispatchEvent(gesture('gesturechange', 4));
    expect(onPinch).toHaveBeenCalledWith(2, 30, 40);
  });

  it('stops', () => {
    const { el, onPinch, stop } = setup();
    stop();
    el.dispatchEvent(gesture('gesturechange', 2));
    expect(onPinch).not.toHaveBeenCalled();
  });
});
