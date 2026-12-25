/**
 * Which designer each project was last used in, on this computer. It lives beside the other
 * preferences and never in the file: it is about where someone was working, not the design.
 */
import type { Designer } from '@/model/projectKind';
import { readPref, writePref } from './prefs';

const KEY = 'nexmap.lastDesigners';
/** Projects remembered, the newest first; the rest go back to being judged by their contents. */
export const MAX_REMEMBERED = 200;

type Entry = [projectId: string, designer: Designer];

function entries(): Entry[] {
  try {
    const all: unknown = JSON.parse(readPref(KEY) ?? '[]');
    return Array.isArray(all)
      ? all.filter(
          (e): e is Entry => Array.isArray(e) && typeof e[0] === 'string' && (e[1] === 'network' || e[1] === 'rack'),
        )
      : [];
  } catch {
    return [];
  }
}

export function lastDesigner(projectId: string): Designer | null {
  return entries().find(([id]) => id === projectId)?.[1] ?? null;
}

/** Read afresh each time: other tabs write here too. */
export function rememberDesigner(projectId: string, designer: Designer): void {
  const all = entries();
  if (all[0]?.[0] === projectId && all[0][1] === designer) return;
  const rest = all.filter(([id]) => id !== projectId);
  writePref(KEY, JSON.stringify([[projectId, designer], ...rest].slice(0, MAX_REMEMBERED)));
}
