import { memo } from 'react';
import { sanitizeHtml, hasRichText } from '@/lib/sanitizeHtml';
import { useCardOptions } from '@/lib/settings';
import { clampLabelHeight } from './nodeCard';
import styles from './Canvas.module.css';

/**
 * FossFLOW-style floating info card rendered ABOVE a node. Shows the component
 * name (bold) and, when present, its rich-text description, in a rounded card
 * tied back to the node by a dotted leader line. The leader length is the
 * device's `labelHeight` — lifting the card raises the line with it.
 *
 * The description is UNTRUSTED (round-trips through `.nexmap` files), so it is
 * sanitized on EVERY render before going into dangerouslySetInnerHTML. The card
 * itself is non-interactive (pointer-events: none) so it never swallows node
 * drags; only the name accepts a double-click for inline rename.
 */

const CARD_WIDTH = 200;
/** foreignObject viewport height; the card is bottom-aligned within it so its
 *  bottom edge meets the leader regardless of how much description text wraps. */
const CARD_BOX_HEIGHT = 260;

/** Height of a one-line card: 12px text plus the HTML card's padding and border. */
const PLAIN_H = 29;
/** Extra height for the management IP line, and the width of one of its characters. */
const IP_H = 13;
const IP_CHAR_W = 6.1;
/** The longest an IPv6 address with a prefix gets; anything longer isn't one. */
const IP_MAX = 49;

const NAME_FONT = "700 12px 'Inter Variable', -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";
const widths = new Map<string, number>();
let pen: CanvasRenderingContext2D | null | undefined;
/** Width of a name at card size, measured once per distinct name. */
function textWidth(text: string): number {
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

interface NodeInfoCardProps {
  name: string;
  descriptionHtml?: string;
  /** Management address, drawn when Settings asks for it. */
  ip?: string;
  /** Card center, in the node's local SVG coordinate space. */
  cx: number;
  /** Y where the leader attaches to the node (top of the icon). */
  anchorY: number;
  /** Gap (px) the card floats above the anchor. */
  labelHeight: number;
  selected?: boolean;
  onDoubleClickName?: (e: React.MouseEvent) => void;
}

function NodeInfoCardImpl({
  name,
  descriptionHtml,
  ip: address,
  cx,
  anchorY,
  labelHeight,
  selected,
  onDoubleClickName,
}: NodeInfoCardProps) {
  const lh = clampLabelHeight(labelHeight);
  const cardBottomY = anchorY - lh;
  const { scale, descriptions, ips } = useCardOptions();
  const ip = ips ? (address ?? '').trim().slice(0, IP_MAX) : '';
  // Grow from the point the leader meets the card, so the card stays put over its device.
  const sized =
    scale === 1
      ? undefined
      : `translate(${cx} ${cardBottomY}) scale(${scale}) translate(${-cx} ${-cardBottomY})`;
  const desc = descriptions && hasRichText(descriptionHtml) ? sanitizeHtml(descriptionHtml) : '';
  // Most cards are just a short name. Those are drawn as plain SVG: a <foreignObject> embeds a
  // whole HTML layout per device, which dominated painting on large diagrams.
  const nameW = textWidth(name);
  if (!desc && nameW <= CARD_WIDTH - 22 && ip.length <= 28) {
    const w = Math.max(24, nameW + 22, ip ? ip.length * IP_CHAR_W + 18 : 0);
    const h = PLAIN_H + (ip ? IP_H : 0);
    const y = cardBottomY - h;
    return (
      <g className={styles.infoCard}>
        {lh > 2 && (
          <line className={styles.infoLeader} x1={cx} y1={anchorY} x2={cx} y2={cardBottomY} />
        )}
        <g transform={sized}>
          <rect className={styles.plainShadow} x={cx - w / 2} y={y + 2} width={w} height={h} rx={8} />
          <g className={styles.plainCard} onDoubleClick={onDoubleClickName}>
            <rect
              className={selected ? styles.plainSelected : undefined}
              x={cx - w / 2}
              y={y}
              width={w}
              height={h}
              rx={8}
            />
            <text x={cx} y={y + PLAIN_H / 2 + 4.3}>
              {name}
            </text>
            {ip && (
              <text className={styles.cardIp} x={cx} y={y + PLAIN_H + 5}>
                {ip}
              </text>
            )}
          </g>
        </g>
      </g>
    );
  }
  const boxX = cx - CARD_WIDTH / 2;
  const boxY = cardBottomY - CARD_BOX_HEIGHT;

  return (
    <g className={styles.infoCard}>
      {lh > 2 && (
        <line
          className={styles.infoLeader}
          x1={cx}
          y1={anchorY}
          x2={cx}
          y2={cardBottomY}
        />
      )}
      <foreignObject
        transform={sized}
        x={boxX}
        y={boxY}
        width={CARD_WIDTH}
        height={CARD_BOX_HEIGHT}
        // pointer-events:none so these large invisible card boxes never swallow
        // clicks meant for links/nodes behind them. Only the name re-enables
        // events (CSS .infoCardName) for double-click rename.
        style={{ overflow: 'visible', pointerEvents: 'none' }}
      >
        <div className={styles.infoCardBox}>
          <div
            className={`${styles.infoCardInner} ${selected ? styles.infoCardSelected : ''}`}
          >
            <div className={styles.infoCardName} onDoubleClick={onDoubleClickName}>
              {name}
            </div>
            {ip && <div className={styles.cardIp}>{ip}</div>}
            {desc && (
              <div
                className={styles.infoCardDesc}
                dangerouslySetInnerHTML={{ __html: desc }}
              />
            )}
          </div>
        </div>
      </foreignObject>
    </g>
  );
}

export const NodeInfoCard = memo(NodeInfoCardImpl);
