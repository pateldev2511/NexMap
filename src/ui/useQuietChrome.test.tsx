import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { useQuietChrome } from './useQuietChrome';

function Harness() {
  useQuietChrome();
  return <div data-testid="chrome" data-demote="panel" />;
}

describe('useQuietChrome pointermove', () => {
  it('walks the DOM once per target, not on every move over the same element', () => {
    const { getByTestId } = render(<Harness />);
    const el = getByTestId('chrome');
    let calls = 0;
    const real = el.closest.bind(el);
    el.closest = ((sel: string) => {
      calls++;
      return real(sel);
    }) as typeof el.closest;
    for (let i = 0; i < 5; i++) el.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }));
    expect(calls).toBe(2); // the two selectors, once
    expect(document.documentElement.dataset.quiet).not.toBe('true');
  });
});
