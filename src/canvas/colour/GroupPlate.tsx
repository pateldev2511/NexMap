import { memo } from 'react';
import type { GroupTag } from '@/model/colourBy';
import type { NodeLod } from '../deviceVisuals';
import { CHIP_H, PLATE_PAD, PLATE_RADIUS, chips, ellipseOutline, rectOutline, stripes } from './tagArt';
import styles from './Colour.module.css';

interface Props {
  tag: GroupTag;
  /** The artwork's box; the plate sits just outside it. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Isometric: a disc on the floor, centred here, instead of a card. */
  floorX?: number;
  floorY?: number;
  lod: NodeLod;
}

/** The tinted plate behind a device while a "Colour by" view is on. */
export const GroupPlate = memo(function GroupPlate({ tag, x, y, w, h, floorX, floorY, lod }: Props) {
  const floor = floorX === undefined || floorY === undefined ? null : { x: floorX, y: floorY };
  const one = tag.marks.length === 1 ? tag.marks[0]! : null;
  const px = x - PLATE_PAD;
  const py = y - PLATE_PAD;
  const pw = w + PLATE_PAD * 2;
  const ph = h + PLATE_PAD * 2;
  const rx = w * 0.72;
  const ry = w * 0.36;
  const outline = floor ? ellipseOutline(rx, ry) : rectOutline(pw, ph, PLATE_RADIUS);
  const shape = (key: string, props: React.SVGProps<SVGElement>) =>
    floor ? (
      <ellipse key={key} cx={floor.x} cy={floor.y} rx={rx} ry={ry} {...(props as React.SVGProps<SVGEllipseElement>)} />
    ) : (
      <rect key={key} x={px} y={py} width={pw} height={ph} rx={PLATE_RADIUS} {...(props as React.SVGProps<SVGRectElement>)} />
    );
  const chipTop = floor ? floor.y + ry - CHIP_H / 2 + 2 : py + ph - CHIP_H / 2;
  return (
    <g className={styles.plate} data-groups={tag.names || 'none'}>
      {shape('fill', { className: one ? (lod === 'glyph' ? styles.fillFar : styles.fill) : styles.fillPlain, style: one ? { fill: `var(--cb-${one.hue})` } : undefined })}
      {stripes(tag.marks, outline).map((s, i) =>
        shape(`s${i}`, {
          className: styles.edge,
          style: { stroke: `var(--cb-${s.hue})` },
          strokeDasharray: s.dash,
          strokeDashoffset: s.offset,
        }),
      )}
      {lod === 'full' &&
        chips(tag, floor?.x ?? x + w / 2, chipTop).map((c, i) => (
          <g key={i} className={styles.chip}>
            <rect
              x={c.x}
              y={c.y}
              width={c.w}
              height={CHIP_H}
              rx={CHIP_H / 2}
              style={c.hue === undefined ? undefined : { stroke: `var(--cb-${c.hue})` }}
            />
            {c.hue !== undefined && (
              <circle cx={c.x + 7.5} cy={c.y + CHIP_H / 2} r={3} style={{ fill: `var(--cb-${c.hue})` }} />
            )}
            <text x={c.hue === undefined ? c.x + 5 : c.x + 13.5} y={c.y + CHIP_H / 2 + 3.4}>
              {c.text}
            </text>
          </g>
        ))}
    </g>
  );
});
