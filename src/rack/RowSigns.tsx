/**
 * The signs over the row view: each room's name with what it holds and the cables that leave
 * it, and each rack's name, which is also what a rack is dragged by. HTML over the drawing, so
 * they stay readable at any zoom and are real buttons for a keyboard and a screen reader.
 */
import { memo, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import type { Device, Rack, RackCable } from '@/model/types';
import { NexIcon } from '@/ui/icons/NexIcon';
import { areaFacts, areaKey, count, factLines, farLabel, groupRuns, rackCountLabel, runsOut, type AreaIndex, type RackArea, type RunGroup } from './areas';
import { AREA_TOP, ceiling, FLOOR_H, type RackSpan, type RowLayout, type RowZone } from './rackLayout';
import type { Viewport } from './viewport';
import { standing } from './wall';
import styles from './RowSigns.module.css';

/** Narrower zones (screen px) say less, and at last only their name. */
const ROOMY = 300;
const NARROW = 104;
/** Wide enough for the button that shows one alone, and for one more. */
const FOR_ALONE = 170;
const FOR_MENU = 72;
const FOR_ADD = 140;
/** A rack drawn this wide has its own menu button. */
const RACK_MENU = 150;
const DRAG_PX = 5;
/** A rack dragged this near the edge moves the row along, by this much a frame at most. */
const EDGE = 44;
const EDGE_SPEED = 16;

/** How a click on a rack changes which racks are picked. */
export type PickHow = 'toggle' | 'range';
/** What a menu is asked for. */
export type SignOf = { room: string | null } | { rack: string };

export interface RoomSignActions {
  /** Its details: a click on its name. */
  onRoom?: (area: RackArea) => void;
  onAddRack?: (areaId: string | null) => void;
  /** A menu for a room or a rack, at a point of the window. */
  onMenu?: (what: SignOf, x: number, y: number) => void;
  /** The room whose name is being changed in place, by key. */
  renaming?: string | null;
  onRenaming?: (key: string | null) => void;
  onRename?: (areaId: string, name: string) => void;
  /** Racks picked to do something with together. */
  picked?: ReadonlySet<string>;
  onPick?: (rackId: string, how: PickHow) => void;
  /** The room whose details are shown, by key. */
  roomKey?: string | null;
}

export interface RowSignsProps extends RoomSignActions {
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
  /** Move the drawing sideways: a dragged rack is at its edge. */
  onPan?: (dx: number) => void;
  onFocusRack: (rackId: string) => void;
  onShowArea?: (area: RackArea, alone: boolean) => void;
  /** Racks let go over a room: in this place of it (itself, or a row), before that rack. */
  onPlaceRacks?: (rackIds: readonly string[], placeId: string | null, beforeRackId?: string) => void;
  onMoveArea?: (areaId: string, dir: -1 | 1) => void;
  onNewArea?: (rackIds: readonly string[]) => void;
}

/** Racks in the hand, and where they would go. */
interface Held {
  ids: readonly string[];
  name: string;
  x: number;
  y: number;
  /** Near the right edge its label is on the other side. */
  flip: boolean;
  to: { zone: RowZone | null; place: string | null; row: string; before: string | undefined; at: number } | 'new' | null;
}

const NONE: ReadonlySet<string> = new Set();
const several = (e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }): PickHow | null =>
  e.shiftKey ? 'range' : e.ctrlKey || e.metaKey ? 'toggle' : null;

export function RowSigns(props: RowSignsProps) {
  const { vp, layout } = props;
  const [held, setHeld] = useState<Held | null>(null);
  const newRef = useRef<HTMLDivElement>(null);
  const heldRef = useRef(held);
  heldRef.current = held;
  const live = useRef(props);
  live.current = props;

  /** Where racks let go here would stand: their room and row, and the rack they come before. */
  const landing = (clientX: number, clientY: number, ids: readonly string[]): Held['to'] => {
    const { layout, span, svgPoint } = live.current;
    const box = newRef.current?.getBoundingClientRect();
    if (box && clientX >= box.left && clientX <= box.right && clientY >= box.top && clientY <= box.bottom) return 'new';
    const p = svgPoint(clientX, clientY);
    const zone = layout.zones.find((z) => p.x >= z.x && p.x <= z.x + z.w) ?? null;
    if (layout.zones.length > 0 && !zone) return null;
    const right = (c: RowLayout['placements'][number]) => c.offsetX + span(c.rack, c.size.width);
    const mates = layout.placements.filter((c) => !ids.includes(c.rack.id) && (!zone || zone.area.racks.includes(c.rack)));
    const i = mates.findIndex((c) => p.x < c.offsetX + span(c.rack, c.size.width) / 2);
    const next = i < 0 ? undefined : mates[i];
    const last = i < 0 ? mates[mates.length - 1] : mates[i - 1];
    // Between two rows, the nearer one takes it.
    const toLast = !!last && (!next || (next.rack.locationId !== last.rack.locationId && p.x < (right(last) + next.offsetX) / 2));
    const beside = toLast ? last : next;
    const place = zone ? (zone.area.rows.length > 0 ? beside?.rack.locationId : undefined) ?? zone.area.id : null;
    const at = beside ? (toLast ? right(beside) + 24 : beside.offsetX - 24) : zone ? zone.x + zone.w / 2 : 0;
    return { zone, place, row: zone?.area.rows.find((r) => r.id === place)?.name ?? '', before: next?.rack.id, at };
  };

  const grab = (e: ReactPointerEvent<HTMLButtonElement>, rackId: string, rackName: string) => {
    if (e.button !== 0 || !props.onPlaceRacks || several(e)) return;
    const { picked = NONE, index } = props;
    const ids = picked.has(rackId) ? index.racks.filter((r) => picked.has(r.id)).map((r) => r.id) : [rackId];
    const name = ids.length > 1 ? `${ids.length} racks` : rackName;
    const from = { x: e.clientX, y: e.clientY };
    const el = e.currentTarget;
    const box = el.closest('[data-canvas-surface]')?.getBoundingClientRect();
    el.setPointerCapture(e.pointerId);
    let dragging = false;
    let at = from;
    let frame = 0;
    const show = () => setHeld({ ids, name, x: at.x - (box?.left ?? 0), y: at.y - (box?.top ?? 0), flip: !!box && at.x > box.right - 220, to: landing(at.x, at.y, ids) });
    /** At the edge the row comes along, faster the nearer the edge. */
    const along = () => {
      const into = !box ? 0 : at.x < box.left + EDGE ? at.x - box.left - EDGE : at.x > box.right - EDGE ? at.x - box.right + EDGE : 0;
      if (into !== 0) {
        live.current.onPan?.(-Math.max(-1, Math.min(1, into / EDGE)) * EDGE_SPEED);
        show();
      }
      frame = requestAnimationFrame(along);
    };
    const move = (m: PointerEvent) => {
      if (!dragging && Math.hypot(m.clientX - from.x, m.clientY - from.y) < DRAG_PX) return;
      if (!dragging) frame = requestAnimationFrame(along);
      dragging = true;
      at = { x: m.clientX, y: m.clientY };
      show();
    };
    const end = (commit: boolean, released: boolean) => {
      cancelAnimationFrame(frame);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', stop);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', cancel);
      setHeld(null);
      if (!dragging) return;
      // Where the pointer is now: the last picture can be a frame behind.
      const to = commit ? landing(at.x, at.y, ids) : null;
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
      if (!to) return;
      if (to === 'new') live.current.onNewArea?.(ids);
      else live.current.onPlaceRacks?.(ids, to.place, to.before);
    };
    const up = (u: PointerEvent) => {
      at = { x: u.clientX, y: u.clientY };
      end(true, true);
    };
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
  const racks = held && held.ids.length > 1 ? 'racks' : 'rack';
  return (
    <div className={styles.layer}>
      <div className={styles.world} style={{ transform: `translate3d(${vp.tx}px, ${vp.ty}px, 0)` }}>
        <Signs {...props} latest={live} scale={vp.scale} onGrab={onGrab} held={held?.ids ?? null} />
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
      {held && props.onNewArea && (
        <div ref={newRef} data-testid="new-room-drop" className={`${styles.newArea} ${held.to === 'new' ? styles.newAreaOn : ''}`}>
          <b>New room</b>
          <span>Drop the {racks} here</span>
        </div>
      )}
      {held && (
        <div className={styles.ghost} style={{ transform: `translate(${held.x + (held.flip ? -10 : 10)}px, ${held.y + 10}px)${held.flip ? ' translateX(-100%)' : ''}` }}>
          {held.name}
          <span>{held.to === 'new' ? 'to a new room' : over?.zone ? `to ${[over.zone.area.name, over.row].filter(Boolean).join(', ')}` : over ? 'here' : 'not here'}</span>
        </div>
      )}
    </div>
  );
}

type SignsProps = RowSignsProps & {
  /** What the signs do now: they are drawn less often than that changes. */
  latest: { readonly current: RowSignsProps };
  scale: number;
  onGrab: (e: ReactPointerEvent<HTMLButtonElement>, rackId: string, name: string) => void;
  held: readonly string[] | null;
};

/** What decides how the signs look. What they do is read when it is done. */
const LOOKS = ['scale', 'layout', 'index', 'devices', 'cables', 'alone', 'rows', 'held', 'renaming', 'picked', 'roomKey'] as const;

const ACTS = ['onShowArea', 'onMoveArea', 'onRoom', 'onAddRack', 'onMenu', 'onRenaming', 'onRename'] as const;

/** What moves with the drawing: only a new zoom or a new design draws these again. */
const Signs = memo(
  function Signs(props: SignsProps) {
    const { layout, index, devices, cables, scale, span, rows, held, picked = NONE, roomKey, latest: live } = props;
    const about = useMemo(
      () =>
        layout.zones.map(({ area }) => ({
          facts: areaFacts(index, area, devices, cables),
          runs: groupRuns(index, area, runsOut(index, new Set(area.racks.map((r) => r.id)), devices, cables)),
        })),
      [layout, index, devices, cables],
    );
    const act = useMemo(() => {
      const late = <K extends typeof ACTS[number]>(k: K) => ((...args: unknown[]) => (live.current[k] as ((...a: unknown[]) => void) | undefined)?.(...args)) as SignsProps[K];
      return Object.fromEntries(ACTS.filter((k) => live.current[k]).map((k) => [k, late(k)])) as Partial<SignsProps>;
    }, [live]);
    const named = index.areas.filter((a) => a.id !== null);
    const lonely = layout.zones.length === 0 && layout.placements.length < 2;
    return (
      <>
        {layout.zones.map((z, i) => (
          <AreaSign
            key={areaKey(z.area)}
            {...props}
            {...act}
            zone={z}
            facts={about[i]!.facts}
            runs={about[i]!.runs}
            rows={rows}
            first={named[0]?.id === z.area.id}
            last={named[named.length - 1]?.id === z.area.id}
            selected={roomKey === areaKey(z.area)}
          />
        ))}
        {layout.zones.flatMap((z) => z.rows).map((r) =>
          r.name ? (
            <div key={r.id} className={styles.row} data-row={r.id} style={{ left: r.x * scale, width: r.w * scale, top: (layout.height + FLOOR_H + 24) * scale }}>
              {r.name}
            </div>
          ) : null,
        )}
        {layout.placements.map((c) => (
          <RackSign key={c.rack.id} live={live} onGrab={props.onGrab} rack={c.rack} x={c.offsetX * scale} y={c.y * scale} w={span(c.rack, c.size.width) * scale} h={c.size.height * scale}
            drag={!!props.onPlaceRacks && !lonely} held={!!held?.includes(c.rack.id)} picked={picked.has(c.rack.id)} picking={picked.size > 0} />
        ))}
      </>
    );
  },
  (a, b) => LOOKS.every((k) => a[k] === b[k]),
);

function RackSign({ live, onGrab, rack, x, y, w, h, drag, held, picked, picking }: {
  live: SignsProps['latest'];
  onGrab: SignsProps['onGrab'];
  rack: Rack;
  x: number;
  y: number;
  w: number;
  h: number;
  drag: boolean;
  held: boolean;
  picked: boolean;
  picking: boolean;
}) {
  const touch = useRef(false);
  const name = rack.name.trim() || 'Unnamed rack';
  // Zoomed out so far that its name is not even a letter wide, the drawing itself is enough to click.
  const tiny = w < 26;
  const menu = w >= RACK_MENU && !!live.current.onMenu;
  const pick = (how: PickHow) => live.current.onPick?.(rack.id, how);
  return (
    <>
      {picked && <div className={styles.picked} style={{ left: x - 4, top: y - 4, width: w + 8, height: h + 8 }} />}
      <span
        className={styles.rackSign}
        style={{ left: x, top: y - 4, maxWidth: Math.max(22, w - (w > 290 ? 60 : 4)), display: tiny && !picking ? 'none' : undefined }}
        onContextMenu={(e) => {
          if (!live.current.onMenu) return;
          e.preventDefault();
          e.stopPropagation();
          live.current.onMenu({ rack: rack.id }, e.clientX, e.clientY);
        }}
      >
        <button
          type="button"
          data-canvas-chrome
          data-rack-sign={rack.id}
          aria-pressed={live.current.onPick ? picked : undefined}
          className={`${styles.rack} ${held ? styles.held : ''} ${drag ? styles.grab : ''} ${picked ? styles.rackPicked : ''}`}
          title={`${name}, ${rack.ruHeight}U. ${standing(rack)}. Click to open it${drag ? ', drag it to another place, or Shift-click to pick several' : ''}.`}
          aria-label={`${name}, ${rack.ruHeight}U, ${standing(rack).toLowerCase()}. Open it.`}
          onPointerDown={(e) => {
            touch.current = e.pointerType === 'touch';
            e.stopPropagation();
            onGrab(e, rack.id, name);
          }}
          onKeyDown={(e) => {
            const how = several(e);
            if (!how || (e.key !== ' ' && e.key !== 'Enter')) return;
            e.preventDefault();
            e.stopPropagation();
            pick(how);
          }}
          onClick={(e) => {
            // Once racks are being picked, a finger has no Shift to hold.
            const how = several(e) ?? (picking && touch.current ? 'toggle' : null);
            if (how) pick(how);
            else live.current.onFocusRack(rack.id);
          }}
        >
          {drag && w > 60 && <span className={styles.grip} aria-hidden="true">⠿</span>}
          <span className={styles.rackName}>{name}</span>
          {w > 60 && <small>{rack.ruHeight}U</small>}
        </button>
        {menu && (
          <button type="button" data-canvas-chrome className={styles.more} aria-haspopup="menu" aria-label={`More for the rack ${name}`} title="More: move, copy, delete"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              const b = e.currentTarget.getBoundingClientRect();
              live.current.onMenu?.({ rack: rack.id }, b.left, b.bottom + 4);
            }}
          >
            ⋯
          </button>
        )}
      </span>
    </>
  );
}

function AreaSign({ zone, scale, facts, runs, rows, alone, first, last, selected, layout, renaming, onShowArea, onMoveArea, onRoom, onAddRack, onMenu, onRenaming, onRename }: SignsProps & {
  zone: RowZone;
  facts: ReturnType<typeof areaFacts>;
  runs: RunGroup[];
  first: boolean;
  last: boolean;
  selected: boolean;
}) {
  const { area } = zone;
  const w = zone.w * scale;
  const roomy = w >= ROOMY;
  const key = areaKey(area);
  const naming = area.id !== null && renaming === key;
  const menuAt = (el: HTMLElement) => {
    const b = el.getBoundingClientRect();
    onMenu?.({ room: area.id }, b.left, b.bottom + 4);
  };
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
    <>
      {area.color && <div className={styles.band} style={{ left: zone.x * scale, width: w, top: -AREA_TOP * scale, background: area.color }} />}
      {selected && <div className={styles.chosen} style={{ left: zone.x * scale, width: w, top: -AREA_TOP * scale, height: (layout.height + AREA_TOP) * scale }} />}
      <section
        data-canvas-chrome
        data-area={key}
        className={`${styles.area} ${area.id === null ? styles.none : ''}`}
        style={{ left: zone.x * scale, width: w, top: ceiling(scale) - 6, minHeight: 44 + rows * 29 }}
        aria-label={`Room: ${area.name}`}
        onContextMenu={(e) => {
          if (!onMenu) return;
          e.preventDefault();
          e.stopPropagation();
          onMenu({ room: area.id }, e.clientX, e.clientY);
        }}
      >
        <div className={styles.head}>
          {naming ? (
            <RoomName name={area.name} onDone={(name) => { if (name !== null) onRename?.(area.id!, name); onRenaming?.(null); }} />
          ) : (
            <h3 title={[area.within, area.name].filter(Boolean).join(' / ')}>
              {onRoom ? (
                <button
                  type="button"
                  className={styles.name}
                  aria-pressed={selected}
                  title={area.id === null ? 'These racks have no room yet' : `${area.name}. Click for its details, double-click or F2 to rename it.`}
                  onClick={() => onRoom(area)}
                  onDoubleClick={() => { if (area.id !== null) onRenaming?.(key); }}
                  onKeyDown={(e) => {
                    if (e.key !== 'F2' || area.id === null) return;
                    e.preventDefault();
                    e.stopPropagation();
                    onRenaming?.(key);
                  }}
                >
                  {area.name}
                </button>
              ) : area.name}
              {roomy && area.within && <small>{area.within}</small>}
            </h3>
          )}
          {w >= FOR_MENU && !naming && (
            <span className={styles.tools}>
              {!alone && area.id !== null && onMoveArea && roomy && !(first && last) && (
                <>
                  <button type="button" aria-label={`Move ${area.name} left along the row`} title="Move the room left" disabled={first} onClick={() => onMoveArea(area.id!, -1)}>◀</button>
                  <button type="button" aria-label={`Move ${area.name} right along the row`} title="Move the room right" disabled={last} onClick={() => onMoveArea(area.id!, 1)}>▶</button>
                </>
              )}
              {onAddRack && w >= FOR_ADD && (
                <button type="button" aria-label={area.id === null ? 'Add a rack without a room' : `Add a rack to ${area.name}`} title={area.id === null ? 'Add a rack without a room' : 'Add a rack to this room'} onClick={() => onAddRack(area.id)}>
                  <NexIcon name="plus" size={13} />
                </button>
              )}
              {onShowArea && (alone || w >= FOR_ALONE || !onMenu) && (
                <button
                  type="button"
                  aria-label={alone ? 'Show all rooms' : `Look at ${area.name} alone`}
                  title={alone ? 'Show all rooms' : 'Look at this room alone'}
                  aria-pressed={alone}
                  onClick={() => onShowArea(area, true)}
                >
                  <NexIcon name={alone ? 'close' : 'zoom-selection'} size={13} />
                </button>
              )}
              {onMenu && (
                <button type="button" className={styles.dots} aria-haspopup="menu" aria-label={`More for ${area.name}`} title="More: rename, move, duplicate, delete" onClick={(e) => menuAt(e.currentTarget)}>⋯</button>
              )}
            </span>
          )}
        </div>
        {roomy ? (
          <p className={styles.facts}>{factLines(facts).slice(0, 4).join(' · ')}</p>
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
      {area.racks.length === 0 && onAddRack && (
        <div className={styles.vacant} data-canvas-chrome style={{ left: zone.x * scale, width: w, top: 0, height: layout.height * scale }}>
          <button type="button" aria-label={`Add a rack to the empty room ${area.name}`} onClick={() => onAddRack(area.id)}>
            {w >= FOR_ADD ? '+ Add a rack' : '+'}
          </button>
          {w >= FOR_ALONE && <span>or drag one here by its name</span>}
        </div>
      )}
    </>
  );
}

/** A room's name, changed where it stands. Enter or leaving it keeps the new one, Escape the old. */
function RoomName({ name, onDone }: { name: string; onDone: (name: string | null) => void }) {
  const [text, setText] = useState(name);
  const done = useRef(false);
  const finish = (keep: boolean) => {
    if (done.current) return;
    done.current = true;
    const next = text.trim();
    onDone(keep && next && next !== name ? next : null);
  };
  return (
    <input
      autoFocus
      className={styles.naming}
      aria-label={`New name for ${name}`}
      value={text}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(e: ReactKeyboardEvent) => {
        e.stopPropagation();
        if (e.key === 'Enter') finish(true);
        if (e.key === 'Escape') finish(false);
      }}
    />
  );
}
