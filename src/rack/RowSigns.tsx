/**
 * The signs over the row view: each area's name with what it holds and the cables that leave
 * it, and each rack's name, which is also what a rack is dragged by. HTML over the drawing, so
 * they stay readable at any zoom and are real buttons for a keyboard and a screen reader.
 */
import { memo, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { Device, RackCable } from '@/model/types';
import { NexIcon } from '@/ui/icons/NexIcon';
import { areaFacts, areaKey, count, factLines, farLabel, groupRuns, rackCountLabel, runsOut, type AreaIndex, type RackArea, type RunGroup } from './areas';
import { AREA_TOP, ceiling, type RackSpan, type RowLayout, type RowZone } from './rackLayout';
import type { Viewport } from './viewport';
import { standing } from './wall';
import styles from './RowSigns.module.css';

/** Narrower zones (screen px) say less, and at last only their name. */
const ROOMY = 300;
const NARROW = 104;
const DRAG_PX = 5;

export interface RowSignsProps {
  layout: RowLayout;
  index: AreaIndex;
  devices: Device[];
  cables: RackCable[];
  vp: Viewport;
  span: RackSpan;
  /** Rows of cable signs in the tallest area sign: all are as tall, so their names line up. */
  rows: number;
  alone: boolean;
  svgPoint: (clientX: number, clientY: number) => { x: number; y: number };
  onFocusRack: (rackId: string) => void;
  onShowArea?: (area: RackArea, alone: boolean) => void;
  onPlaceRack?: (rackId: string, areaId: string | null, beforeRackId?: string) => void;
  onMoveArea?: (areaId: string, dir: -1 | 1) => void;
  onNewArea?: (rackId: string) => void;
}

/** A rack in the hand, and where it would go. */
interface Held {
  rackId: string;
  name: string;
  x: number;
  y: number;
  to: { zone: RowZone | null; before: string | undefined; at: number } | 'new' | null;
}

export function RowSigns(props: RowSignsProps) {
  const { vp, layout } = props;
  const [held, setHeld] = useState<Held | null>(null);
  const newRef = useRef<HTMLDivElement>(null);
  const heldRef = useRef(held);
  heldRef.current = held;
  const { svgPoint, onPlaceRack, onNewArea } = props;

  /** Where a rack let go here would stand: its area, and the rack it comes before. */
  const landing = (clientX: number, clientY: number, rackId: string): Held['to'] => {
    const box = newRef.current?.getBoundingClientRect();
    if (box && clientX >= box.left && clientX <= box.right && clientY >= box.top && clientY <= box.bottom) return 'new';
    const p = svgPoint(clientX, clientY);
    const zone = layout.zones.find((z) => p.x >= z.x && p.x <= z.x + z.w) ?? null;
    if (layout.zones.length > 0 && !zone) return null;
    const mates = layout.placements.filter((c) => c.rack.id !== rackId && (!zone || zone.area.racks.includes(c.rack)));
    const next = mates.find((c) => p.x < c.offsetX + props.span(c.rack, c.size.width) / 2);
    const last = mates[mates.length - 1];
    const at = next ? next.offsetX - 24 : last ? last.offsetX + props.span(last.rack, last.size.width) + 24 : zone ? zone.x + zone.w / 2 : 0;
    return { zone, before: next?.rack.id, at };
  };

  const grab = (e: ReactPointerEvent<HTMLButtonElement>, rackId: string, name: string) => {
    if (e.button !== 0 || !onPlaceRack) return;
    const from = { x: e.clientX, y: e.clientY };
    const el = e.currentTarget;
    const box = el.closest('[data-canvas-surface]')?.getBoundingClientRect();
    el.setPointerCapture(e.pointerId);
    let dragging = false;
    const move = (m: PointerEvent) => {
      if (!dragging && Math.hypot(m.clientX - from.x, m.clientY - from.y) < DRAG_PX) return;
      dragging = true;
      setHeld({ rackId, name, x: m.clientX - (box?.left ?? 0), y: m.clientY - (box?.top ?? 0), to: landing(m.clientX, m.clientY, rackId) });
    };
    const end = (commit: boolean, released: boolean) => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', stop);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', cancel);
      const h = heldRef.current;
      setHeld(null);
      if (!dragging) return;
      // The click that ends a drag must not open the rack.
      const swallow = (c: MouseEvent) => {
        c.preventDefault();
        c.stopImmediatePropagation();
      };
      el.addEventListener('click', swallow, { capture: true });
      const settle = () =>
        window.setTimeout(() => {
          el.removeEventListener('click', swallow, { capture: true });
          el.blur();
        }, 50);
      // After Escape the button is still down, for as long as the person holds it: the click
      // comes when they let go.
      if (released) settle();
      else {
        const letGo = () => {
          window.removeEventListener('pointerup', letGo, true);
          window.removeEventListener('pointercancel', letGo, true);
          settle();
        };
        window.addEventListener('pointerup', letGo, true);
        window.addEventListener('pointercancel', letGo, true);
      }
      if (!commit || !h?.to) return;
      if (h.to === 'new') onNewArea?.(rackId);
      else onPlaceRack(rackId, h.to.zone?.area.id ?? null, h.to.before);
    };
    const up = () => end(true, true);
    const stop = () => end(false, true);
    const cancel = () => end(false, false);
    const key = (k: KeyboardEvent) => {
      if (k.key !== 'Escape') return;
      k.stopPropagation();
      cancel();
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', stop);
    window.addEventListener('keydown', key, true);
    window.addEventListener('blur', cancel);
  };
  const grabRef = useRef(grab);
  grabRef.current = grab;
  const onGrab = useRef((e: ReactPointerEvent<HTMLButtonElement>, id: string, name: string) => grabRef.current(e, id, name)).current;

  const over = held && held.to && held.to !== 'new' ? held.to : null;
  return (
    <div className={styles.layer}>
      <div className={styles.world} style={{ transform: `translate3d(${vp.tx}px, ${vp.ty}px, 0)` }}>
        <Signs {...props} scale={vp.scale} onGrab={onGrab} heldId={held?.rackId ?? null} />
        {over && (
          <>
            {over.zone && (
              <div
                className={styles.target}
                style={{ left: over.zone.x * vp.scale, width: over.zone.w * vp.scale, top: -AREA_TOP * vp.scale, height: (layout.height + AREA_TOP) * vp.scale }}
              />
            )}
            <div className={styles.slot} data-testid="rack-slot" style={{ left: over.at * vp.scale, height: layout.height * vp.scale }} />
          </>
        )}
      </div>
      {held && onNewArea && (
        <div ref={newRef} className={`${styles.newArea} ${held.to === 'new' ? styles.newAreaOn : ''}`}>
          <b>New area</b>
          <span>Drop the rack here</span>
        </div>
      )}
      {held && (
        <div className={styles.ghost} style={{ transform: `translate(${held.x + 10}px, ${held.y + 10}px)` }}>
          {held.name}
          <span>{held.to === 'new' ? 'to a new area' : over?.zone ? `to ${over.zone.area.name}` : over ? 'here' : 'not here'}</span>
        </div>
      )}
    </div>
  );
}

/** What moves with the drawing: only a new zoom or a new design draws these again. */
const Signs = memo(
  function Signs({ layout, index, devices, cables, scale, span, rows, alone, onFocusRack, onShowArea, onMoveArea, onPlaceRack, onGrab, heldId }: RowSignsProps & {
    scale: number;
    onGrab: (e: ReactPointerEvent<HTMLButtonElement>, rackId: string, name: string) => void;
    heldId: string | null;
  }) {
    const about = useMemo(
      () =>
        layout.zones.map(({ area }) => ({
          facts: areaFacts(index, area, devices, cables),
          runs: groupRuns(index, area, runsOut(index, new Set(area.racks.map((r) => r.id)), devices, cables)),
        })),
      [layout, index, devices, cables],
    );
    const named = index.areas.filter((a) => a.id !== null);
    const lonely = layout.zones.length === 0 && layout.placements.length < 2;
    return (
      <>
        {layout.zones.map((z, i) => (
          <AreaSign
            key={areaKey(z.area)}
            zone={z}
            scale={scale}
            facts={about[i]!.facts}
            runs={about[i]!.runs}
            rows={rows}
            alone={alone}
            first={named[0]?.id === z.area.id}
            last={named[named.length - 1]?.id === z.area.id}
            onShowArea={onShowArea}
            onMoveArea={onMoveArea}
          />
        ))}
        {layout.placements.map((c) => {
          const name = c.rack.name.trim() || 'Unnamed rack';
          const drag = onPlaceRack && !lonely;
          return (
            <button
              key={c.rack.id}
              type="button"
              data-canvas-chrome
              data-rack-sign={c.rack.id}
              className={`${styles.rack} ${heldId === c.rack.id ? styles.held : ''} ${drag ? styles.grab : ''}`}
              style={{ left: c.offsetX * scale, top: c.y * scale - 4, maxWidth: Math.max(44, span(c.rack, c.size.width) * scale - (scale > 0.45 ? 60 : 4)) }}
              title={`${name}, ${c.rack.ruHeight}U. ${standing(c.rack)}. Click to open it${drag ? ', or drag it to another place in the row' : ''}.`}
              aria-label={`${name}, ${c.rack.ruHeight}U, ${standing(c.rack).toLowerCase()}. Open it.`}
              onPointerDown={(e) => {
                e.stopPropagation();
                onGrab(e, c.rack.id, name);
              }}
              onClick={() => onFocusRack(c.rack.id)}
            >
              {drag && <span className={styles.grip} aria-hidden="true">⠿</span>}
              <span className={styles.rackName}>{name}</span>
              <small>{c.rack.ruHeight}U</small>
            </button>
          );
        })}
      </>
    );
  },
  (a, b) =>
    a.scale === b.scale && a.layout === b.layout && a.index === b.index && a.devices === b.devices && a.cables === b.cables &&
    a.alone === b.alone && a.rows === b.rows && a.heldId === b.heldId,
);

function AreaSign({ zone, scale, facts, runs, rows, alone, first, last, onShowArea, onMoveArea }: {
  zone: RowZone;
  scale: number;
  facts: ReturnType<typeof areaFacts>;
  runs: RunGroup[];
  rows: number;
  alone: boolean;
  first: boolean;
  last: boolean;
  onShowArea?: RowSignsProps['onShowArea'];
  onMoveArea?: RowSignsProps['onMoveArea'];
}) {
  const { area } = zone;
  const w = zone.w * scale;
  const roomy = w >= ROOMY;
  const chips = (side: 'left' | 'right') =>
    runs.filter((g) => g.side === side).map((g) => (
      <button
        key={g.key}
        type="button"
        className={styles.run}
        title={`${count(g.runs.length, 'cable')} to ${farLabel(g)}. Go there.`}
        aria-label={`${count(g.runs.length, 'cable')} to ${farLabel(g)}. Go there.`}
        onClick={() => onShowArea?.(g.farArea, alone)}
      >
        {side === 'left' && <span aria-hidden="true">←</span>}
        <b>{g.runs.length}</b>
        <span className={styles.runName}>{farLabel(g)}</span>
        {side === 'right' && <span aria-hidden="true">→</span>}
      </button>
    ));
  return (
    <section
      data-canvas-chrome
      data-area={areaKey(area)}
      className={`${styles.area} ${area.id === null ? styles.none : ''}`}
      style={{ left: zone.x * scale, width: w, top: ceiling(scale) - 6, minHeight: 44 + rows * 29 }}
      aria-label={`Area: ${area.name}`}
    >
      <div className={styles.head}>
        <h3 title={[area.within, area.name].filter(Boolean).join(' / ')}>
          {area.name}
          {roomy && area.within && <small>{area.within}</small>}
        </h3>
        {w >= NARROW && (
          <span className={styles.tools}>
            {!alone && area.id !== null && onMoveArea && roomy && !(first && last) && (
              <>
                <button type="button" aria-label={`Move ${area.name} left along the row`} title="Move the area left" disabled={first} onClick={() => onMoveArea(area.id!, -1)}>◀</button>
                <button type="button" aria-label={`Move ${area.name} right along the row`} title="Move the area right" disabled={last} onClick={() => onMoveArea(area.id!, 1)}>▶</button>
              </>
            )}
            {onShowArea && (
              <button
                type="button"
                aria-label={alone ? 'Show all areas' : `Look at ${area.name} alone`}
                title={alone ? 'Show all areas' : 'Look at this area alone'}
                aria-pressed={alone}
                onClick={() => onShowArea(area, true)}
              >
                <NexIcon name={alone ? 'close' : 'zoom-selection'} size={13} />
              </button>
            )}
          </span>
        )}
      </div>
      {roomy ? (
        <p className={styles.facts}>
          {facts.racks === 0 ? 'No racks yet. Drag one here by its name.' : factLines(facts).slice(0, 4).join(' · ')}
        </p>
      ) : (
        w >= NARROW && <p className={styles.facts}>{rackCountLabel(facts)}</p>
      )}
      {runs.length > 0 && w >= NARROW && (
        <div className={styles.runs}>
          <span>{chips('left')}</span>
          <span>{chips('right')}</span>
        </div>
      )}
    </section>
  );
}
