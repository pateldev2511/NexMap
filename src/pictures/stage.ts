/**
 * What drawing needs from the browser, in a worker and, where a browser can't draw in one, on
 * the page. Everything else of the pipeline is the same code in both.
 */
import { PictureError } from './error';

export type Canvas = OffscreenCanvas | HTMLCanvasElement;
export type Context = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
export interface Decoded {
  image: CanvasImageSource;
  w: number;
  h: number;
  close(): void;
}
export interface Stage {
  canvas(w: number, h: number): Canvas;
  /** Pixels only: upright, in sRGB, and nothing the file may want to run or load. */
  decode(blob: Blob): Promise<Decoded>;
  encode(c: Canvas, type: string, quality?: number): Promise<Blob | null>;
}

const NO_CANVAS = 'This browser could not draw the picture. Close other tabs and try again.';

async function decodeBitmap(blob: Blob): Promise<Decoded> {
  const image = await createImageBitmap(blob);
  return { image, w: image.width, h: image.height, close: () => image.close() };
}

export const workerStage: Stage = {
  canvas: (w, h) => new OffscreenCanvas(w, h),
  decode: decodeBitmap,
  encode: (c, type, quality) => (c as OffscreenCanvas).convertToBlob({ type, quality }),
};

export const pageStage: Stage = {
  canvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  },
  async decode(blob) {
    if (typeof createImageBitmap === 'function') return decodeBitmap(blob);
    const url = URL.createObjectURL(blob);
    const img = new Image();
    await new Promise<void>((done, fail) => {
      img.onload = () => done();
      img.onerror = () => fail(new Error('not decoded'));
      img.src = url;
    }).finally(() => URL.revokeObjectURL(url));
    return { image: img, w: img.naturalWidth, h: img.naturalHeight, close: () => undefined };
  },
  encode: (c, type, quality) => new Promise((done) => (c as HTMLCanvasElement).toBlob(done, type, quality)),
};

export function contextOf(c: Canvas): Context {
  const ctx = c.getContext('2d', { willReadFrequently: true }) as Context | null;
  if (!ctx) throw new PictureError(NO_CANVAS);
  return ctx;
}
export const release = (c: Canvas): void => void (c.width = c.height = 0);
