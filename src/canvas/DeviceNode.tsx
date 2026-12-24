import { memo } from 'react';
import type { Device } from '@/model/types';
import { NexIcon } from '@/ui/icons/NexIcon';
import { defaultDeviceName } from '@/model/schema';
import { deviceVisual, LODS, type NodeLod } from './deviceVisuals';
import { DeviceSprite } from './DeviceSprite';
import { placeDevice } from './sprites';
import { NodeInfoCard } from './NodeInfoCard';
import { DEFAULT_LABEL_HEIGHT } from './nodeCard';
import styles from './Canvas.module.css';

interface DeviceNodeProps {
  device: Device;
  selected: boolean;
  /** Demoted because something else is selected (focus dimming). */
  dimmed?: boolean;
  /** Level of detail (DA-DES-3.4), not the raw zoom: a number that changes every frame would
   *  re-render every node on every zoom step. */
  lod: NodeLod;
  /** Highlighted as a valid drop target while connecting. */
  validTarget?: boolean;
  /** Carries an error/critical validation issue → badge. */
  hasIssue?: boolean;
  onPointerDown: (e: React.PointerEvent, id: string) => void;
  /** Double-click the on-top name label → edit it inline. */
  onLabelDoubleClick?: (e: React.MouseEvent, id: string) => void;
  /** Keyboard select (Tab to the node, Enter/Space to select it). */
  onActivate?: (id: string) => void;
}

/**
 * One device. Memoized so panning (which changes only the parent transform)
 * doesn't re-render every node. LOD hides the name label when zoomed out, which
 * is both a legibility and a paint-cost win at scale.
 */
function DeviceNodeImpl({
  device,
  selected,
  dimmed,
  lod,
  validTarget,
  hasIssue,
  onPointerDown,
  onLabelDoubleClick,
  onActivate,
}: DeviceNodeProps) {
  if (import.meta.env.MODE === 'test') {
    (globalThis as { __deviceNodeRenders?: number }).__deviceNodeRenders =
      ((globalThis as { __deviceNodeRenders?: number }).__deviceNodeRenders ?? 0) + 1;
  }
  const visual = deviceVisual(device.type);
  const typeName = defaultDeviceName(device.type);
  const ariaLabel = `${device.name || typeName}, ${typeName}${
    device.managementIp ? `, ${device.managementIp}` : ''
  }${device.locked ? ', locked' : ''}`;
  const { label: showLabel, art: detailed } = LODS[lod];
  const { width, height } = device;
  const cx = width / 2;
  const cy = height / 2;
  const art = placeDevice(device, 'hero', cx, cy);
  const { x: ax, y: ay, w: aw, h: ah } = art.box;

  return (
    <g
      className={`${styles.node} ${selected ? styles.selected : ''} ${
        validTarget ? styles.validTarget : ''
      } ${dimmed ? styles.dimmed : ''}`}
      transform={`translate(${device.x} ${device.y})`}
      onPointerDown={(e) => onPointerDown(e, device.id)}
      tabIndex={0}
      role="button"
      aria-label={ariaLabel}
      aria-pressed={selected}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onActivate?.(device.id);
        }
      }}
      data-id={device.id}
    >
      {/* The artwork is larger than the model box; the press target covers both. */}
      <rect
        className={styles.hitArea}
        x={Math.min(0, ax)}
        y={Math.min(0, ay)}
        width={Math.max(width, aw)}
        height={Math.max(height, ah)}
        rx={8}
      />
      <rect
        className={styles.deviceTileHalo}
        x={ax - 7}
        y={ay - 7}
        width={aw + 14}
        height={ah + 14}
        rx={14}
      />
      {detailed ? (
        <DeviceSprite className={styles.sprite} type={device.type} view="hero" at={art} />
      ) : (
        <text className={styles.glyph} x={cx} y={cy} fill={visual.accent}>
          {visual.glyph}
        </text>
      )}
      {showLabel && (
        <NodeInfoCard
          name={device.name}
          descriptionHtml={device.descriptionHtml}
          cx={cx}
          anchorY={ay}
          labelHeight={device.labelHeight ?? DEFAULT_LABEL_HEIGHT}
          selected={selected}
          onDoubleClickName={(e) => onLabelDoubleClick?.(e, device.id)}
        />
      )}
      {device.locked && detailed && (
        <NexIcon
          name="lock"
          className={styles.lockMark}
          size={12}
          x={ax + aw - 6}
          y={ay + ah - 6}
        />
      )}
      {/* Validation badge: color plus vector mark for non-color recognition. */}
      {hasIssue && detailed && (
        <g
          className={styles.issueBadge}
          transform={`translate(${ax + aw} ${ay})`}
        >
          <circle r={7} />
          <path d="M0 -3.8v4.3" />
          <circle className={styles.issueDot} cx={0} cy={3.4} r={1} />
        </g>
      )}
    </g>
  );
}

export const DeviceNode = memo(DeviceNodeImpl);
