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
  const sweep = () => {
    const used = new Set([...metas.values()].flatMap((m) => (m.pictures ?? []).map((p) => p.key)));
    for (const key of [...data.keys()]) if (key.startsWith('picture:') && !used.has(key)) data.delete(key);
  };
  const backend: SnapshotBackend = {
    all: async () => [...metas.values()],
    bytes: async (id) => data.get(id) ?? null,
    async add(meta, bytes, gone, pictures) {
      if (failWrites.length) throw failWrites.shift();
      drop(gone);
      metas.set(meta.id, meta);
      data.set(meta.id, bytes);
      for (const [key, p] of pictures ?? []) if (!data.has(key)) data.set(key, p);
      sweep();
    },
    async patch(id, change) {
      const m = metas.get(id);
      if (m) metas.set(id, change(m));
    },
    async remove(ids) {
      drop(ids);
      sweep();
    },
    async destroy() {
      metas.clear();
      data.clear();
    },
  };
  return { backend, metas, data, failWrites };
}
