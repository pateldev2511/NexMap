/** The home screen's entry contract: every way in is there, once, and works. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { forwardRef } from 'react';
import { DesignerChooser } from './DesignerChooser';
import { TEMPLATES } from '@/model/templates';
import { RACK_TEMPLATES } from '@/rack/rackTemplates';
import { setReduceMotion } from '@/lib/prefs';

// The 3D model is a canvas; these tests are about the page around it.
vi.mock('./home/scene/SiteScene', () => {
  const SiteScene = forwardRef<unknown, { className?: string }>(function SiteScene() {
    return <div data-testid="site-scene" />;
  });
  return { default: SiteScene, SiteScene };
});

function setup(extra: Partial<Parameters<typeof DesignerChooser>[0]> = {}) {
  const props = {
    onPick: vi.fn(),
    onOpen: vi.fn(),
    onStart: vi.fn(),
    onBoth: vi.fn(),
    onToggleTheme: vi.fn(),
    theme: 'dark' as const,
    ...extra,
  };
  render(<DesignerChooser {...props} />);
  return props;
}

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  setReduceMotion(false);
});

describe('DesignerChooser (home screen)', () => {
  it('offers each designer and Open exactly once, and they work', () => {
    const p = setup();
    expect(screen.getByRole('dialog', { name: 'Choose a designer' })).toBeInTheDocument();
    // getByRole throws if more than one matches: the e2e suite relies on that.
    fireEvent.click(screen.getByRole('button', { name: /Network Designer/ }));
    fireEvent.click(screen.getByRole('button', { name: /Rack Designer/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Open a .nexmap file' }));
    expect(p.onPick).toHaveBeenNthCalledWith(1, 'network');
    expect(p.onPick).toHaveBeenNthCalledWith(2, 'rack');
    expect(p.onOpen).toHaveBeenCalledTimes(1);
  });

  it('puts the Network Designer first in the keyboard order, focused on arrival', () => {
    setup();
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: /Network Designer/ }),
    );
  });

  it('lists every ready-made network and rack, and starts from the one picked', () => {
    const p = setup();
    const region = screen.getByRole('region', {
      name: /Start from one that is already drawn/,
    });
    const cards = within(region).getAllByRole('button');
    expect(cards).toHaveLength(TEMPLATES.filter((t) => t.category !== 'general').length + RACK_TEMPLATES.length);
    fireEvent.click(within(region).getByRole('button', { name: /Branch office/ }));
    expect(p.onStart).toHaveBeenLastCalledWith({ what: 'network', template: 'branch-office' });
    fireEvent.click(within(region).getByRole('button', { name: /Home lab \(6U\)/ }));
    expect(p.onStart).toHaveBeenLastCalledWith({ what: 'rack', template: 'home-lab-6u' });
  });

  it('offers racks and a diagram together', () => {
    const p = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Design both' }));
    expect(p.onBoth).toHaveBeenCalledTimes(1);
  });

  it('hides the template section when no template handler is given', () => {
    setup({ onStart: undefined });
    expect(screen.queryByText(/already drawn/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Start from a template/ })).toBeNull();
  });

  it('quick launch (⌘K) finds designers, Open and templates', () => {
    const p = setup();
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    const input = screen.getByLabelText('Quick launch search');
    fireEvent.change(input, { target: { value: 'branch' } });
    fireEvent.click(screen.getByRole('option', { name: /Branch office/ }));
    expect(p.onStart).toHaveBeenLastCalledWith({ what: 'network', template: 'branch-office' });
    expect(screen.queryByLabelText('Quick launch search')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /^Search/ }));
    fireEvent.change(screen.getByLabelText('Quick launch search'), {
      target: { value: 'open' },
    });
    fireEvent.click(screen.getByRole('option', { name: /Open a \.nexmap file/ }));
    expect(p.onOpen).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /^Search/ }));
    fireEvent.change(screen.getByLabelText('Quick launch search'), { target: { value: 'server room' } });
    fireEvent.click(screen.getByRole('option', { name: /Office server room.*Ready-made rack/ }));
    expect(p.onStart).toHaveBeenLastCalledWith({ what: 'rack', template: 'office-server-room-24u' });
  });

  it('theme toggle says where it goes', () => {
    const p = setup({ theme: 'light' });
    fireEvent.click(screen.getByRole('button', { name: 'Switch to dark theme' }));
    expect(p.onToggleTheme).toHaveBeenCalledTimes(1);
  });

  it('allows motion by default', () => {
    setup();
    expect(screen.getByRole('dialog', { name: 'Choose a designer' })).toHaveAttribute(
      'data-motion-level',
      'full',
    );
  });

  it('is static with Reduced motion on', () => {
    setReduceMotion(true);
    setup();
    expect(screen.getByRole('dialog', { name: 'Choose a designer' })).toHaveAttribute(
      'data-motion-level',
      'off',
    );
  });

  it('opens the reel from the local-first section', () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: /See NexMap in motion/ }));
    expect(
      screen.getByRole('dialog', { name: 'NexMap motion reel' }),
    ).toBeInTheDocument();
  });
});
