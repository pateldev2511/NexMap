import { memo } from 'react';
import type { CanvasObject } from '@/model/types';
import { DEFAULT_ACCENT, hex, type ResolvedTheme } from '@/lib/accent';
import { getSetting, useResolvedTheme } from '@/lib/settings';
import { BLUEPRINT } from './blueprintArt';
import { isoProjectPx, isoUnprojectPx } from './iso';
import { ISO_TILE } from './isoFloor';
import { GRID_SIZE } from './viewport';
import { alongLabel, labelWidth, parsePaint, zoneLabelLook, type LabelSetting } from './zoneLabel';
import styles from './Canvas.module.css';

/** --canvas-bg and --accent in global.css, for working out what is behind a name. */
export const CANVAS_GROUND: Record<ResolvedTheme, { paper: string; accent: string }> = {
  light: { paper: '#eef1f6', accent: '#2f6bff' },
  dark: { paper: '#0d1117', accent: '#4c8dff' },
};

/**
 * The names of the zones, above the links that cross them and below the devices. Each is
 * lettered for what is really behind it (see zoneLabel.ts). They take no clicks: the zone
 * under a name does.
 */
function ZoneLabelsImpl({
  shapes,
  images,
  selection,
  projection,
  upright,
}: {
  shapes: readonly CanvasObject[];
  images: readonly CanvasObject[];
  selection: ReadonlySet<string>;
  projection: 'flat' | 'iso' | 'blueprint';
  /** Stands a name up at its spot on the sheared floor. */
  upright: (x: number, y: number) => string;
}) {
  const theme = useResolvedTheme();
  const accent = getSetting('accent');
  const blueprint = projection === 'blueprint';
  const ground = CANVAS_GROUND[theme];
  // A zone without a colour of its own is 8% of the accent; on a blueprint every zone is a faint wash.
  const plain = { rgb: hex(accent === DEFAULT_ACCENT ? ground.accent : accent), alpha: 0.08 };
  const setting: LabelSetting = {
    objects: [...images, ...shapes],
    paper: blueprint ? BLUEPRINT.paper : ground.paper,
    fillOf: (fill) => (blueprint ? parsePaint('rgba(230, 240, 251, 0.04)') : fill ? parsePaint(fill) : plain),
  };
  return (
    <>
      {shapes.map((o) => {
        if (o.kind !== 'shape' || !o.label) return null;
        const [x, y] = [o.x + 8, o.y + 16];
        const width = labelWidth(o.label);
        const at = projection === 'iso' ? isoProjectPx(x, y, GRID_SIZE, ISO_TILE) : { x, y };
        const look = zoneLabelLook(
          setting,
          alongLabel(at.x, at.y, width, projection === 'iso' ? (p) => isoUnprojectPx(p.x, p.y, GRID_SIZE, ISO_TILE) : undefined),
        );
        return (
          <g
            key={o.id}
            data-zone-label={o.id}
            className={`${styles.zoneLabel} ${selection.size > 0 && !selection.has(o.id) ? styles.dimmed : ''}`}
            transform={projection === 'iso' ? upright(x, y) : undefined}
          >
            {look.plate && <rect x={x - 5} y={y - 12} width={width + 12} height={17} rx={5} fill={look.ground} />}
            <text className={styles.shapeLabel} x={x} y={y} fill={look.ink} stroke={look.ground}>
              {o.label}
            </text>
          </g>
        );
      })}
    </>
  );
}

export const ZoneLabels = memo(ZoneLabelsImpl);
