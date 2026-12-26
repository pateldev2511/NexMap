/**
 * The pictures in a project: entries of the document's `assets` with the kind `picture`, each
 * named by its content. A project may come from anybody, so an entry is read with distrust and
 * never changed: one that isn't a sound picture stays in the file and is not drawn. What can be
 * told from its text is told here at once; its content is checked in the background (shown.ts).
 */
import { pictureHeader } from './header';
import { LIMITS, type KeptPicture } from './limits';
import type { EdgeColour } from './pixels';

export const PICTURE_KIND = 'picture';
export interface PictureAsset extends KeptPicture {
  kind: typeof PICTURE_KIND;
}

const HREF = /^data:image\/(png|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
export const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
export const isPictureEntry = (v: unknown): v is Record<string, unknown> => isObject(v) && v.kind === PICTURE_KIND;

function readEdge(raw: unknown): EdgeColour[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 16)
    .filter((e): e is EdgeColour => isObject(e) && /^#[0-9a-f]{6}$/i.test(String(e.color)) && typeof e.share === 'number' && e.share > 0 && e.share <= 1)
    .map(({ color, share }) => ({ color, share }));
}

function read(entry: Record<string, unknown>): PictureAsset | null {
  if (typeof entry.id !== 'string' || typeof entry.href !== 'string') return null;
  if (entry.href.length > LIMITS.storedBytes * 1.4) return null;
  const parts = HREF.exec(entry.href);
  if (!parts) return null;
  let head;
  try {
    head = pictureHeader(Uint8Array.from(atob(parts[2]!.slice(0, 64)), (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
  // The size is what the picture itself says, never what is written beside it.
  if (!head || head.type !== parts[1] || head.width > LIMITS.storedSide || head.height > LIMITS.storedSide) return null;
  return { id: entry.id, kind: PICTURE_KIND, href: entry.href, width: head.width, height: head.height, edge: readEdge(entry.edge) };
}

/** Each entry is judged once: its text can be half a megabyte. Entries are never changed in place. */
const judged = new WeakMap<object, PictureAsset | null>();

/** An entry of `assets` as a picture, or null when it is somebody else's or can't be shown. */
export function storedPicture(entry: unknown): PictureAsset | null {
  if (!isPictureEntry(entry)) return null;
  let picture = judged.get(entry);
  if (picture === undefined) judged.set(entry, (picture = read(entry)));
  return picture;
}

export function pictureById(assets: readonly unknown[] | undefined, id: unknown): PictureAsset | undefined {
  if (typeof id !== 'string' || !Array.isArray(assets)) return undefined;
  for (const a of assets) if (isObject(a) && a.id === id) return storedPicture(a) ?? undefined;
  return undefined;
}

const sizeOf = (a: unknown) => (isPictureEntry(a) && typeof a.href === 'string' ? (a.href.length * 3) / 4 : 0);

/** Why these can't be added to a project, or null when there is room. */
export function noRoomFor(assets: readonly unknown[] | undefined, added: readonly PictureAsset[]): string | null {
  const all = Array.isArray(assets) ? assets : [];
  const there = new Set(all.flatMap((a) => (isObject(a) ? [a.id] : [])));
  const more = added.filter((p) => !there.has(p.id)).reduce((n, p) => n + sizeOf(p), 0);
  const total = all.reduce<number>((n, a) => n + sizeOf(a), 0) + more;
  if (more === 0 || total <= LIMITS.projectBytes) return null;
  return `The pictures of a project can have ${LIMITS.projectBytes / 1024 / 1024} MB together, and this one doesn’t fit any more. Remove one you don’t need, or use a smaller one.`;
}

/** `assets` with these pictures in it, each once, and without those in `gone`. All else stays. */
export function changePictures(assets: readonly unknown[] | undefined, added: readonly PictureAsset[], gone: ReadonlySet<string>): unknown[] {
  const kept = (Array.isArray(assets) ? assets : []).filter((a) => !(isPictureEntry(a) && gone.has(a.id as string)));
  const there = new Set(kept.flatMap((a) => (isObject(a) ? [a.id] : [])));
  const out = [...kept];
  for (const p of added)
    if (!there.has(p.id)) {
      there.add(p.id);
      out.push(p);
    }
  return out;
}
