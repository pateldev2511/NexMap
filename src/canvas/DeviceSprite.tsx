import type { DeviceType } from '@/model/types';
import { placeSprite, spriteUrl, type SpritePlacement, type SpriteView } from './sprites';

/** A device render inside an SVG scene, at a placement from `placeDevice`/`placeSprite`. */
export function DeviceSprite({
  type,
  view,
  at,
  className,
}: {
  type: DeviceType;
  view: SpriteView;
  at: SpritePlacement;
  className?: string;
}) {
  return (
    <image
      data-sprite={type}
      className={className}
      href={spriteUrl(type, view)}
      x={at.x}
      y={at.y}
      width={at.size}
      height={at.size}
      pointerEvents="none"
    />
  );
}

/** A standalone thumbnail for menus and palettes. */
export function DeviceThumb({
  type,
  view = 'hero',
  width,
  height,
}: {
  type: DeviceType;
  view?: SpriteView;
  width: number;
  height: number;
}) {
  // Centre on the model's bounds in both views; there is no floor to stand on here.
  const p = placeSprite(type, view, 0, 0, width, height);
  return (
    <svg
      width={width}
      height={height}
      viewBox={`${p.box.x + p.box.w / 2 - width / 2} ${p.box.y + p.box.h / 2 - height / 2} ${width} ${height}`}
      style={{ overflow: 'visible' }}
      aria-hidden="true"
    >
      <DeviceSprite type={type} view={view} at={p} />
    </svg>
  );
}
