import { memo } from 'react';
import { sanitizeHtml, hasRichText } from '@/lib/sanitizeHtml';
import { useCardOptions } from '@/lib/settings';
import { CARD_WIDTH, PLAIN_H, cardIp, plainCard } from './nameCard';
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

/** foreignObject viewport height; the card is bottom-aligned within it so its
 *  bottom edge meets the leader regardless of how much description text wraps. */
const CARD_BOX_HEIGHT = 260;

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
  const options = useCardOptions();
  const { scale, descriptions } = options;
  const ip = cardIp(address, options);
  // Grow from the point the leader meets the card, so the card stays put over its device.
  const sized =
    scale === 1
      ? undefined
      : `translate(${cx} ${cardBottomY}) scale(${scale}) translate(${-cx} ${-cardBottomY})`;
  const desc = descriptions && hasRichText(descriptionHtml) ? sanitizeHtml(descriptionHtml) : '';
  // Most cards are just a short name. Those are drawn as plain SVG: a <foreignObject> embeds a
  // whole HTML layout per device, which dominated painting on large diagrams.
  const plain = desc ? null : plainCard(name, address, options);
  if (plain) {
    const { w, h } = plain;
    const y = cardBottomY - h;
    return (
      <g className={styles.infoCard}>
        {lh > 2 && (
          <line className={styles.infoLeader} x1={cx} y1={anchorY} x2={cx} y2={cardBottomY} />
        )}
        <g transform={sized}>
          <rect className={styles.plainShadow} x={cx - w / 2} y={y + 2} width={w} height={h} rx={8} />
          <g className={styles.plainCard} data-name-card onDoubleClick={onDoubleClickName}>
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
            <div className={styles.infoCardName} data-name-card onDoubleClick={onDoubleClickName}>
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
