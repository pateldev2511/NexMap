/** First-run gallery (#69): shown for an untouched project, gone once it is edited. */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useProjectStore } from '@/store/projectStore';
import { FirstRun, shouldShowFirstRun } from './FirstRun';
import { projectSides } from '@/model/projectKind';
import { isParked } from '@/model/parked';
import { RACK_TEMPLATES } from '@/rack/rackTemplates';
import { buildStart, type ProjectStart } from './projectStart';

const NOW = '2026-01-01T00:00:00.000Z';
const s = () => useProjectStore.getState();
const base = { done: false, recoverable: false, mode: 'network' as const };

beforeEach(() => {
  s().newProject(NOW);
});

describe('shouldShowFirstRun', () => {
  it('shows on a fresh start: revision 0 after boot-time validation, newProject and loadDoc', () => {
    expect(s().docRevision).toBe(0);
    s().runValidation(); // what the app's debounced validation does on mount
    expect(s().docRevision).toBe(0);
    expect(shouldShowFirstRun({ ...base, docRevision: s().docRevision })).toBe(true);
  });

  it('hides once the document is mutated by a non-template path (NexText)', () => {
    const r = s().applyNexText('router R1\nswitch SW1\nR1 - SW1');
    expect(r.ok).toBe(true);
    expect(s().docRevision).toBeGreaterThan(0);
    expect(shouldShowFirstRun({ ...base, docRevision: s().docRevision })).toBe(false);
  });

  it('hides after a plain edit, and returns after New project resets the revision', () => {
    s().addDeviceAt('router', 10, 10);
    expect(shouldShowFirstRun({ ...base, docRevision: s().docRevision })).toBe(false);
    s().newProject(NOW);
    expect(s().docRevision).toBe(0);
    expect(shouldShowFirstRun({ ...base, docRevision: s().docRevision })).toBe(true);
  });

  it('still defers to recovery, a finished start, and the rack designer', () => {
    expect(shouldShowFirstRun({ ...base, docRevision: 0, recoverable: true })).toBe(false);
    expect(shouldShowFirstRun({ ...base, docRevision: 0, done: true })).toBe(false);
    expect(shouldShowFirstRun({ ...base, docRevision: 0, mode: 'rack' })).toBe(false);
    expect(shouldShowFirstRun({ ...base, docRevision: 0, mode: null })).toBe(false);
  });
});

function setup(extra: Partial<Parameters<typeof FirstRun>[0]> = {}) {
  const props = { onStart: vi.fn(), onClose: vi.fn(), onOpenFile: vi.fn(), ...extra };
  return { ...props, ...render(<FirstRun {...props} />) };
}
const kind = (name: RegExp) => screen.getByRole('radio', { name });

describe('FirstRun', () => {
  it('Escape and ✕ close it without touching the document, and ✕ says what that means', () => {
    const { onClose, unmount } = setup();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: /Close and start with a blank project/ }));
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(s().docRevision).toBe(0);
    unmount();
    setup({ replacing: true });
    expect(screen.getByRole('button', { name: 'Close and keep the open project' })).toBeInTheDocument();
  });

  it('asks what to design, and each answer has its own starting points', () => {
    const { onStart } = setup();
    expect(kind(/^Network diagram/)).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('button', { name: /^Branch office/ }));
    expect(onStart).toHaveBeenLastCalledWith({ what: 'network', template: 'branch-office' });

    fireEvent.click(kind(/^Racks/));
    expect(screen.queryByRole('button', { name: /^Branch office/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^12U · 19" wall-mount/ }));
    expect(onStart).toHaveBeenLastCalledWith({ what: 'rack', size: 'wall-12u' });
    fireEvent.click(screen.getByRole('button', { name: /^Home lab \(6U\)/ }));
    expect(onStart).toHaveBeenLastCalledWith({ what: 'rack', template: 'home-lab-6u' });

    fireEvent.click(kind(/^Both/));
    fireEvent.click(screen.getByRole('button', { name: /^Enterprise core/ }));
    expect(onStart).toHaveBeenLastCalledWith({ what: 'both', template: 'ent-core-42u' });
  });

  it('starts on the kind it is given, and the arrow keys change it', () => {
    setup({ initial: 'rack' });
    const racks = kind(/^Racks/);
    expect(racks).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(racks, { key: 'ArrowRight' });
    expect(kind(/^Both/)).toHaveAttribute('aria-checked', 'true');
    expect(document.activeElement).toBe(kind(/^Both/));
    fireEvent.keyDown(kind(/^Both/), { key: 'ArrowRight' });
    expect(kind(/^Network diagram/)).toHaveAttribute('aria-checked', 'true');
  });

  it('hands over a picked file', () => {
    const { onOpenFile, container } = setup();
    const file = new File(['x'], 'mine.nexmap');
    fireEvent.change(container.querySelector('input[type=file]')!, { target: { files: [file] } });
    expect(onOpenFile).toHaveBeenCalledWith(file);
  });
});

describe('buildStart', () => {
  const sides = (start: ProjectStart) => {
    const { doc, designer } = buildStart(start, NOW);
    return { ...projectSides(doc), designer, name: doc.project.name, racks: doc.racks.length };
  };

  it('racks alone have nothing on a diagram, and open in the Rack Designer', () => {
    expect(sides({ what: 'rack', size: 'wall-6u' })).toMatchObject({ network: false, rack: true, designer: 'rack', racks: 1 });
    for (const t of RACK_TEMPLATES)
      expect(sides({ what: 'rack', template: t.id }), t.id).toMatchObject({ network: false, rack: true, designer: 'rack', name: t.label });
  });

  it('both puts the network gear of the rack on the diagram, once each and spread out', () => {
    const { doc, designer } = buildStart({ what: 'both', template: 'ent-core-42u' }, NOW);
    expect(designer).toBe('network');
    const drawn = doc.devices.filter((d) => !isParked(d));
    expect(drawn.length).toBeGreaterThan(8);
    expect(new Set(drawn.map((d) => `${d.x},${d.y}`)).size).toBe(drawn.length);
    expect(drawn.every((d) => d.rackId && d.type !== 'ups' && d.type !== 'patch-panel')).toBe(true);
  });

  it('a network has no racks, and an unknown name still gives a project', () => {
    expect(sides({ what: 'network', template: 'home-wifi' })).toMatchObject({ network: true, rack: false, designer: 'network' });
    expect(sides({ what: 'rack', template: 'no-such' })).toMatchObject({ rack: true, racks: 1 });
  });

  it('gives the size that was picked', () => {
    expect(buildStart({ what: 'rack', size: 'std-24u' }, NOW).doc.racks[0]).toMatchObject({ ruHeight: 24, depthMm: 550, name: '24U' });
  });
});
