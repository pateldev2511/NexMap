/**
 * The logo of the organisation a project is for: a picture for light backgrounds, one for dark
 * ones, both optional, and a name. The pictures are entries of the document's `assets`, and
 * `project.logo` says which is which.
 *
 * Everything here is from a file somebody may have made by hand, so it is read defensively and
 * never repaired in place. How pictures get in and are checked is the business of src/pictures.
 */
import type { EdgeColour } from '@/pictures/pixels';
import { changePictures, isObject, pictureById, type PictureAsset } from '@/pictures/stored';
import type { NexMapDocument, ProjectLogo, ProjectMeta } from './types';

/** The kind of background a picture is for. */
export type LogoSide = 'light' | 'dark';
export const LOGO_SIDES: readonly LogoSide[] = ['light', 'dark'];

export type LogoPicture = PictureAsset;

/** What a project shows: at least one of the three is there. */
export interface Brand {
  light?: LogoPicture;
  dark?: LogoPicture;
  /** '' when nobody gave one. */
  organisation: string;
}

export const MAX_ORGANISATION = 80;

/** One line of text without control characters, not too long. */
export function cleanOrganisation(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const line = raw.slice(0, MAX_ORGANISATION * 4).replace(/[\s\p{Cc}\p{Cf}\p{Cs}]+/gu, ' ').trim();
  return [...line].slice(0, MAX_ORGANISATION).join('').trim();
}

/** What the project shows, or null when it has neither a usable picture nor a name. */
export function brandOf(project: ProjectMeta, assets: readonly unknown[] | undefined): Brand | null {
  const logo: unknown = project.logo;
  if (!isObject(logo)) return null;
  const light = pictureById(assets, logo.light);
  const dark = pictureById(assets, logo.dark);
  const organisation = cleanOrganisation(logo.organisation);
  return light || dark || organisation ? { ...(light ? { light } : {}), ...(dark ? { dark } : {}), organisation } : null;
}

export const documentBrand = (doc: Pick<NexMapDocument, 'project' | 'assets'>): Brand | null => brandOf(doc.project, doc.assets);

export type PicturedBrand = Brand & ({ light: LogoPicture } | { dark: LogoPicture });
export const hasPicture = (b: Brand | null | undefined): b is PicturedBrand => !!b && !!(b.light ?? b.dark);

/** Same pictures and name, whichever ids they have. */
export function sameBrand(a: Brand | null, b: Brand | null): boolean {
  return a?.light?.href === b?.light?.href && a?.dark?.href === b?.dark?.href && (a?.organisation ?? '') === (b?.organisation ?? '');
}

/** What to change: a part that isn't named stays as it is; null or '' takes it away. */
export type LogoChange = Partial<Record<LogoSide, LogoPicture | null>> & { organisation?: string };

/** Everything replaced by `brand`, or taken away. */
export const wholeLogo = (brand: Brand | null): LogoChange => ({ light: brand?.light ?? null, dark: brand?.dark ?? null, organisation: brand?.organisation ?? '' });

/**
 * The project's details and its assets with the logo changed. A picture nothing uses any more
 * goes; every other entry stays, one that can't be read included, and so does whatever else a
 * newer version keeps in `project.logo`.
 */
export function changeLogo(
  project: ProjectMeta,
  assets: readonly unknown[] | undefined,
  change: LogoChange,
  /** Whether anything else in the project still names this picture: then it stays. */
  usedElsewhere: (id: string) => boolean = () => false,
): { project: ProjectMeta; assets: unknown[] } {
  const old: Record<string, unknown> = isObject(project.logo) ? project.logo : {};
  const next: Record<string, unknown> = { ...old };
  const added: LogoPicture[] = [];
  const set = (key: string, value: string | undefined) => {
    if (value) next[key] = value;
    else delete next[key];
  };
  for (const side of LOGO_SIDES) {
    const picture = change[side];
    if (picture === undefined) continue;
    set(side, picture?.id);
    if (picture && !added.includes(picture)) added.push(picture);
  }
  if (change.organisation !== undefined) set('organisation', cleanOrganisation(change.organisation));

  const gone = new Set([old.light, old.dark].filter((id): id is string => typeof id === 'string' && id !== next.light && id !== next.dark && !usedElsewhere(id)));
  const { logo: _logo, ...rest } = project;
  return {
    project: Object.keys(next).length > 0 ? { ...rest, logo: next as ProjectLogo } : rest,
    assets: changePictures(assets, added, gone),
  };
}

// ── Which picture, and whether it can be seen ───────────────────────────────

/** Red, green and blue as light, 0 to 1. */
function linear(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
}

/** The contrast of WCAG, 1 to 21. */
function contrast(a: string, b: string): number {
  const [x, y] = [a, b].map((c) => {
    const [r, g, bl] = linear(c);
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl + 0.05;
  }) as [number, number];
  return Math.max(x, y) / Math.min(x, y);
}

/** OKLab: distances in it are close to how different two colours look. */
function oklab(hex: string): [number, number, number] {
  const [r, g, b] = linear(hex);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

const isHex = (c: string) => /^#[0-9a-f]{6}$/i.test(c);
export const isDarkColour = (hex: string): boolean => isHex(hex) && oklab(hex)[0] < 0.6;

/** Two colours nearer than this, or with less contrast, are hard to tell apart in a small picture. */
const SEEN = { distance: 0.25, contrast: 2 } as const;
/** A logo that shows less of its outline than this gets a plate. */
const ENOUGH = 0.7;

/** How much of the logo's outline stands out from `background`, 0 to 1. */
export function visibleShare(edge: readonly EdgeColour[], background: string): number {
  const total = edge.reduce((sum, e) => sum + e.share, 0);
  if (total === 0 || !isHex(background)) return 1;
  const back = oklab(background);
  const seen = edge.reduce((sum, e) => {
    const c = oklab(e.color);
    const apart = Math.hypot(c[0] - back[0], c[1] - back[1], c[2] - back[2]);
    return apart >= SEEN.distance && contrast(e.color, background) >= SEEN.contrast ? sum + e.share : sum;
  }, 0);
  return seen / total;
}

/** Quiet plates: a pale one on dark backgrounds, a dark one on pale ones. */
export const PLATE = { pale: '#f1f4f8', dark: '#1f2937' } as const;

export interface LogoChoice {
  picture: LogoPicture;
  /** What to put behind it, or null when it is seen well enough as it is. */
  plate: string | null;
  /** The picture made for the other kind of background, because there is none for this one. */
  borrowed: boolean;
}

/** The picture for a background (`#rrggbb`), and the plate it needs there. */
export function logoFor(brand: Brand | null | undefined, background: string): LogoChoice | null {
  if (!brand) return null;
  const dark = isDarkColour(background);
  const own = dark ? brand.dark : brand.light;
  const picture = own ?? brand.light ?? brand.dark;
  if (!picture) return null;
  const here = visibleShare(picture.edge, background);
  const plate = dark ? PLATE.pale : PLATE.dark;
  const better = here < ENOUGH && visibleShare(picture.edge, plate) > here + 0.1;
  return { picture, plate: better ? plate : null, borrowed: !own };
}

/** What a logo is called to somebody who can't see it. */
export const logoName = (b: Brand): string => (b.organisation ? `Logo of ${b.organisation}` : 'Logo');
