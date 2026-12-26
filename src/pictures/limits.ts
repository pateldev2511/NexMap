/** What a picture may be, and what the parts of the pipeline hand to each other. Small: the page loads it at once. */
import type { EdgeColour } from './pixels';

export const LIMITS = {
  /** A file somebody chooses. */
  fileBytes: 10 * 1024 * 1024,
  pixels: 50e6,
  side: 16_384,
  /** A picture a project keeps. */
  storedSide: 2048,
  storedBytes: 512 * 1024,
  /** All pictures of a project together. */
  projectBytes: 20 * 1024 * 1024,
  /** Pictures inside an SVG. */
  insideSvg: 20,
} as const;
/** The longest sides of the versions made for showing, in pixels. */
export const SMALL_SIZES = [32, 64, 128, 256, 512] as const;

export interface SmallVersion {
  side: number;
  blob: Blob;
}
/** A picture as a project keeps it. */
export interface KeptPicture {
  /** Named by its content, so the same picture is there once. */
  id: string;
  /** `data:image/png;base64,…` or `data:image/webp;base64,…`. */
  href: string;
  width: number;
  height: number;
  /**
   * The colours along its outline, to tell whether it can be seen on a background. Empty for a
   * picture without transparency: it brings its own background.
   */
  edge: EdgeColour[];
}
export interface TakenIn {
  picture: KeptPicture;
  small: SmallVersion[];
  /** What the user should know, one sentence each. */
  notes: string[];
}

export const tooManyBytes = (size: number): string =>
  `This file has ${(size / 1024 / 1024).toFixed(1)} MB. A picture can have 10 MB at most: make it smaller, or use an SVG.`;
