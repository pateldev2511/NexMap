import { memo } from 'react';
import type { Device } from '@/model/types';
import { NexIcon } from '@/ui/icons/NexIcon';
import { defaultDeviceName } from '@/model/schema';
import { deviceVisual, LODS, type NodeLod } from './deviceVisuals';
import { BlueprintIcon } from './BlueprintIcon';
import { DeviceSprite } from './DeviceSprite';
import { placeDevice } from './sprites';
import { NodeInfoCard } from './NodeInfoCard';
import { GroupPlate } from './colour/GroupPlate';
import type { GroupTag } from '@/model/colourBy';
import { HoldsBadge, RuleBadge } from './RuleBadge';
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
  /** Breaks a declared rule (Conductor invariant) → rule badge. */
  breaksRule?: boolean;
  /** How many met declared rules can't lose this device (0/absent → none). */
  holdsUp?: number;
  /** At least one rule it holds up is enforced (a delete would be blocked). */
  holdsEnforced?: boolean;
  /** Draw in the blueprint skin (drafting ink) instead of the flat art. */
  blueprint?: boolean;
  /**
   * Flow (stress-test) only: whether this device is pulled. When defined, the node
   * is a "fail this device" toggle and reports that as its pressed state (#87).
   */
  flowFailed?: boolean;
  /** "Colour by" only: the groups it is in (none = neutral). Absent = no view on. */
  tag?: GroupTag;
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
  breaksRule,
  holdsUp = 0,
  holdsEnforced = false,
  blueprint = false,
  flowFailed,
  tag,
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
  const ariaLabel = `${device.name || typeName}, ${typeName}${tag?.names ? `, ${tag.names}` : ''}${
    device.managementIp ? `, ${device.managementIp}` : ''
  }${device.locked ? ', locked' : ''}${breaksRule ? ', breaks a declared rule' : ''}${
    holdsUp > 0 ? (holdsEnforced ? ', holds up an enforced rule' : ', holds up a declared rule') : ''
  }`;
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
      aria-pressed={flowFailed ?? selected}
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
      {tag && <GroupPlate tag={tag} x={ax} y={ay} w={aw} h={ah} lod={lod} />}
      <rect
        className={styles.deviceTileHalo}
        x={ax - 7}
        y={ay - 7}
        width={aw + 14}
        height={ah + 14}
        rx={14}
      />
      {detailed && blueprint ? (
        <BlueprintIcon type={device.type} cx={cx} cy={cy} size={Math.max(aw, ah)} />
      ) : detailed ? (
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
          ip={device.managementIp}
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
      {breaksRule && detailed && <RuleBadge x={ax} y={ay} />}
      {holdsUp > 0 && detailed && <HoldsBadge x={ax} y={ay + ah - 6} count={holdsUp} enforced={holdsEnforced} />}
    </g>
  );
}

export const DeviceNode = memo(DeviceNodeImpl);
