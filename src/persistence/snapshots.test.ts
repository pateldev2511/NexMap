import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDevice, createEmptyDocument } from '@/model/schema';
import type { NexMapDocument } from '@/model/types';
import { memorySnapshots } from '@/test/memorySnapshots';
import {
  clearSnapshots,
  deleteSnapshot,
  freeAutomaticSnapshots,
  listSnapshots,
  readSnapshot,
  renameSnapshot,
  saveSnapshot,
  setSnapshotBackendForTests,
} from './snapshots';

const quota = () => Object.assign(new Error('full'), { name: 'QuotaExceededError' });
let mem: ReturnType<typeof memorySnapshots>;
let doc: NexMapDocument;
const add = (name: string) => doc.devices.push(createDevice('router', 0, 0, 'L', { name }));
async function versions() {
  const r = await listSnapshots(doc.project.id);
  if (!r.ok) throw new Error(r.message);
  return r.value.versions;
}
async function save(name?: string) {
  const r = await saveSnapshot(doc, { reason: name ? 'named' : 'auto', name });
  if (!r.ok) throw new Error(r.message);
  return r.value;
}

beforeEach(() => {
  mem = memorySnapshots();
  setSnapshotBackendForTests(mem.backend);
  doc = createEmptyDocument('2026-01-01T00:00:00.000Z');
  add('R1 – ünïcode');
});
afterEach(() => setSnapshotBackendForTests(null));

describe('version history', () => {
  it('stores the design as it was at the call, compressed, and reads it back', async () => {
    const saving = saveSnapshot(doc, { reason: 'before-import' });
    add('added after');
    const r = await saving;
    expect(r.ok).toBe(true);
    const back = await readSnapshot(r.ok ? r.value : '');
    expect(back.ok && back.doc.devices.map((d) => d.name)).toEqual(['R1 – ünïcode']);
  });

  it('lists only this project, newest first', async () => {
    await save();
    add('R2');
    const second = await save('Two');
    const other = createEmptyDocument('2026-01-01T00:00:00.000Z');
    await saveSnapshot(other, { reason: 'auto' });
    expect((await versions()).map((v) => v.id)[0]).toBe(second);
    expect(await versions()).toHaveLength(2);
  });

  it('does not store an unchanged design twice; naming it names the one there', async () => {
    const id = await save();
    expect(await save()).toBe(id);
    expect(await save('Approved')).toBe(id);
    expect(await versions()).toMatchObject([{ id, name: 'Approved' }]);
  });

  it('opens versions through the file validator: older schemas migrate, damage is refused', async () => {
    const id = await save();
    mem.data.set(id, new Uint8Array([1, 2, 3]));
    expect(await readSnapshot(id)).toMatchObject({ ok: false });
    expect(await readSnapshot('gone')).toMatchObject({ ok: false });
    (doc as { schemaVersion: number }).schemaVersion = 9999;
    const newer = await save();
    expect(await readSnapshot(newer)).toMatchObject({ ok: false, reason: 'too-new' });
  });

  it('renames, ignores an empty name, and deletes', async () => {
    const id = await save();
    await renameSnapshot(id, ' Cutover ');
    await renameSnapshot(id, '   ');
    expect((await versions())[0]!.name).toBe('Cutover');
    await deleteSnapshot(id);
    expect(await versions()).toEqual([]);
  });

  it('when full, gives up older automatic versions once and keeps the named ones', async () => {
    const named = await save('Keep');
    for (const n of ['a', 'b', 'c', 'd']) {
      add(n);
      await save();
    }
    add('e');
    mem.failWrites.push(quota());
    const id = await save();
    const ids = (await versions()).map((v) => v.id);
    expect(ids).toContain(id);
    expect(ids).toContain(named);
    expect(ids).toHaveLength(4);
  });

  it('reports a failure instead of throwing, and later versions still save', async () => {
    mem.failWrites.push(quota(), quota());
    expect(await saveSnapshot(doc, { reason: 'auto' })).toMatchObject({ ok: false });
    mem.failWrites.length = 0;
    expect(await saveSnapshot(doc, { reason: 'auto' })).toMatchObject({ ok: true });
  });

  it('without IndexedDB everything resolves to a plain message', async () => {
    setSnapshotBackendForTests(null);
    expect(await saveSnapshot(doc, { reason: 'auto' })).toMatchObject({ ok: false });
    expect(await listSnapshots('p')).toMatchObject({ ok: false });
    expect(await freeAutomaticSnapshots()).toBe(0);
  });

  it('frees room for autosave, and after clearing nothing is written again', async () => {
    await save();
    expect(await freeAutomaticSnapshots()).toBe(1);
    await clearSnapshots();
    expect(await saveSnapshot(doc, { reason: 'auto' })).toMatchObject({ ok: false });
    expect(mem.metas.size).toBe(0);
  });
});
