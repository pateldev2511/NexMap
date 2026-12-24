import { memo } from 'react';
import type { Device } from '@/model/types';
import { NexIcon } from '@/ui/icons/NexIcon';
import { defaultDeviceName } from '@/model/schema';
import { deviceVisual, LODS, type NodeLod } from './deviceVisuals';
import { DeviceSprite } from './DeviceSprite';
import { placeDevice } from './sprites';
import { isoProjectPx, type IsoTile } from './iso';
import { NodeInfoCard } from './NodeInfoCard';
import { DEFAULT_LABEL_HEIGHT } from './nodeCard';
import { GroupPlate } from './colour/GroupPlate';
import type { GroupTag } from '@/model/colourBy';
import { HoldsBadge, RuleBadge } from './RuleBadge';
import styles from './Canvas.module.css';

interface IsoDeviceNodeProps {
  device: Device;
  selected: boolean;
  /** Demoted because something else is selected (focus dimming). */
  dimmed?: boolean;
  lod: NodeLod;
  gridSize: number;
  tile: IsoTile;
  validTarget?: boolean;
  hasIssue?: boolean;
  /** Breaks a declared rule (Conductor invariant) → rule badge. */
  breaksRule?: boolean;
  /** How many met declared rules can't lose this device (0/absent → none). */
  holdsUp?: number;
  /** At least one rule it holds up is enforced (a delete would be blocked). */
  holdsEnforced?: boolean;
  /**
   * Flow (stress-test) only: whether this device is pulled. When defined, the node
   * is a "fail this device" toggle and reports that as its pressed state (#87).
   */
  flowFailed?: boolean;
  /** "Colour by" only: the groups it is in (none = neutral). Absent = no view on. */
  tag?: GroupTag;
  onPointerDown: (e: React.PointerEvent, id: string) => void;
  onLabelDoubleClick?: (e: React.MouseEvent, id: string) => void;
  onActivate?: (id: string) => void;
}

/**
 * A device rendered as an upright 3D icon on the isometric floor. The invisible
 * projected footprint still handles clicks exactly, but the visible device is the
 * icon object itself rather than a tile containing a badge.
 */
function IsoDeviceNodeImpl({
  device,
  selected,
  dimmed,
  lod,
  gridSize,
  tile,
  validTarget,
  hasIssue,
  breaksRule,
  holdsUp = 0,
  holdsEnforced = false,
  flowFailed,
  tag,
  onPointerDown,
  onLabelDoubleClick,
  onActivate,
}: IsoDeviceNodeProps) {
  const visual = deviceVisual(device.type);
  const typeName = defaultDeviceName(device.type);
  const ariaLabel = `${device.name || typeName}, ${typeName}${tag?.names ? `, ${tag.names}` : ''}${
    device.managementIp ? `, ${device.managementIp}` : ''
  }${device.locked ? ', locked' : ''}${breaksRule ? ', breaks a declared rule' : ''}${
    holdsUp > 0 ? (holdsEnforced ? ', holds up an enforced rule' : ', holds up a declared rule') : ''
  }`;
  const { label: showLabel, art: detailed } = LODS[lod];
  const { x, y, width, height } = device;

  const p = (px: number, py: number) => isoProjectPx(px, py, gridSize, tile);
  const tl = p(x, y);
  const tr = p(x + width, y);
  const br = p(x + width, y + height);
  const bl = p(x, y + height);
  const c = p(x + width / 2, y + height / 2);

  const top = `${tl.x},${tl.y} ${tr.x},${tr.y} ${br.x},${br.y} ${bl.x},${bl.y}`;

  const accent = visual.accent;
  const art = placeDevice(device, 'iso', c.x, c.y);
  const { x: ax, y: ay, w: aw, h: ah } = art.box;

  return (
    <g
      className={`${styles.isoNode} ${selected ? styles.selected : ''} ${
        validTarget ? styles.validTarget : ''
      } ${dimmed ? styles.dimmed : ''}`}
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
      <polygon className={styles.isoHitArea} points={top} />
      <rect className={styles.isoHitArea} x={ax} y={ay} width={aw} height={ah} rx={8} />
      {validTarget && (
        <polygon
          className={styles.isoTargetHalo}
          points={top}
          style={{ fill: `color-mix(in srgb, ${accent} 14%, transparent)` }}
        />
      )}
      {tag && <GroupPlate tag={tag} x={ax} y={ay} w={aw} h={ah} floorX={c.x} floorY={c.y} lod={lod} />}
      <ellipse
        className={styles.deviceIconHalo}
        cx={c.x}
        cy={c.y}
        rx={aw * 0.62}
        ry={aw * 0.31}
      />
      {detailed && (
        <DeviceSprite className={styles.sprite} type={device.type} view="iso" at={art} />
      )}
      {!detailed && (
        <text className={styles.glyph} x={c.x} y={c.y} fill={accent}>
          {visual.glyph}
        </text>
      )}
      {showLabel && (
        <NodeInfoCard
          name={device.name}
          descriptionHtml={device.descriptionHtml}
          ip={device.managementIp}
          cx={c.x}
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
          size={13}
          x={ax + aw - 7}
          y={ay + ah - 7}
        />
      )}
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
      {breaksRule && detailed && (
        <RuleBadge x={ax} y={ay} />
      )}
      {holdsUp > 0 && detailed && (
        <HoldsBadge x={ax} y={ay + ah - 6} count={holdsUp} enforced={holdsEnforced} />
      )}
    </g>
  );
}

export const IsoDeviceNode = memo(IsoDeviceNodeImpl);
