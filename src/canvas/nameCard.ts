/**
 * Size and place of a device's name card. NodeInfoCard draws it; connections stop at it, so
 * an arrowhead lands on the card instead of vanishing behind it.
 */
import { hasRichText } from '@/lib/sanitizeHtml';
import type { CardOptions } from '@/lib/settings';
import type { Device } from '@/model/types';
import { DEFAULT_LABEL_HEIGHT, clampLabelHeight } from './nodeCard';
import type { Rect } from './linkArt';

export const CARD_WIDTH = 200;
/** Height of a one-line card: 12px text plus the HTML card's padding and border. */
export const PLAIN_H = 29;
/** Extra height for the management IP line, and the width of one of its characters. */
export const IP_H = 13;
const IP_CHAR_W = 6.1;
/** The longest an IPv6 address with a prefix gets; anything longer isn't one. */
const IP_MAX = 49;

const NAME_FONT = "700 12px 'Inter Variable', -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";
const widths = new Map<string, number>();
let pen: CanvasRenderingContext2D | null | undefined;
/** Width of a name at card size, measured once per distinct name. */
function nameWidth(text: string): number {
  let w = widths.get(text);
  if (w === undefined) {
    pen ??= document.createElement('canvas').getContext?.('2d') ?? null;
    if (pen) pen.font = NAME_FONT;
    w = pen ? pen.measureText(text).width : text.length * 7;
    if (widths.size > 5000) widths.clear();
    widths.set(text, w);
  }
  return w;
}
// Anything measured before the font arrived used a fallback's widths.
void document.fonts?.ready.then(() => widths.clear());

export interface PlainCard {
  w: number;
  h: number;
  /** The address to print, or ''. */
  ip: string;
}

export const cardIp = (address: string | undefined, options: CardOptions): string =>
  options.ips ? (address ?? '').trim().slice(0, IP_MAX) : '';

/** A one-line card, or null when the name or address needs the wrapping kind. */
export function plainCard(name: string, address: string | undefined, options: CardOptions): PlainCard | null {
  const ip = cardIp(address, options);
  const nameW = nameWidth(name);
  if (nameW > CARD_WIDTH - 22 || ip.length > 28) return null;
  return { w: Math.max(24, nameW + 22, ip ? ip.length * IP_CHAR_W + 18 : 0), h: PLAIN_H + (ip ? IP_H : 0), ip };
}

/** The card's box over artwork at `art`, with room for a wrapped description by estimate. */
export function nameCardBox(d: Device, art: Rect, cx: number, options: CardOptions): Rect {
  const described = options.descriptions && hasRichText(d.descriptionHtml);
  const plain = plainCard(d.name, d.managementIp, options);
  let w = CARD_WIDTH;
  let h = plain?.h ?? PLAIN_H + 15 * Math.floor(nameWidth(d.name) / (CARD_WIDTH - 22));
  if (plain && !described) w = plain.w;
  if (described) {
    const chars = d.descriptionHtml!.replace(/<[^>]*>/g, ' ').trim().length;
    w = Math.min(CARD_WIDTH, Math.max(plain?.w ?? CARD_WIDTH, chars * 5.6 + 22));
    h += 4 + 15 * Math.min(14, Math.ceil(chars / 32));
  }
  const bottom = art.y - clampLabelHeight(d.labelHeight ?? DEFAULT_LABEL_HEIGHT);
  return { x: cx - (w * options.scale) / 2, y: bottom - h * options.scale, w: w * options.scale, h: h * options.scale };
}
