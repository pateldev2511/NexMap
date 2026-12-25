/**
 * #82: the live preview re-serialises only when something that changes the SVG
 * changes. Scale, JPEG quality and file name never do.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';

vi.mock('@/io/export', async (orig) => {
  const real = await orig<typeof import('@/io/export')>();
  return { ...real, exportDiagramSvg: vi.fn(real.exportDiagramSvg) };
});

import { exportDiagramSvg } from '@/io/export';
import { ExportDialog } from './ExportDialog';
import { useProjectStore } from '@/store/projectStore';

const spy = vi.mocked(exportDiagramSvg);

beforeEach(() => {
  spy.mockClear();
});

describe('ExportDialog preview', () => {
  it('does not re-serialise for scale or file name, and does once per render option', async () => {
    const s = useProjectStore.getState();
    // Make sure there is something to preview.
    if (s.devicesAll().length === 0) {
      const add = (s as unknown as Record<string, unknown>).addDevice as ((...a: unknown[]) => unknown) | undefined;
      add?.('router', { x: 0, y: 0 });
    }
    render(<ExportDialog onClose={() => {}} />);
    await act(async () => {});
    const initial = spy.mock.calls.length;
    expect(initial).toBeGreaterThanOrEqual(1);

    const slider = screen.getByRole('slider') as HTMLInputElement;
    await act(async () => {
      fireEvent.change(slider, { target: { value: '3' } });
    });
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Filename'), { target: { value: 'my-diagram' } });
    });
    expect(spy.mock.calls.length).toBe(initial);

    const labels = screen.getByLabelText('Include device names');
    await act(async () => {
      fireEvent.click(labels);
    });
    expect(spy.mock.calls.length).toBe(initial + 1);
  });
});

describe('ExportDialog documentation formats', () => {
  it.each([
    ['Documentation (HTML)', /sections? ·/],
    ['Documentation (Markdown)', /sections? ·/],
  ])('%s hides Scope, shows a text preview and a contents summary', async (label, summary) => {
    render(<ExportDialog onClose={() => {}} />);
    expect(screen.getByLabelText('Scope')).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: label }));
    });
    expect(screen.queryByLabelText('Scope')).toBeNull();
    expect(screen.queryByAltText('Export preview')).toBeNull();
    expect(screen.getByLabelText('Documentation preview')).toBeTruthy();
    expect(screen.getByText(summary)).toBeTruthy();
    expect(screen.queryByText('Scale / DPI')).toBeNull();
    if (label.includes('Markdown')) {
      expect(screen.queryByLabelText('Projection')).toBeNull();
      expect(screen.getByLabelText('Documentation preview').querySelector('pre')).toBeTruthy();
    } else {
      expect(screen.getByLabelText('Projection')).toBeTruthy();
      expect(screen.getByLabelText('Documentation preview').querySelector('ol')).toBeTruthy();
    }
  });

  it('does not rebuild the document while typing a filename', async () => {
    render(<ExportDialog onClose={() => {}} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Documentation (Markdown)' }));
    });
    const before = screen.getByLabelText('Documentation preview').textContent;
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Filename'), { target: { value: 'x' } });
    });
    expect(screen.getByLabelText('Documentation preview').textContent).toBe(before);
  });
});

describe('ExportDialog and hidden layers', () => {
  const s = () => useProjectStore.getState();
  const svg = () => decodeURIComponent((screen.getByAltText('Export preview') as HTMLImageElement).src);
  let hiddenLayer: string;
  beforeEach(() => {
    s().newProject('2026-01-01T00:00:00.000Z');
    const seen = s().addDeviceAt('router', 0, 0);
    s().updateDevice(seen, {}, { name: 'Seen' });
    hiddenLayer = s().addLayer();
    s().setActiveLayer(hiddenLayer);
    const unseen = s().addDeviceAt('access-point', 200, 0);
    s().updateDevice(unseen, {}, { name: 'Unseen' });
    s().connect(seen, unseen);
    s().setLayerVisible(hiddenLayer, false);
  });

  it('leaves out what they hold, says so, and includes it on request', async () => {
    render(<ExportDialog onClose={() => {}} />);
    await act(async () => {});
    expect(svg()).toContain('Seen');
    expect(svg()).not.toContain('Unseen');
    expect(screen.getByText('Leaves out 2 items on hidden layers.')).toBeTruthy();
    await act(async () => void fireEvent.click(screen.getByLabelText(/Include what is on them \(2 items\)/)));
    expect(svg()).toContain('Unseen');
    expect(screen.getByText('Hidden layers are included.')).toBeTruthy();
  });

  it('the package leaves them out of all but the project file, and says so', async () => {
    render(<ExportDialog onClose={() => {}} />);
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'ZIP package' })));
    expect(svg()).not.toContain('Unseen');
    expect(screen.getByText(/Leaves out 2 items on hidden layers\. Only project\.nexmap.* keeps everything/)).toBeTruthy();
  });

  it('the documentation follows the same choice', async () => {
    render(<ExportDialog onClose={() => {}} />);
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Documentation (Markdown)' })));
    const text = () => screen.getByLabelText('Documentation preview').textContent!;
    expect(text()).toContain('Seen');
    expect(text()).not.toContain('Unseen');
    expect(text()).toContain('Left out: 1 device and 1 connection on hidden layers');
    expect(screen.getByText('Leaves out 2 items on hidden layers and says so in the document.')).toBeTruthy();
    await act(async () => void fireEvent.click(screen.getByLabelText(/Include what is on them/)));
    expect(text()).toContain('Unseen');
    expect(text()).not.toContain('Left out');
  });

  it('nothing hidden, nothing asked', async () => {
    s().setLayerVisible(hiddenLayer, true);
    render(<ExportDialog onClose={() => {}} />);
    await act(async () => {});
    expect(screen.queryByText('Hidden layers')).toBeNull();
    expect(svg()).toContain('Unseen');
  });
});
