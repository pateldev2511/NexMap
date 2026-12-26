/**
 * The project's logo in exports: above a drawing, on a page, in the head of a web page. One
 * place decides how large it is and what is behind it, so every export looks alike. It never
 * covers a drawing: a picture gets a strip of its own above.
 */
import { hasPicture, logoFor, logoName, type Brand, type LogoChoice } from '@/model/logo';
import { escapeXml } from './escape';

export interface Room {
  w: number;
  h: number;
}
export interface PlacedLogo extends Room {
  svg(x: number, y: number): string;
}

const r = (n: number) => String(Math.round(n * 100) / 100);

/** Air between the logo and the edge of its plate, as a part of the plate's height. */
const PLATE_AIR = 0.14;

/** The size of a logo that fits in `room` with its plate, never stretched. */
export function fitLogo({ picture, plate }: LogoChoice, room: Room): Room & { air: number } {
  const air = plate ? room.h * PLATE_AIR : 0;
  const k = Math.max(0, Math.min((room.w - air * 2) / picture.width, (room.h - air * 2) / picture.height));
  return { w: picture.width * k + air * 2, h: picture.height * k + air * 2, air };
}

/** The logo for `background` as SVG, no larger than `room`. Null when the project has no picture. */
export function placedLogo(brand: Brand | null | undefined, background: string, room: Room): PlacedLogo | null {
  const choice = logoFor(brand, background);
  if (!choice || !brand) return null;
  const { w, h, air } = fitLogo(choice, room);
  return {
    w,
    h,
    svg: (x, y) =>
      `<g data-logo="1" role="img" aria-label="${escapeXml(logoName(brand))}">` +
      (choice.plate ? `<rect x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${r(h)}" rx="${r(air)}" fill="${choice.plate}"/>` : '') +
      // The picture's text was checked letter by letter in model/logo.ts: it is base64.
      `<image href="${choice.picture.href}" x="${r(x + air)}" y="${r(y + air)}" width="${r(w - air * 2)}" height="${r(h - air * 2)}"/></g>`,
  };
}

const viewBox = (svg: string) => /^<svg[^>]* viewBox="([-\d.e]+) ([-\d.e]+) ([-\d.e]+) ([-\d.e]+)"/.exec(svg)?.slice(1).map(Number);

/** How large a logo is beside a drawing: modest, whatever the drawing's size and shape. */
export function logoRoom(drawing: Room): Room {
  const h = Math.min(120, Math.max(24, Math.sqrt(drawing.w * drawing.h) * 0.06));
  return { w: Math.min(h * 4.5, Math.max(drawing.w * 0.35, Math.min(120, drawing.w - 24))), h };
}

/**
 * `svg` with the logo in a strip above it, at the left. The strip has the paper of the drawing
 * (null: see-through, where the logo for light backgrounds is used). The same SVG when there is
 * no logo to show.
 */
export function logoAbove(svg: string, brand: Brand | null | undefined, paper: string | null): string {
  if (!hasPicture(brand)) return svg;
  const box = viewBox(svg);
  if (!box || box.some((n) => !Number.isFinite(n))) return svg;
  const [x, y, w, h] = box as [number, number, number, number];
  const logo = placedLogo(brand, paper ?? '#ffffff', logoRoom({ w, h }));
  if (!logo) return svg;
  const air = Math.min(24, Math.max(10, logo.h * 0.35));
  const strip = Math.ceil(logo.h + air * 1.5);
  const top = y - strip;
  return svg
    .replace(/^<svg([^>]*)>/, (_, attrs: string) => {
      const size = attrs
        .replace(/ height="[^"]*"/, ` height="${h + strip}"`)
        .replace(/ viewBox="[^"]*"/, ` viewBox="${x} ${top} ${w} ${h + strip}"`);
      const back = paper ? `<rect x="${x}" y="${top}" width="${w}" height="${strip + 1}" fill="${escapeXml(paper)}"/>` : '';
      return `<svg${size}>${back}`;
    })
    .replace(/<\/svg>\s*$/, `${logo.svg(x + air, top + air)}</svg>`);
}

/** Only the logo, `scale` pixels to a unit, on white: for a PDF, whose writer takes PNG but not WebP. */
export function logoSheet(brand: Brand | null | undefined, room: Room): (Room & { svg: string }) | null {
  const logo = placedLogo(brand, '#ffffff', room);
  if (!logo) return null;
  const { w, h } = logo;
  return {
    w,
    h,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${r(w)}" height="${r(h)}" viewBox="0 0 ${r(w)} ${r(h)}"><rect width="${r(w)}" height="${r(h)}" fill="#ffffff"/>${logo.svg(0, 0)}</svg>`,
  };
}

/**
 * The logo for the head of a web page that follows the reader's light or dark setting. Its
 * rules put the right picture on the right background, and the one for paper on paper.
 */
export function logoForPage(brand: Brand | null | undefined, light: string, dark: string): { css: string; html: string } {
  if (!hasPicture(brand)) return { css: '', html: '' };
  const [onLight, onDark] = [logoFor(brand, light)!, logoFor(brand, dark)!];
  const name = escapeXml(logoName(brand));
  const img = (c: LogoChoice, cls: string) => `<img class="nx-logo ${cls}" alt="${name}" src="${c.picture.href}">`;
  const back = (c: LogoChoice) => (c.plate ? `background:${c.plate};padding:4px 6px;border-radius:5px` : 'background:none;padding:0');
  const base = '.nx-logo{box-sizing:border-box;display:block;max-width:min(180px,40vw);max-height:44px;width:auto;height:auto}';
  if (onLight.picture === onDark.picture)
    return {
      css: `${base}.nx-logo{${back(onLight)}}@media screen and (prefers-color-scheme:dark){.nx-logo{${back(onDark)}}}`,
      html: img(onLight, 'nx-both'),
    };
  return {
    css:
      `${base}.nx-on-light{${back(onLight)}}.nx-on-dark{display:none;${back(onDark)}}` +
      '@media screen and (prefers-color-scheme:dark){.nx-on-light{display:none}.nx-on-dark{display:block}}',
    html: img(onLight, 'nx-on-light') + img(onDark, 'nx-on-dark'),
  };
}

