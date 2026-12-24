import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { keyboardRouter } from '@/input/router';
import { RichTextEditor } from './RichTextEditor';

const noop = () => {};
const setup = () => render(<RichTextEditor value="" onChange={noop} onCommit={noop} />);

describe('RichTextEditor toolbar', () => {
  const original = document.execCommand;
  afterEach(() => {
    document.execCommand = original;
  });

  it('is a labelled toolbar with a single tab stop and arrow-key roving', () => {
    document.execCommand = () => true;
    setup();
    const bar = screen.getByRole('toolbar', { name: 'Text formatting' });
    const buttons = Array.from(bar.querySelectorAll('button'));
    expect(buttons.filter((b) => b.tabIndex === 0)).toHaveLength(1);
    buttons[0]!.focus();
    fireEvent.keyDown(buttons[0]!, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(buttons[1]);
    expect(buttons[1]!.tabIndex).toBe(0);
    expect(buttons[0]!.tabIndex).toBe(-1);
    fireEvent.keyDown(buttons[1]!, { key: 'End' });
    expect(document.activeElement).toBe(buttons[buttons.length - 1]);
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(buttons[0]);
    fireEvent.keyDown(buttons[0]!, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(buttons[buttons.length - 1]);
    fireEvent.keyDown(document.activeElement!, { key: 'Home' });
    expect(document.activeElement).toBe(buttons[0]);
  });

  it('keeps toolbar arrow keys from the canvas (no device nudge)', () => {
    document.execCommand = () => true;
    const seen: string[] = [];
    const detach = keyboardRouter.install(window);
    const off = keyboardRouter.registerCanvas('rte-test', {
      cancelActiveGesture: () => {},
      hasActiveGesture: () => false,
      handleKey: (e) => {
        seen.push(e.key);
        return true;
      },
      handleKeyUp: () => {},
    });
    try {
      setup();
      const first = screen.getByRole('toolbar').querySelector('button')!;
      first.focus();
      fireEvent.keyDown(first, { key: 'ArrowRight' });
      fireEvent.keyDown(document.activeElement!, { key: 'End' });
      expect(seen).toEqual([]);
      // Keys the toolbar does not use still reach the editor's shortcuts.
      fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
      expect(seen).toEqual(['ArrowDown']);
    } finally {
      off();
      detach();
    }
  });

  it('disables formatting with an explanation when execCommand is missing', () => {
    (document as unknown as { execCommand?: unknown }).execCommand = undefined;
    setup();
    const bold = screen.getByRole('button', { name: 'Bold' }) as HTMLButtonElement;
    expect(bold.disabled).toBe(true);
    expect(bold.title).toMatch(/unavailable/i);
  });
});
