/**
 * What is shown of the pictures in a project. One is checked in the background the first time
 * something wants to show it, and until then, or when it isn't what it says, nothing is shown.
 * The small versions made on the way are kept in memory, up to a limit, so that no frame ever
 * waits for a picture and the same one in a thousand places is there once.
 */
import { useCallback, useSyncExternalStore } from 'react';
import { checkPicture } from './pipeline';
import type { PictureAsset } from './stored';
import type { SmallVersion } from './limits';

interface Shown {
  state: 'waiting' | 'sound' | 'bad';
  /** Addresses of the small versions by their longest side, the smallest first. */
  small: { side: number; url: string }[];
  bytes: number;
  users: Set<() => void>;
}

/** Memory for small versions nobody shows at the moment. */
export const MEMORY_BYTES = 32 * 1024 * 1024;
/** By content and not by name alone: a file may give two pictures one name. The last used is last. */
const all = new Map<string, Shown>();
const keys = new WeakMap<PictureAsset, string>();

function keyOf(p: PictureAsset): string {
  let key = keys.get(p);
  if (!key) {
    let h = 0x811c9dc5;
    for (let i = 0; i < p.href.length; i += 7) h = Math.imul(h ^ p.href.charCodeAt(i), 0x01000193);
    keys.set(p, (key = `${p.id}|${p.href.length}|${h}`));
  }
  return key;
}

function forget(): void {
  let total = 0;
  for (const s of all.values()) total += s.bytes;
  for (const [key, s] of all) {
    if (total <= MEMORY_BYTES) return;
    if (s.users.size > 0 || s.state === 'waiting') continue;
    for (const { url } of s.small) URL.revokeObjectURL(url);
    all.delete(key);
    total -= s.bytes;
  }
}

function keep(s: Shown, small: readonly SmallVersion[]): void {
  s.state = 'sound';
  s.small = small.map(({ side, blob }) => ({ side, url: URL.createObjectURL(blob) }));
  s.bytes = small.reduce((n, v) => n + v.blob.size, 0);
}

function get(p: PictureAsset): Shown {
  const key = keyOf(p);
  const had = all.get(key);
  if (had) {
    // Used again: the last to be forgotten.
    all.delete(key);
    all.set(key, had);
    return had;
  }
  const s: Shown = { state: 'waiting', small: [], bytes: 0, users: new Set() };
  all.set(key, s);
  checkPicture(p)
    .then((small) => keep(s, small), () => void (s.state = 'bad'))
    .then(() => {
      forget();
      for (const tell of [...s.users]) tell();
    });
  return s;
}

/** The pipeline has just made this one: its small versions are there already. */
export function rememberPicture(p: PictureAsset, small: readonly SmallVersion[]): void {
  const key = keyOf(p);
  if (all.get(key)?.state === 'sound') return;
  const s: Shown = { state: 'waiting', small: [], bytes: 0, users: all.get(key)?.users ?? new Set() };
  all.set(key, s);
  keep(s, small);
  forget();
}

export type PictureState = Shown['state'];

function subscribe(p: PictureAsset | null | undefined, tell: () => void): () => void {
  if (!p) return () => undefined;
  const s = get(p);
  s.users.add(tell);
  return () => {
    s.users.delete(tell);
    forget();
  };
}

/** Whether this picture was checked, and found sound. Asking has it checked. */
export function usePictureState(p: PictureAsset | null | undefined): PictureState | null {
  return useSyncExternalStore(
    useCallback((tell) => subscribe(p, tell), [p]),
    () => (p ? (all.get(keyOf(p))?.state ?? 'waiting') : null),
    () => null,
  );
}

/** The address of a version for a place of `side` CSS pixels, on this screen. Null until it was checked. */
export function usePictureUrl(p: PictureAsset | null | undefined, side: number): string | null {
  return useSyncExternalStore(
    useCallback((tell) => subscribe(p, tell), [p]),
    () => {
      const small = p ? all.get(keyOf(p))?.small : undefined;
      if (!small?.length) return null;
      const need = side * Math.min(3, globalThis.devicePixelRatio || 1);
      return (small.find((v) => v.side >= need) ?? small[small.length - 1]!).url;
    },
    () => null,
  );
}

export const picturesInMemory = (): { count: number; bytes: number } => ({ count: all.size, bytes: [...all.values()].reduce((n, s) => n + s.bytes, 0) });

export function forgetPicturesForTests(): void {
  all.clear();
}
