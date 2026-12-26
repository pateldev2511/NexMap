/**
 * The work on one picture, from the bytes somebody chose to one a project can keep, and from
 * one a project holds to the small versions that are shown. Runs in a worker (picture.worker.ts)
 * and only where a browser can't, on the page (pipeline.ts). Nothing goes round it: no other
 * code decodes, draws or encodes such a picture.
 */
import { PictureError } from './error';
import { formatName, isLosslessWebp, isWhole, pictureHeader, type PictureHeader } from './header';
import { LIMITS, SMALL_SIZES, tooManyBytes, type SmallVersion, type TakenIn } from './limits';
import { contentBox, edgeColours } from './pixels';
import { sha256 } from './sha256';
import { contextOf, release, type Canvas, type Stage } from './stage';
import { imageHref, NOTES, paintSvg } from './svg/paint';
import type { Box } from './svg/box';
import { readSvg, type SvgNode } from './svg/read';

/** Below this the longest side looks blurred in print. */
const SMALL_SIDE = 200;
/** Large enough to find margins and colours in, small enough to look at every pixel. */
const LOOK_SIDE = 1024;

export const pictureId = (bytes: Uint8Array): string => `picture-${sha256(bytes).slice(0, 40)}`;

const DAMAGED = 'This picture is damaged and could not be read. Save it again, or use another one.';

export function bytesOfHref(href: string): Uint8Array {
  const text = atob(href.slice(href.indexOf(',') + 1));
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
  return out;
}
function hrefOf(type: string, bytes: Uint8Array): string {
  let text = '';
  // In pieces: a call can't take all of them as arguments.
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${type};base64,${btoa(text)}`;
}
const bytesIn = async (b: Blob) => new Uint8Array(await b.arrayBuffer());

/** Some privacy settings make a canvas read back as noise or white, which would ruin a picture unseen. */
export function canvasIsHonest(stage: Stage): boolean {
  const ctx = contextOf(stage.canvas(4, 4));
  ctx.fillStyle = '#c02060';
  ctx.fillRect(0, 0, 4, 4);
  const { data } = ctx.getImageData(0, 0, 4, 4);
  for (let i = 0; i < data.length; i += 4)
    if (Math.abs(data[i]! - 192) > 8 || Math.abs(data[i + 1]! - 32) > 8 || Math.abs(data[i + 2]! - 96) > 8) return false;
  return true;
}

/** Everything that can be told before a pixel is decoded. */
export function checkHeader(bytes: Uint8Array, head: PictureHeader): void {
  if (head.width > LIMITS.side || head.height > LIMITS.side || head.width * head.height > LIMITS.pixels)
    throw new PictureError(`This picture is ${head.width.toLocaleString('en')} × ${head.height.toLocaleString('en')} pixels, more than NexMap can take. 2,048 pixels on the longer side are plenty.`);
  if (!isWhole(bytes, head)) throw new PictureError('This picture is damaged: its end is missing. Save or download it again.');
}

async function decoded(stage: Stage, bytes: Uint8Array, head: PictureHeader) {
  let got;
  try {
    got = await stage.decode(new Blob([bytes.slice()], { type: `image/${head.type}` }));
  } catch {
    throw new PictureError(DAMAGED);
  }
  // A header that says one thing and pixels that say another. A photograph may be turned.
  const same = got.w === head.width && got.h === head.height;
  if (!same && !(got.w === head.height && got.h === head.width)) {
    got.close();
    throw new PictureError(DAMAGED);
  }
  return got;
}

function draw(stage: Stage, img: CanvasImageSource, from: Box, w: number, h: number): Canvas {
  const canvas = stage.canvas(w, h);
  const ctx = contextOf(canvas);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, from.x, from.y, from.w, from.h, 0, 0, w, h);
  return canvas;
}
const pixels = (c: Canvas) => contextOf(c).getImageData(0, 0, c.width, c.height);

const within = (w: number, h: number, most: number, grow = false) => {
  const k = grow ? most / Math.max(w, h) : Math.min(1, most / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
};

/** The smallest form that keeps every pixel, or, where that is too large, one that is close. */
async function encode(stage: Stage, c: Canvas): Promise<{ type: string; bytes: Uint8Array } | null> {
  const read = async (b: Blob | null) => (b && /^image\/(png|webp)$/.test(b.type) ? { type: b.type, bytes: await bytesIn(b) } : null);
  const png = await read(await stage.encode(c, 'image/png'));
  // Which browsers write WebP, and which of them without loss, shows in what comes back.
  const webp = await read(await stage.encode(c, 'image/webp', 1));
  const exact = webp && isLosslessWebp(webp.bytes) && webp.bytes.length < (png?.bytes.length ?? Infinity) ? webp : png;
  if (exact && exact.bytes.length <= LIMITS.storedBytes) return exact;
  const close = await read(await stage.encode(c, 'image/webp', 0.92));
  return close?.type === 'image/webp' ? close : exact;
}

/** Smaller versions, each from the one before: halving keeps thin lines. */
async function smallVersions(stage: Stage, img: CanvasImageSource, w: number, h: number): Promise<SmallVersion[]> {
  const out: SmallVersion[] = [];
  let [from, fw, fh]: [CanvasImageSource, number, number] = [img, w, h];
  const made: Canvas[] = [];
  for (const side of [...SMALL_SIZES].reverse()) {
    if (side >= Math.max(w, h) && side !== SMALL_SIZES[0]) continue;
    const at = within(w, h, side);
    const c = draw(stage, from, { x: 0, y: 0, w: fw, h: fh }, at.w, at.h);
    made.push(c);
    const blob = await stage.encode(c, 'image/png');
    if (blob) out.push({ side, blob });
    [from, fw, fh] = [c, at.w, at.h];
  }
  made.forEach(release);
  return out.reverse();
}

/** Draws any part of the source at any size. */
type Source = { w: number; h: number; vector: boolean; draw(part: Box, w: number, h: number): Canvas };

async function finish(stage: Stage, source: Source, notes: string[], onTime: () => void): Promise<TakenIn> {
  const look = within(source.w, source.h, LOOK_SIDE);
  const seen = source.draw({ x: 0, y: 0, w: source.w, h: source.h }, look.w, look.h);
  const found = contentBox(pixels(seen));
  release(seen);
  onTime();
  if (!found) throw new PictureError('There is nothing to see in this picture. Choose another one.');
  // Back to the source's own pixels, a hair wider so that rounding cuts nothing off.
  const [kx, ky] = [source.w / look.w, source.h / look.h];
  const [x, y] = [Math.max(0, (found.x - 0.5) * kx), Math.max(0, (found.y - 0.5) * ky)];
  const whole = found.w === look.w && found.h === look.h;
  const part: Box = whole
    ? { x: 0, y: 0, w: source.w, h: source.h }
    : { x, y, w: Math.min(source.w - x, (found.w + 1) * kx), h: Math.min(source.h - y, (found.h + 1) * ky) };

  // A drawing is sharp at any size; a photograph is never made larger than it is.
  let size = within(part.w, part.h, LIMITS.storedSide, source.vector);
  let canvas = source.draw(part, size.w, size.h);
  let kept = await encode(stage, canvas);
  for (let i = 0; i < 12 && kept && kept.bytes.length > LIMITS.storedBytes; i++) {
    onTime();
    release(canvas);
    size = within(size.w, size.h, Math.max(size.w, size.h) * 0.8);
    canvas = source.draw(part, size.w, size.h);
    kept = await encode(stage, canvas);
  }
  if (!kept || kept.bytes.length > LIMITS.storedBytes) throw new PictureError('This browser could not store the picture. Close other tabs and try again.');

  const some = within(size.w, size.h, LOOK_SIDE);
  const sample = draw(stage, canvas, { x: 0, y: 0, w: size.w, h: size.h }, some.w, some.h);
  const edge = edgeColours(pixels(sample));
  release(sample);
  const small = await smallVersions(stage, canvas, size.w, size.h);
  release(canvas);
  if (!source.vector && Math.max(size.w, size.h) < SMALL_SIDE)
    notes.push(`This picture is small (${size.w} × ${size.h} pixels) and may look blurred in print. A larger one or an SVG looks better.`);
  return { picture: { id: pictureId(kept.bytes), href: hrefOf(kept.type, kept.bytes), width: size.w, height: size.h, edge }, small, notes };
}

const looksLikeSvg = (text: string) => /^\uFEFF?\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*|<!DOCTYPE[^>]*>\s*)*<(?:\w+:)?svg[\s>]/i.test(text) || /^\uFEFF?\s*(?:<\?xml[^>]*>\s*)?<!DOCTYPE\s+svg/i.test(text);

/** The pictures inside an SVG go through the same checks, one level deep. */
async function picturesInside(stage: Stage, root: SvgNode, notes: Set<string>) {
  const images = new Map<string, { image: CanvasImageSource; w: number; h: number; close(): void }>();
  let area = 0;
  const visit = async (n: SvgNode): Promise<void> => {
    if (n.name === 'image') {
      const href = imageHref(n);
      if (/^data:image\/(?:png|jpe?g|webp);base64,/i.test(href) && !images.has(href) && images.size < LIMITS.insideSvg)
        try {
          const bytes = bytesOfHref(href.replace(/\s+/g, ''));
          const head = pictureHeader(bytes);
          area += head ? head.width * head.height : 0;
          if (head && area <= LIMITS.pixels) {
            checkHeader(bytes, head);
            images.set(href, await decoded(stage, bytes, head));
          }
        } catch {
          // Said below: it is simply not drawn.
        }
      if (!images.has(href)) notes.add(NOTES.outside);
    }
    for (const c of n.children) await visit(c);
  };
  await visit(root);
  return images;
}

export async function takeIn(stage: Stage, file: Blob, onTime: () => void): Promise<TakenIn> {
  if (file.size === 0) throw new PictureError('This file is empty. Choose another one.');
  if (file.size > LIMITS.fileBytes) throw new PictureError(tooManyBytes(file.size));
  let bytes: Uint8Array;
  try {
    bytes = await bytesIn(file);
  } catch {
    throw new PictureError('This file could not be read. Choose it again.');
  }
  if (!canvasIsHonest(stage))
    throw new PictureError('A privacy setting of this browser keeps pages from reading pictures they draw, so the picture would be spoilt. Allow it for this page, or use another browser.');

  const head = pictureHeader(bytes);
  if (head) {
    checkHeader(bytes, head);
    const got = await decoded(stage, bytes, head);
    try {
      onTime();
      return await finish(stage, { w: got.w, h: got.h, vector: false, draw: (part, w, h) => draw(stage, got.image, part, w, h) }, head.animated ? ['This picture moves. Its first picture is used.'] : [], onTime);
    } finally {
      got.close();
    }
  }
  const other = formatName(bytes);
  if (other) throw new PictureError(`This is ${other}. NexMap takes PNG, JPEG, WebP and SVG: save it as one of those.`);
  if (/^image\/(png|jpeg|webp)$/.test(file.type) || /^(?:\x89PNG|\xff\xd8|RIFF)/.test(String.fromCharCode(...bytes.subarray(0, 4)))) throw new PictureError(DAMAGED);
  const text = new TextDecoder().decode(bytes);
  if (!looksLikeSvg(text.slice(0, 20_000))) throw new PictureError('This is not a picture NexMap can use. Choose a PNG, JPEG, WebP or SVG file.');

  const tree = readSvg(text);
  onTime();
  const notes = new Set<string>();
  const images = await picturesInside(stage, tree.root, notes);
  try {
    // Seen as this many pixels, whatever its own units are, so that a tiny one is cut as finely as a large one.
    const k = (LIMITS.storedSide * 2) / Math.max(tree.box.w, tree.box.h);
    const source: Source = {
      w: tree.box.w * k,
      h: tree.box.h * k,
      vector: true,
      draw: (p, width, height) =>
        paintSvg(tree, { canvas: stage.canvas, part: { x: tree.box.x + p.x / k, y: tree.box.y + p.y / k, w: p.w / k, h: p.h / k }, width, height, images, onTime, notes }),
    };
    const out = await finish(stage, source, [], onTime);
    return { ...out, notes: [...notes, ...out.notes] };
  } finally {
    for (const i of images.values()) i.close();
  }
}

/** A picture out of a project file, which anybody may have written: is it what it says it is? */
export async function checkKept(stage: Stage, picture: { id: string; href: string }, onTime: () => void): Promise<SmallVersion[]> {
  const bytes = bytesOfHref(picture.href);
  const head = pictureHeader(bytes);
  if (!head || head.type === 'jpeg' || bytes.length > LIMITS.storedBytes || Math.max(head.width, head.height) > LIMITS.storedSide) throw new PictureError(DAMAGED);
  checkHeader(bytes, head);
  if (pictureId(bytes) !== picture.id) throw new PictureError(DAMAGED);
  const got = await decoded(stage, bytes, head);
  try {
    onTime();
    return await smallVersions(stage, got.image, got.w, got.h);
  } finally {
    got.close();
  }
}
