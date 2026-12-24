import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createDevice, createEmptyDocument } from '@/model/schema';
import { saveSnapshot, setSnapshotBackendForTests } from '@/persistence/snapshots';
import { useProjectStore } from '@/store/projectStore';
import { memorySnapshots } from '@/test/memorySnapshots';
import { HistoryDialog } from './HistoryDialog';

const s = () => useProjectStore.getState();
let mem: ReturnType<typeof memorySnapshots>;

beforeEach(async () => {
  mem = memorySnapshots();
  setSnapshotBackendForTests(mem.backend);
  const doc = createEmptyDocument('2026-01-01T00:00:00.000Z');
  doc.devices.push(createDevice('router', 0, 0, 'L', { name: '<b>R1</b>' }));
  s().setReadOnly(false);
  s().loadDoc(doc);
  await saveSnapshot(doc, { reason: 'named', name: 'First' });
  s().addDeviceAt('switch', 200, 0);
});
afterEach(() => {
  s().setReadOnly(false);
  setSnapshotBackendForTests(null);
});

async function open(fileName: string | null = null) {
  const onClose = vi.fn();
  render(<HistoryDialog designer="network" fileName={fileName} onClose={onClose} />);
  const restore = await screen.findByRole('button', { name: 'Restore' });
  await waitFor(() =>
    expect((screen.getByRole('button', { name: 'Compare with current' }) as HTMLButtonElement).disabled).toBe(false),
  );
  return { onClose, restore };
}

describe('HistoryDialog', () => {
  it('restore keeps the current design first, and says the file is untouched', async () => {
    const { onClose, restore } = await open('campus.nexmap');
    fireEvent.click(restore);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(s().devicesAll()).toHaveLength(1);
    expect(s().flash).toMatch(/Undo takes it back.*campus\.nexmap stays as it was until you save/);
    expect([...mem.metas.values()].map((m) => m.reason)).toEqual(['named', 'before-restore']);
  });

  it('asks before restoring when the current design could not be kept', async () => {
    const { onClose, restore } = await open();
    mem.failWrites.push(new Error('disk'));
    fireEvent.click(restore);
    await screen.findByText(/couldn’t be kept first/);
    expect(s().devicesAll()).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Restore anyway' }));
    expect(onClose).toHaveBeenCalled();
    expect(s().devicesAll()).toHaveLength(1);
    act(() => s().undo());
    expect(s().devicesAll()).toHaveLength(2);
  });

  it('a view-only tab can open and compare, not change', async () => {
    s().setReadOnly(true);
    const { restore } = await open();
    expect((restore as HTMLButtonElement).disabled).toBe(true);
    for (const name of ['Save version', 'Rename', 'Delete'])
      expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(true);
  });
});
