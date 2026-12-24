import { memo } from 'react';
import type { Device } from '@/model/types';
import styles from './MiniMap.module.css';

/**
 * The device dots of the MiniMap, memoized. They are drawn in SCENE coordinates; the parent
 * moves and scales them with one <g transform>, so panning — even past the edge of the
 * diagram, which re-fits the map every frame — never touches N elements. `k` is bucketed by
 * the parent and only re-renders this when the minimum dot size would visibly change.
 */
export const MiniDots = memo(function MiniDots({
  devices,
  k,
}: {
  devices: Device[];
  /** Scale bucket, only for the minimum dot size; position and zoom are the parent <g>'s. */
  k: number;
}) {
  if (import.meta.env.MODE === 'test') {
    (globalThis as { __miniDotsRenders?: number }).__miniDotsRenders =
      ((globalThis as { __miniDotsRenders?: number }).__miniDotsRenders ?? 0) + 1;
  }
  return (
    <g>
      {devices.map((d) => (
        <rect
          key={d.id}
          className={styles.node}
          x={d.x}
          y={d.y}
          width={Math.max(2 / k, d.width)}
          height={Math.max(2 / k, d.height)}
          rx={1 / k}
        />
      ))}
    </g>
  );
});
