import type { SnapshotBackend } from '@/persistence/snapshotDb';
import type { SnapshotMeta } from '@/persistence/snapshotModel';

/** Version history in memory: jsdom has no IndexedDB. */
export function memorySnapshots() {
  const metas = new Map<string, SnapshotMeta>();
  const data = new Map<string, Uint8Array>();
  /** Errors the next writes fail with, in order. */
  const failWrites: unknown[] = [];
  const drop = (ids: readonly string[]) => {
    for (const id of ids) {
      metas.delete(id);
      data.delete(id);
    }
  };
  const backend: SnapshotBackend = {
    all: async () => [...metas.values()],
    bytes: async (id) => data.get(id) ?? null,
    async add(meta, bytes, gone) {
      if (failWrites.length) throw failWrites.shift();
      drop(gone);
      metas.set(meta.id, meta);
      data.set(meta.id, bytes);
    },
    async patch(id, change) {
      const m = metas.get(id);
      if (m) metas.set(id, change(m));
    },
    async remove(ids) {
      drop(ids);
    },
    async destroy() {
      metas.clear();
      data.clear();
    },
  };
  return { backend, metas, data, failWrites };
}
