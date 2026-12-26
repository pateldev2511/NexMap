/** The project's logo, made ready for the pages of a PDF. */
import { hasPicture, type Brand } from '@/model/logo';
import { logoSheet } from './logoArt';
import { blobBytes, LOGO_ROOM, type PageLogo } from './pdf';
import { rasterize } from './raster';

/** The logo as a PDF page takes it, or null. */
export async function pdfLogo(brand: Brand | null | undefined): Promise<PageLogo | null> {
  if (!brand) return null;
  const sheet = hasPicture(brand) ? logoSheet(brand, LOGO_ROOM) : null;
  const raster = sheet && (await rasterize(sheet.svg, { scale: 5, mimeType: 'image/png', background: '#ffffff' }));
  return { organisation: brand.organisation, picture: raster && { data: await blobBytes(raster.blob), w: sheet.w, h: sheet.h } };
}
