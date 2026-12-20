import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useProjectStore } from '@/store/projectStore';
import { createDevice, createEmptyDocument, createSubnet } from '@/model/schema';
import type { Device, NexMapDocument } from '@/model/types';
import { diffDocuments } from '@/model/designDiff';
import { downloadBlob } from '@/io/export/raster';
import { CompareDialog } from './CompareDialog';

vi.mock('@/io/export/raster', () => ({ downloadBlob: vi.fn() }));

const NOW = '2026-01-01T00:00:00.000Z';
const LAYER = 'L';
const s = () => useProjectStore.getState();

function doc(devices: Device[] = [], name = 'Campus'): NexMapDocument {
  const d = createEmptyDocument(NOW);
  d.project = { ...d.project, name };
  return { ...d, devices };
}
const dev = (id: string, name: string, p: Partial<Device> = {}) =>
  createDevice('router', 0, 0, LAYER, { id, name, ...p });

function load(d: NexMapDocument) {
  act(() => s().loadDoc(d));
}

function open(onClose = vi.fn()) {
  const r = render(<CompareDialog onClose={onClose} />);
  return { ...r, onClose };
}

async function feed(container: HTMLElement, content: string, name = 'old.nexmap') {
  const input = container.querySelector('input[type=file]') as HTMLInputElement;
  const file = new File([content], name, { type: 'application/json' });
  fireEvent.change(input, { target: { files: [file] } });
}
const feedDoc = (c: HTMLElement, d: NexMapDocument, name?: string) =>
  feed(c, JSON.stringify(d), name);

beforeEach(() => {
  vi.mocked(downloadBlob).mockClear();
  s().newProject(NOW);
});

function setup() {
  const before = doc([dev('1', 'core'), dev('2', 'old-sw'), dev('3', 'edge', { managementIp: '10.0.0.1' })]);
  const after = doc([dev('1', 'core'), dev('3', 'edge', { managementIp: '10.0.0.9' }), dev('4', 'new-ap')]);
  load(after);
  return { before, after };
}

describe('CompareDialog', () => {
  it('is a named modal with a read-only helper and a file picker', () => {
    open();
    expect(screen.getByRole('dialog', { name: 'Compare with another version' })).toBeTruthy();
    expect(screen.getByText(/nothing is uploaded/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Choose a file' })).toBeTruthy();
  });

  it('shows the summary and the before/after labels', async () => {
    const { before } = setup();
    const { container } = open();
    await feedDoc(container, before, 'v1.nexmap');
    await screen.findByText(/Comparing/);
    expect(screen.getByText('v1.nexmap')).toBeTruthy();
    expect(screen.getByText(/\(before\)/)).toBeTruthy();
    expect(screen.getByText('Campus')).toBeTruthy();
    expect(screen.getByText(diffDocuments(before, s().getDocument()).summary)).toBeTruthy();
  });

  it('lists added, removed and changed rows with field text', async () => {
    const { before } = setup();
    const { container } = open();
    await feedDoc(container, before);
    await screen.findByText('new-ap');
    expect(screen.getByText('old-sw')).toBeTruthy();
    const edge = screen.getByText('edge').closest('li') as HTMLElement;
    expect(within(edge).getByText('Changed')).toBeTruthy();
    expect(within(edge).getByText('10.0.0.1')).toBeTruthy();
    expect(within(edge).getByText('10.0.0.9')).toBeTruthy();
    expect(within(edge).getByText('10.0.0.1').tagName).toBe('DEL');
    expect(screen.getByText('Added')).toBeTruthy();
    expect(screen.getByText('Removed')).toBeTruthy();
  });

  it('renders values as text, never HTML', async () => {
    const before = doc([dev('1', 'core')]);
    load(doc([dev('1', 'core', { managementIp: '<img src=x onerror=alert(1)>' })]));
    const { container } = open();
    await feedDoc(container, before);
    await screen.findByText('<img src=x onerror=alert(1)>');
    expect(container.querySelector('img')).toBeNull();
  });

  it('filters by kind chips (only kinds with entries)', async () => {
    const { before, after } = setup();
    before.subnets = [createSubnet('10.9.0.0/24', {})];
    load({ ...after });
    const { container } = open();
    await feedDoc(container, before);
    await screen.findByText('new-ap');
    expect(screen.queryByRole('button', { name: /^Links/ })).toBeNull();
    const chip = screen.getByRole('button', { name: /^Subnets/ });
    fireEvent.click(chip);
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByText('new-ap')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^All/ }));
    expect(screen.getByText('new-ap')).toBeTruthy();
  });

  it('filters by text over names and fields', async () => {
    const { before } = setup();
    const { container } = open();
    await feedDoc(container, before);
    await screen.findByText('new-ap');
    fireEvent.change(screen.getByLabelText('Filter changes'), { target: { value: '10.0.0.9' } });
    expect(screen.getByText('edge')).toBeTruthy();
    expect(screen.queryByText('new-ap')).toBeNull();
    fireEvent.change(screen.getByLabelText('Filter changes'), { target: { value: 'zzz' } });
    expect(screen.getByText(/No changes match/)).toBeTruthy();
  });

  it('clicking a changed device selects it and closes', async () => {
    const { before } = setup();
    const { container, onClose } = open();
    await feedDoc(container, before);
    await screen.findByText('edge');
    fireEvent.click(screen.getByText('edge').closest('button') as HTMLElement);
    expect(s().selection.has('3')).toBe(true);
    expect(onClose).toHaveBeenCalled();
  });

  it('a removed row is not a button and says so', async () => {
    const { before } = setup();
    const { container } = open();
    await feedDoc(container, before);
    await screen.findByText('old-sw');
    expect(screen.getByText('old-sw').closest('button')).toBeNull();
    expect(screen.getByText('not in this design')).toBeTruthy();
  });

  it('invalid JSON shows a friendly error and Choose another file works', async () => {
    setup();
    const { container } = open();
    await feed(container, '{ not json', 'bad.nexmap');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBeTruthy();
    const input = container.querySelector('input[type=file]') as HTMLInputElement;
    const click = vi.spyOn(input, 'click');
    fireEvent.click(screen.getByRole('button', { name: 'Choose another file' }));
    expect(click).toHaveBeenCalled();
  });

  it('recovers after an error when a good file is chosen', async () => {
    const { before } = setup();
    const { container } = open();
    await feed(container, 'nope');
    await screen.findByRole('alert');
    await feedDoc(container, before);
    await screen.findByText('new-ap');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('an identical file shows No differences', async () => {
    const same = doc([dev('1', 'core')]);
    load(structuredClone(same));
    const { container } = open();
    await feedDoc(container, same);
    expect((await screen.findAllByText(/No differences/)).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /^All/ })).toBeNull();
  });

  it('mentions devices that only moved', async () => {
    const before = doc([dev('1', 'core')]);
    load(doc([{ ...dev('1', 'core'), x: 500, y: 500 }]));
    const { container } = open();
    await feedDoc(container, before);
    await screen.findByText(/only moved on the canvas/);
  });

  it('saves Markdown and CSV through the download helper', async () => {
    const { before } = setup();
    const { container } = open();
    await feedDoc(container, before);
    await screen.findByText('new-ap');
    fireEvent.click(screen.getByRole('button', { name: 'Save change log (Markdown)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save as CSV' }));
    const names = vi.mocked(downloadBlob).mock.calls.map((c) => c[1]);
    expect(names).toEqual(['Campus-changes.md', 'Campus-changes.csv']);
  });

  it('caps rows at 300 per kind with a Show more button', async () => {
    const many = Array.from({ length: 305 }, (_, i) => dev(`d${i}`, `host-${i}`));
    load(doc(many));
    const { container } = open();
    await feedDoc(container, doc([]));
    await screen.findByText('host-0');
    expect(screen.getAllByText('Added')).toHaveLength(300);
    fireEvent.click(screen.getByRole('button', { name: 'Show 5 more' }));
    expect(screen.getAllByText('Added')).toHaveLength(305);
  });

  it('Escape closes', () => {
    const { onClose } = open();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('accepts a dropped file', async () => {
    const { before } = setup();
    open();
    const file = new File([JSON.stringify(before)], 'drop.nexmap');
    fireEvent.drop(screen.getByRole('dialog'), { dataTransfer: { files: [file] } });
    await waitFor(() => expect(screen.getByText('new-ap')).toBeTruthy());
  });
});
