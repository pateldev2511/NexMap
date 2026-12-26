/** The project's logo small enough to be on hundreds of labels. */
import { logoSheet } from '@/io/export/logoArt';
import { rasterize } from '@/io/export/raster';
import { readFileAsDataUrl } from '@/io/readFileAsDataUrl';
import type { Brand } from '@/model/logo';
import type { LabelItem } from './labelContent';

/** At 9 mm high this is about 600 dpi. */
const HEIGHT_PX = 220;

export async function labelLogo(brand: Brand): Promise<LabelItem['logo'] | null> {
  const sheet = logoSheet(brand, { w: HEIGHT_PX * 5, h: HEIGHT_PX });
  if (!sheet) return null;
  const { blob } = await rasterize(sheet.svg, { scale: 1, mimeType: 'image/png', background: '#ffffff' });
  return { href: await readFileAsDataUrl(blob), ratio: sheet.w / sheet.h };
}
