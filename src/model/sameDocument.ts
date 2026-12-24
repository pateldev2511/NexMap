/**
 * Do two documents hold the same design? Key order and the stamps an autosave refreshes
 * (`updatedAt`, `appVersion`, `madeWith`) say nothing about that, so a plain JSON comparison would
 * call a file and its own untouched draft different.
 */
import type { NexMapDocument } from './types';

function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical);
  if (v === null || typeof v !== 'object') return v;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(v).sort()) {
    const x = (v as Record<string, unknown>)[k];
    // An empty list and no list mean the same: saving writes some the file left out.
    if (x !== undefined && !(Array.isArray(x) && x.length === 0)) out[k] = canonical(x);
  }
  return out;
}

export function sameDocument(a: NexMapDocument, b: NexMapDocument): boolean {
  const bare = (d: NexMapDocument) =>
    JSON.stringify(canonical({ ...d, appVersion: undefined, madeWith: undefined, project: { ...d.project, updatedAt: undefined } }));
  return bare(a) === bare(b);
}
