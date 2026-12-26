/**
 * What a picture file says about itself in its first bytes: its kind, its size and whether it
 * moves. Read before anything is decoded, so a file that asks for far too much is refused
 * while it is still only bytes. Pure.
 */
export type PictureType = 'png' | 'jpeg' | 'webp';
export interface PictureHeader {
  type: PictureType;
  width: number;
  height: number;
  /** More than one picture in it. Only known when the whole file was given. */
  animated: boolean;
}

const text = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
const be16 = (b: Uint8Array, at: number) => (b[at]! << 8) | b[at + 1]!;
const be32 = (b: Uint8Array, at: number) => be16(b, at) * 65536 + be16(b, at + 2);
const le16 = (b: Uint8Array, at: number) => b[at]! | (b[at + 1]! << 8);
const le24 = (b: Uint8Array, at: number) => le16(b, at) | (b[at + 2]! << 16);
const le32 = (b: Uint8Array, at: number) => le16(b, at) + le16(b, at + 2) * 65536;

function png(b: Uint8Array): PictureHeader | null {
  if (b.length < 24 || text(b, 12, 4) !== 'IHDR') return null;
  let animated = false;
  // An animated PNG says so in a chunk before the first pixels.
  for (let at = 8, i = 0; at + 8 <= b.length && i < 1000; i++) {
    const kind = text(b, at + 4, 4);
    if (kind === 'IDAT') break;
    if (kind === 'acTL') animated = true;
    at += 12 + be32(b, at);
  }
  return { type: 'png', width: be32(b, 16), height: be32(b, 20), animated };
}

function jpeg(b: Uint8Array): PictureHeader | null {
  for (let at = 2; at + 9 < b.length; ) {
    if (b[at] !== 0xff) return null;
    const marker = b[at + 1]!;
    if (marker === 0xff) {
      at++; // fill byte
      continue;
    }
    // Every "start of frame", without the three that are something else.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return { type: 'jpeg', width: be16(b, at + 7), height: be16(b, at + 5), animated: false };
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) at += 2;
    else at += 2 + Math.max(2, be16(b, at + 2));
  }
  return null;
}

function webp(b: Uint8Array): PictureHeader | null {
  if (b.length < 30) return null;
  const kind = text(b, 12, 4);
  if (kind === 'VP8X') return { type: 'webp', width: le24(b, 24) + 1, height: le24(b, 27) + 1, animated: (b[20]! & 2) !== 0 };
  if (kind === 'VP8 ') return { type: 'webp', width: le16(b, 26) & 0x3fff, height: le16(b, 28) & 0x3fff, animated: false };
  if (kind === 'VP8L' && b[20] === 0x2f) {
    const bits = le32(b, 21);
    return { type: 'webp', width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1, animated: false };
  }
  return null;
}

/** Null when it is none of these, or too damaged to say how large it is. */
export function pictureHeader(b: Uint8Array): PictureHeader | null {
  let found: PictureHeader | null = null;
  if (b[0] === 0x89 && text(b, 1, 7) === 'PNG\r\n\x1a\n') found = png(b);
  else if (b[0] === 0xff && b[1] === 0xd8) found = jpeg(b);
  else if (text(b, 0, 4) === 'RIFF' && text(b, 8, 4) === 'WEBP') found = webp(b);
  return found && found.width > 0 && found.height > 0 ? found : null;
}

/** Whether the file goes on to its end. A browser may show a cut-off one as far as it got. */
export function isWhole(b: Uint8Array, { type }: PictureHeader): boolean {
  if (type === 'webp') return le32(b, 4) + 8 <= b.length + 1;
  if (type === 'png') {
    for (let at = 8; at + 12 <= b.length; at += 12 + be32(b, at)) if (text(b, at + 4, 4) === 'IEND') return true;
    return false;
  }
  for (let at = b.length - 2; at > 2; at--) if (b[at] === 0xff && b[at + 1] === 0xd9) return true;
  return false;
}

/** A WebP that keeps every pixel, by the kind of its picture data. */
export function isLosslessWebp(b: Uint8Array): boolean {
  if (text(b, 0, 4) !== 'RIFF' || text(b, 8, 4) !== 'WEBP') return false;
  for (let at = 12; at + 8 <= b.length; ) {
    const kind = text(b, at, 4);
    if (kind === 'VP8L') return true;
    if (kind === 'VP8 ') return false;
    const size = le32(b, at + 4);
    at += 8 + size + (size & 1);
  }
  return false;
}

/** What a file that can't be used is, by its first bytes, for a message that says so. */
export function formatName(b: Uint8Array): string | null {
  const brand = text(b, 4, 4) === 'ftyp' ? text(b, 8, 4) : '';
  if (/^avi[fs]$/.test(brand)) return 'an AVIF picture';
  if (/^(?:hei|hev|mif|msf)/.test(brand)) return 'a HEIC picture';
  if (brand) return 'a video';
  const known: [string, string][] = [['GIF8', 'a GIF picture'], ['BM', 'a BMP picture'], ['II*\0', 'a TIFF picture'], ['MM\0*', 'a TIFF picture'], ['\0\0\x01\0', 'an icon file'], ['%PDF', 'a PDF'], ['%!PS', 'an EPS or Illustrator file'], ['8BPS', 'a Photoshop file'], ['PK\x03\x04', 'a ZIP or Office file']];
  return known.find(([magic]) => text(b, 0, magic.length) === magic)?.[1] ?? null;
}
