import { useEffect, useRef, useState, useMemo, useCallback, memo } from 'react';
import type { Device, Rack, RackCable, TextObject } from '@/model/types';
import { RackCalloutLayer } from './RackCalloutLayer';
import {
  cabinetSize,
  bayOrigin,
  deviceRect,
  uLabelCenterY,
  uAtY,
  uToY,
  BAY_W,
  RAIL_PX,
  U_PX,
  FLOOR_H,
  rowLayout,
  type Rect,
} from './rackLayout';
import { pastSide, ROOM, roomParts, throughAt, throughPath, throughRing } from './roomArt';
import { isBracket, isOnWall } from './wall';
import { bracketParts } from './bracketArt';

/** A rejected drop: the slot the user aimed at + why + the nearest U that WOULD fit. */
export interface RejectInfo {
  u: number;
  span: number;
  reason: string;
  pulseU: number | null;
}
import { slotOf } from './rackModel';
import { deviceFaceParts, deviceOppositeFaceParts, devicePortLayout, rackShellParts, RACK_ART_DEFS } from './rackDeviceArt';
import { cablePath } from './cablePath';
import { cablePlug, cableRun, cableSign, cableViews, SIGNS_UP_TO, type CableView } from './cableLook';
import { hasRearPorts } from './portLayouts';
import { normalizeRect, devicesInMarquee, type Box } from './marquee';
import type { PortTarget } from './portHit';
import { useCabling, type CableGrip, type CablingHost } from './useCabling';
import {
  reduce,
  IDLE,
  ownsPointer,
  type MachineState,
  type MachineEvent,
  type Effect as MachineEffect,
  type PointerKind,
} from '@/input/machine';
import { reveal as revealBox, fit, panBy, zoomAt, zoomTo, type Viewport, IDENTITY } from './viewport';
import { normalizeWheel, resolveWheel } from '@/input/wheel';
import { useGestureLayer } from '@/input/useGestureLayer';
import { followSafariPinch } from '@/input/safariPinch';
import { getWheelAction, getConnectMode } from '@/lib/prefs';
import { getZoomOptions } from '@/lib/settings';
import { consumeRackWheelHint, RACK_WHEEL_HINT_EVENT } from './wheelHint';
import { markGestureComplete } from '@/input/quiet';
import { SelectionToolbar, ToolbarSep, toolbarStyles } from '@/ui/SelectionToolbar';
import { placeToolbar } from '@/ui/toolbarPlace';
import { NexIcon } from '@/ui/icons/NexIcon';
import { CABLE_KINDS, familyOf, kindName } from '@/model/cableKind';
import type { CableNote } from '@/model/cableChecks';
import { cableColorName } from './cableColors';

/** Deterministic per-cable phase (ms) so signal packets on parallel runs travel
 *  out of lockstep rather than pulsing as one bar of light. */
function cableFlowPhase(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) & 0x3ff;
  return -(h % 1250);
}

/** Cancel/inspect handle the keyboard router uses for in-flight rack gestures. */
export interface RackGestureApi {
  cancel: () => void;
  active: () => boolean;
  /** Clear ARMED (not in-flight) state, e.g. a click-to-cable source port.
      Returns true when something was cleared — Escape-innermost consumes it. */
  clearArmed?: () => boolean;
}

/** In-canvas quick actions for the selected DEVICE (M3: toolbar > sidebar). */
export interface RackDeviceActions {
  nudge: (delta: 1 | -1) => void;
  unmount: () => void;
  remove: () => void;
  racks: { id: string; name: string }[];
  moveToRack: (rackId: string) => void;
}

/** In-canvas cable editing (M3: THE edit path; the schedule locates). */
export interface RackCableActions {
  setColor: (color: string) => void;
  setLabel: (label: string) => void;
  setLength: (lengthFt: number | null) => void;
  remove: () => void;
  colors: string[];
  /** What the cable is by its ends, for the choice that leaves it to them. */
  byEnds: string;
  setKind: (kind: string) => void;
  notes: readonly CableNote[];
  /** Opens the ways to put something in between. */
  putRight: () => void;
  hasWays: boolean;
}
import styles from './RackDesigner.module.css';

const NOWHERE_AWAY: ReadonlyMap<string, string> = new Map();

type ScenePanel = {
  d: Device;
  panel: Rect;
  jacks: ReturnType<typeof devicePortLayout>;
  /** Its back is what is seen here. */
  back?: true;
};
interface RackLayout {
  mounted: Device[];
  portCenters: Map<string, { x: number; y: number }>;
  deviceRects: { id: string; box: Box }[];
  ports: PortTarget[];
  panels: ScenePanel[];
  ghosts: { d: Device; panel: Rect }[];
}

/**
 * The static rack scene: shell art, U gutter, ghosts, device panels, cables.
 * Memoized (perf review 2026-07-05): pan/zoom is a CSS transform on the svg,
 * so viewport frames must not regenerate rackShellParts/deviceFaceParts
 * innerHTML (a 42U rack with dense gear is 1000+ SVG elements). Re-renders
 * only on model/selection changes — rackScene.perf.test.tsx pins this.
 * Live overlays (drop preview, reject flash, marquee, rubber cable, pending
 * port ring) render OUTSIDE, in RackCanvas itself.
 */
const RackFocusScene = memo(function RackFocusScene({
  rack,
  cables,
  views,
  side,
  selectedId,
  selectedIds,
  selectedCableId,
  layout,
  away,
  hiddenCableId,
  below,
  onDevDown,
  onCableDown,
}: {
  /** Wall under it, down to the floor. */
  below: number;
  /** Cables to other areas, and where each goes. */
  away: ReadonlyMap<string, string>;
  /** The cable currently in the user's hand; the live overlay draws it instead. */
  hiddenCableId: string | null;
  rack: Rack;
  cables: RackCable[];
  views: ReadonlyMap<string, CableView>;
  side: 'front' | 'rear';
  selectedId: string | null;
  selectedIds?: Set<string>;
  selectedCableId: string | null;
  layout: RackLayout;
  onDevDown: (e: React.PointerEvent, d: Device) => void;
  onCableDown: (e: React.PointerEvent, id: string) => void;
}) {
  if (import.meta.env.MODE === 'test') {
    (globalThis as { __rackSceneRenders?: number }).__rackSceneRenders =
      ((globalThis as { __rackSceneRenders?: number }).__rackSceneRenders ?? 0) + 1;
  }
  const { width, height } = cabinetSize(rack);
  const origin = bayOrigin();
  const bayH = rack.ruHeight * U_PX;
  // Kept while devices are picked, which changes neither the art nor the cables.
  const art = useMemo(
    () => new Map(layout.panels.map(({ d, panel, back }) => [d.id, (back ? deviceOppositeFaceParts(d, panel, side) : deviceFaceParts(d, panel, 'front', rack.hideFaceplateText)).join('')])),
    [layout, side, rack],
  );
  // Haloed, bowed, selectable curves. Each cable bows by a different amount so parallel runs
  // separate; a contrasting halo keeps crossings legible; selecting one (here or in the
  // schedule) highlights it and dims the rest.
  const cableLayer = useMemo(() => cables.map((c, i) => {
    const cabinet = { offsetX: 0, size: { width, height } };
    const a = layout.portCenters.get(`${c.aEnd.deviceId}:${c.aEnd.ifaceId}`);
    const b = layout.portCenters.get(`${c.bEnd.deviceId}:${c.bEnd.ifaceId}`);
    const to = away.get(c.id);
    const near = a ?? b;
    // Its other end is in this rack, but on the side that isn't shown.
    const behind = !!near && !(a && b) && to === undefined && layout.mounted.some((d) => d.id === (a ? c.bEnd : c.aEnd).deviceId);
    if (c.id === hiddenCableId || !near || ((!a || !b) && to === undefined && !behind)) return null;
    const sel = c.id === selectedCableId;
    const anySel = selectedCableId != null;
    const { d: dPath, control } = a && b ? cablePath(a, b, i, false) : { d: (behind ? throughPath : pastSide)(near, cabinet), control: near };
    const v = views.get(c.id);
    if (!v || (v.hide && !sel)) return null;
    const op = anySel ? (sel ? 1 : 0.16) : v.dim ? 0.2 : 0.94;
    const plugs = a && b ? [a, b] : [near];
    return (
      <g
        key={c.id}
        data-cable-id={c.id}
        data-cable-family={v.family}
        style={{ cursor: 'pointer' }}
        onPointerDown={(e) => onCableDown(e, c.id)}
      >
        <title>{`${v.title}${to !== undefined ? `\nGoes to ${to}` : behind ? `\nGoes through to the ${side === 'front' ? 'back' : 'front'}` : ''}`}</title>
        <path d={dPath} fill="none" stroke="transparent" strokeWidth={10} pointerEvents="stroke" />
        <g opacity={op} pointerEvents="none" dangerouslySetInnerHTML={{ __html: cableRun(dPath, v, { wider: sel ? 1.3 : 0 }) }} />
        {/* light packet travelling A→B — the cable "carries signal"; only while there are few
            enough that animating them costs nothing, and never along a power cord */}
        {cables.length <= 24 && v.family !== 'power' && (
          <path
            className={styles.cableFlow}
            d={dPath}
            fill="none"
            stroke="#ffffff"
            strokeWidth={2.2}
            strokeLinecap="round"
            opacity={op * 0.95}
            style={{ animationDelay: `${cableFlowPhase(c.id)}ms` }}
          />
        )}
        <g opacity={op} pointerEvents="none" dangerouslySetInnerHTML={{ __html: plugs.map((q) => cablePlug(q.x, q.y, v, sel ? 1.2 : 1)).join('') + (behind ? throughRing(throughAt(near, cabinet), v.color) : cables.length <= SIGNS_UP_TO || sel ? cableSign(control.x, control.y, v) : '') }} />
        {sel && c.label && (
          <text
            x={control.x} y={control.y - 9} textAnchor="middle"
            fontFamily="var(--font-mono)" fontSize={10}
            stroke="var(--chrome-bg)" strokeWidth={3} paintOrder="stroke"
            style={{ fill: 'var(--chrome-fg)' }}
          >
            {c.label}
          </text>
        )}
      </g>
    );
  }), [cables, views, layout, away, hiddenCableId, selectedCableId, width, height, side, onCableDown]);
  return (
    <>
      <g dangerouslySetInnerHTML={{ __html: RACK_ART_DEFS }} />
      <g dangerouslySetInnerHTML={{
        __html: isBracket(rack)
          ? bracketParts({ rack, devices: layout.mounted, x: 0, y: 0, below, active: true }).join('')
          : rackShellParts({
          rackName: rack.name,
          ruHeight: rack.ruHeight,
          face: side,
          x: 0,
          y: 0,
          width,
          height,
          bayX: origin.x,
          bayY: origin.y,
          bayW: BAY_W,
          bayH,
          title: true,
          active: true,
        }).join(''),
      }} />

      {/* U-number gutter; a bracket has its own on its frame */}
      {!isBracket(rack) && Array.from({ length: rack.ruHeight }, (_, i) => {
        const u = i + 1;
        return (
          <text key={u} x={origin.x - 23} y={origin.y + uLabelCenterY(rack, u) + 3} textAnchor="end"
            fontFamily="var(--font-mono)" fontSize={9} style={{ fill: 'var(--chrome-fg-muted)' }}>{u}</text>
        );
      })}

      {/* opposite-face ghosts (behind), then live devices. Full-depth gear
          shows its rear hardware; shallow gear is a muted occupancy hint. */}
      {layout.ghosts.map(({ d, panel }) => (
        <g key={`ghost-${d.id}`} pointerEvents="none" aria-hidden="true">
          <title>{`${d.name} — mounted on the ${slotOf(d).side} face`}</title>
          <g dangerouslySetInnerHTML={{ __html: deviceOppositeFaceParts(d, panel, side).join('') }} />
        </g>
      ))}
      {layout.panels.map(({ d, panel, jacks, back }) => {
        const isSel = d.id === selectedId || (selectedIds?.has(d.id) ?? false);
        const anySel = selectedId != null || (selectedIds?.size ?? 0) > 0;
        return (
          <g
            key={d.id}
            className={`${styles.devhit} ${anySel && !isSel ? styles.devDimmed : ''}`}
            data-dev-id={d.id}
            onPointerDown={(e) => onDevDown(e, d)}
            role="button"
            tabIndex={0}
            aria-label={`${d.name}${back ? ', back' : ''}, U${d.ru}${(d.ruSpan ?? 1) > 1 ? `–U${(d.ru ?? 0) + (d.ruSpan ?? 1) - 1}` : ''}`}
          >
            {/* realistic device art (shared, hex SVG strings) */}
            <g
              dangerouslySetInnerHTML={{
                // Gear mounted on the face you're viewing shows you its FRONT; the
                // back of a chassis only appears via deviceOppositeFaceParts.
                __html: art.get(d.id)!,
              }}
            />
            {/* transparent hit area so the whole panel drags/selects */}
            <rect x={panel.x} y={panel.y} width={panel.w} height={panel.h} fill="transparent" />
            {/* per-jack markers: hit-testing uses portAt(); these exist so e2e
                specs (and devtools) can FIND ports */}
            {jacks.map((j) => (
              <rect
                key={`port-${d.id}-${j.ifaceId}`}
                data-port={`${d.id}:${j.ifaceId}`}
                x={j.x}
                y={j.y}
                width={j.w}
                height={j.h}
                fill="transparent"
                pointerEvents="none"
              />
            ))}
            {isSel && (
              <rect x={panel.x} y={panel.y} width={panel.w} height={panel.h} rx={3}
                fill="none" style={{ stroke: 'var(--accent)', strokeWidth: 2 }} pointerEvents="none" />
            )}
          </g>
        );
      })}

      {cableLayer}
    </>
  );
});

/**
 * Live SVG rack editor. Shares the rack/device/cable drawing primitives used by export,
 * while keeping interaction and selection state in React.
 */
export function RackCanvas({
  rack,
  devices,
  cables,
  cableViews: givenViews,
  callouts = [],
  away = NOWHERE_AWAY,
  selectedId,
  selectedIds,
  selectedCableId,
  side,
  armed,
  reject,
  onPlaceAt,
  onDropPreset,
  reveal,
  onSelect,
  onMarquee,
  cabling: host,
  onSelectCable,
  onMoveTo,
  onQuickPlace,
  gestureApi,
  spaceHeld,
  deviceActions,
  cableActions,
}: {
  rack: Rack;
  devices: Device[];
  cables: RackCable[];
  /** How each cable is drawn. Absent: by its kind, all of them shown. */
  cableViews?: ReadonlyMap<string, CableView>;
  /** Rack-scoped callouts (objects with rackScope === rack.id). */
  callouts?: TextObject[];
  /** Cables to other areas, and where each goes: "Wall cabinet, Reception". */
  away?: ReadonlyMap<string, string>;
  selectedId: string | null;
  /** Full multi-selection (for bulk edit highlight). Falls back to selectedId when absent. */
  selectedIds?: Set<string>;
  /** Highlighted cable (from the schedule or a click), or null. */
  selectedCableId: string | null;
  /** Which mounting face to show. Devices on the other face are hidden. */
  side: 'front' | 'rear';
  /** True when a library preset is armed for placement (changes cursor + preview). */
  armed: boolean;
  /** Last rejected drop to flash (red slot + reason + pulse), or null. */
  reject: RejectInfo | null;
  onPlaceAt: (u: number) => void;
  /** A library chip was dragged + dropped onto a U (key = preset key). */
  onDropPreset: (key: string, u: number) => void;
  /** A device to bring into view, each time `tick` changes. */
  reveal?: { id: string; tick: number } | null;
  onSelect: (id: string | null, additive?: boolean) => void;
  /** Rubber-band selection result: device ids inside the box (additive when shift/cmd held). */
  onMarquee?: (ids: string[], additive: boolean) => void;
  /** Hands-on cabling; absent → jacks are inert. */
  cabling?: CablingHost;
  onSelectCable: (id: string | null) => void;
  onMoveTo: (id: string, u: number) => void;
  /** Double-click an empty bay → place the armed or last-used preset (M4c). */
  onQuickPlace?: (u: number) => void;
  /** Filled with cancel/active so the router can Escape-cancel rack gestures. */
  gestureApi?: React.MutableRefObject<RackGestureApi | null>;
  /** Space+drag pans (contract fallback) — tracked by the designer's key stage. */
  spaceHeld?: boolean;
  /** Quick actions for the selected device (renders the floating toolbar). */
  deviceActions?: RackDeviceActions;
  /** Inline cable editing (renders the mini-controls at the cable midpoint). */
  cableActions?: RackCableActions;
}) {
  const cabinet = cabinetSize(rack);
  const views = useMemo(() => givenViews ?? cableViews(cables, devices), [givenViews, cables, devices]);
  // Grow the viewBox to include the callout column (else the SVG's overflow:hidden
  // clips it — the export already unions these bounds; the live canvas must too).
  const width = callouts.reduce((w, o) => Math.max(w, o.x + o.width + 8), cabinet.width);
  const height = callouts.reduce((h, o) => Math.max(h, o.y + o.height + 8), cabinet.height);
  const origin = bayOrigin();
  const room = useMemo(() => rowLayout([rack]), [rack]);
  /** The wall it hangs on, and the floor. */
  const backdrop = useMemo(() => roomParts(room, ROOM, 'var(--chrome-bg)'), [room]);
  const svgRef = useRef<SVGSVGElement>(null);
  const [hoverU, setHoverU] = useState<number | null>(null);
  const [dragU, setDragU] = useState<number | null>(null); // external drag-from-library
  const [marqueeBox, setMarqueeBox] = useState<Box | null>(null);
  // ── Input-machine adapter: ALL rack gestures (device move, marquee,
  // port-cable, pan) run on the pure machine in src/input/machine.ts. The
  // machine works in CLIENT px, so click-vs-drag is 4 CSS px at every zoom
  // (the old 6-SVG-unit threshold varied 20× across the zoom range), and the
  // old justMarqueed one-shot flag is replaced by the machine's expiring
  // click-swallow state.
  const machine = useRef<MachineState>(IDLE);
  const dispatchRef = useRef<
    (e: MachineEvent, mods?: { alt?: boolean; shift?: boolean }) => void
  >(() => {});
  const hoverURef = useRef<number | null>(null);
  const panPrev = useRef({ x: 0, y: 0 });

  // ── Pan / zoom viewport (mirrors the multi-rack canvas in RackRow) ───────────
  // The SVG is CSS-transformed; because clientToSvg/yToU read getBoundingClientRect(),
  // which already reflects the post-transform geometry, the hit-testing math needs no
  // changes. Wheel zooms toward the cursor; MIDDLE-mouse drags pan (left button is owned
  // by marquee / device-drag / port-cable, so panning must not steal it).
  const containerRef = useRef<HTMLDivElement>(null);
  const [vp, setVpState] = useState<Viewport>(IDENTITY);
  const moving = useGestureLayer(svgRef);
  const setVp = useCallback(
    (next: Viewport | ((v: Viewport) => Viewport)) => {
      moving();
      setVpState(next);
    },
    [moving],
  );
  const vpRef = useRef(vp);
  vpRef.current = vp;
  const rectOf = () => containerRef.current?.getBoundingClientRect();

  // True after any manual pan/zoom; auto-refits (rack switch, container
  // resize) never fight a viewport the user deliberately set. The ⊡ button
  // re-arms auto-fit.
  const userAdjusted = useRef(false);
  function fitNow() {
    userAdjusted.current = false;
    const r = rectOf();
    if (!r) return;
    // The wall round a rack that hangs, and the floor under any.
    const edge = isOnWall(rack) ? 42 : 0;
    const v = fit(width + edge * 2, height + edge + (room.height - cabinet.height) + FLOOR_H, r.width, r.height);
    setVp({ ...v, tx: v.tx + edge * v.scale, ty: v.ty + edge * v.scale });
  }
  // Fit on mount AND whenever the rack (or its height) changes — switching
  // from a 12U to a 42U cabinet must never keep the old viewport.
  useEffect(() => {
    fitNow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rack.id, rack.ruHeight, isOnWall(rack)]);
  // Find jumped to a device: pan to it if the zoom has it out of view.
  const revealed = useRef(reveal?.tick);
  useEffect(() => {
    if (!reveal || reveal.tick === revealed.current) return;
    revealed.current = reveal.tick;
    const box = deviceRects.find((r) => r.id === reveal.id)?.box;
    const r = rectOf();
    if (box && r) setVp((v) => revealBox(v, box, r.width, r.height));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal]);
  // An armed click-to-cable source doesn't survive face/rack switches — its
  // jack may no longer be visible.
  useEffect(() => cablingRef.current.letGo(), [side, rack.id]);
  // Re-fit on container resize unless the user has taken over the viewport.
  // (Also tracks the container size for floating-toolbar placement.)
  const [csize, setCsize] = useState({ w: 800, h: 600 });
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    setCsize({ w: el.clientWidth, h: el.clientHeight });
    const ro = new ResizeObserver(() => {
      setCsize({ w: el.clientWidth, h: el.clientHeight });
      if (!userAdjusted.current) fitNow();
    });
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Router hook: Escape / Cmd+Z cancel whatever rack gesture is in flight —
  // straight through the machine (effects restore visuals + release capture).
  useEffect(() => {
    if (!gestureApi) return;
    gestureApi.current = {
      cancel: () => dispatchRef.current({ type: 'escape' }),
      active: () => machine.current.phase !== 'idle',
      clearArmed: () => {
        if (!cabling.armedRef.current) return false;
        cabling.letGo();
        return true;
      },
    };
    return () => {
      if (gestureApi) gestureApi.current = null;
    };
  });
  // Wheel contract (shared with the flat canvas): plain wheel PANS by default
  // per DA-DES-5.1, ctrl/pinch zooms at the cursor, and the Settings
  // wheelAction pref flips plain wheel to zoom for those who want it.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      // One-time migration hint for returning users: their wheel used to zoom.
      if (consumeRackWheelHint()) window.dispatchEvent(new CustomEvent(RACK_WHEEL_HINT_EVENT));
      userAdjusted.current = true;
      const n = normalizeWheel(e);
      const intent = resolveWheel(n, getWheelAction(), getZoomOptions());
      if (intent.kind === 'zoom') {
        const r = el.getBoundingClientRect();
        setVp((v) => zoomAt(v, intent.factor, e.clientX - r.left, e.clientY - r.top));
      } else {
        setVp((v) => panBy(v, -intent.dx, -intent.dy));
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    const stopPinch = followSafariPinch(el, (factor, x, y) => {
      userAdjusted.current = true;
      const r = el.getBoundingClientRect();
      setVp((v) => zoomAt(v, factor, x - r.left, y - r.top));
    });
    return () => {
      el.removeEventListener('wheel', onWheel);
      stopPinch();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Window blur mid-gesture = cancel (Cmd+Tab, Mission Control): pointer
  // events stop arriving, so without this the gesture dangles with capture
  // held. The machine's 'blur' path was unit-pinned but never wired.
  useEffect(() => {
    const onBlur = () => {
      if (machine.current.phase !== 'idle') dispatchRef.current({ type: 'blur' });
    };
    window.addEventListener('blur', onBlur);
    return () => window.removeEventListener('blur', onBlur);
  }, []);

  // Container-level pointer routing: the machine owns every gesture; the
  // container is the single event owner (svg events bubble up to it) and the
  // capture target, so moves/ups keep arriving off-element.
  const onContainerDown = (e: React.PointerEvent) => {
    if (machine.current.phase !== 'idle') {
      // The gesture's own down bubbles here after an svg-level arm — only a
      // genuinely NEW pointer is second-pointer policy.
      if (e.pointerId !== machine.current.pointerId) {
        dispatchRef.current({
          type: 'down',
          pointerId: e.pointerId,
          pointerType: e.pointerType as PointerKind,
          x: e.clientX,
          y: e.clientY,
        });
      }
      return;
    }
    // Pan fallbacks (always): middle-drag, right-drag, Space+left-drag.
    if (e.button === 1 || e.button === 2 || (e.button === 0 && spaceHeld)) {
      e.preventDefault();
      dispatchRef.current({
        type: 'arm',
        gesture: 'pan',
        data: null,
        immediate: true,
        pointerId: e.pointerId,
        pointerType: e.pointerType as PointerKind,
        x: e.clientX,
        y: e.clientY,
      });
    }
  };
  const onContainerMove = (e: React.PointerEvent) => {
    if (machine.current.phase !== 'idle') {
      dispatchRef.current(
        { type: 'move', pointerId: e.pointerId, buttons: e.buttons, x: e.clientX, y: e.clientY },
        { shift: e.shiftKey },
      );
      return;
    }
    if (cabling.armed) {
      const p = clientToSvg(e.clientX, e.clientY);
      cabling.track(cabling.armed, p.x, p.y);
    }
    // Idle + armed preset: the placement preview follows the pointer.
    if (armed) setHoverU(yToU(e.clientY));
  };
  const onContainerUp = (e: React.PointerEvent) => {
    if (machine.current.phase !== 'idle') {
      dispatchRef.current({ type: 'up', pointerId: e.pointerId }, { shift: e.shiftKey });
    }
  };
  const onContainerCancel = () => dispatchRef.current({ type: 'cancel' });
  const zoomStep = (k: number) => {
    userAdjusted.current = true;
    const r = rectOf();
    setVp((v) => zoomTo(v, v.scale * k, r?.width ?? 800, r?.height ?? 600));
  };

  // Scene geometry per MODEL change, not per viewport frame: panel rects,
  // jack layouts, and the hit-test tables shared by the memoized scene, the
  // pointer handlers, and the floating toolbars. (The focus editor gets the
  // same memo boundary RackRow's RowScene got — rackScene.perf.test pins it.)
  const layout = useMemo<RackLayout>(() => {
    const mounted = devices.filter((d) => d.rackId === rack.id && d.ru != null);
    const portCenters = new Map<string, { x: number; y: number }>(); // `${devId}:${ifaceId}`
    const deviceRects: { id: string; box: Box }[] = [];
    const ports: PortTarget[] = [];
    const panels: ScenePanel[] = [];
    const ghosts: { d: Device; panel: Rect }[] = [];
    for (const d of mounted) {
      const r = deviceRect(rack, d);
      const panel: Rect = { x: origin.x + r.x, y: origin.y + r.y, w: r.w, h: r.h };
      if (slotOf(d).side === side) {
        deviceRects.push({ id: d.id, box: { x: panel.x, y: panel.y, w: panel.w, h: panel.h } });
        const jacks = devicePortLayout(d, panel);
        for (const j of jacks) {
          portCenters.set(`${d.id}:${j.ifaceId}`, { x: j.x + j.w / 2, y: j.y + j.h / 2 });
          ports.push({ deviceId: d.id, ifaceId: j.ifaceId, x: j.x, y: j.y, w: j.w, h: j.h });
        }
        panels.push({ d, panel, jacks });
      } else if (slotOf(d).mount !== 'rail') {
        // Ghosts (opposite face, rack-mounted) render BEHIND the live panels.
        if (hasRearPorts(d)) {
          // Its back has ports: it can be pressed and cabled like anything on this face.
          deviceRects.push({ id: d.id, box: { x: panel.x, y: panel.y, w: panel.w, h: panel.h } });
          const jacks = devicePortLayout(d, panel, 'rear');
          for (const j of jacks) {
            portCenters.set(`${d.id}:${j.ifaceId}`, { x: j.x + j.w / 2, y: j.y + j.h / 2 });
            ports.push({ deviceId: d.id, ifaceId: j.ifaceId, x: j.x, y: j.y, w: j.w, h: j.h });
          }
          panels.push({ d, panel, jacks, back: true });
        } else ghosts.push({ d, panel });
      }
    }
    return { mounted, portCenters, deviceRects, ports, panels, ghosts };
    // origin is layout-constant (bayOrigin() has no inputs here).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rack, devices, side]);
  const { deviceRects, ports } = layout;
  const cabling = useCabling({ ports, boxes: deviceRects, devices, cables, scaleRef: vpRef, host });
  const cablingRef = useRef(cabling);
  cablingRef.current = cabling;

  /** Map a client point to SVG user-space coordinates (uniform scale via the viewBox). */
  const clientToSvg = (clientX: number, clientY: number): { x: number; y: number } => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const r = svg.getBoundingClientRect();
    return { x: ((clientX - r.left) / r.width) * width, y: ((clientY - r.top) / r.height) * height };
  };

  // Map a client Y to a 1-based U (U1 at bottom).
  const yToU = (clientY: number): number => {
    const svg = svgRef.current;
    if (!svg) return 1;
    const rect = svg.getBoundingClientRect();
    const scale = height / rect.height;
    const localY = (clientY - rect.top) * scale - origin.y;
    return uAtY(rack, localY);
  };

  // ── Per-gesture effect table (the machine owns lifecycle; this owns rack
  // semantics). Gestures: 'pan' | 'move' (device) | 'cable' | 'bay'
  // (marquee / armed placement / empty-click).
  type CableData = { grip: CableGrip; devId: string | null; additive: boolean; second: boolean };
  type BayData = { armed: boolean; additive: boolean; sx: number; sy: number };
  const runMachineEffect = (ef: MachineEffect): void => {
    switch (ef.kind) {
      case 'capture':
        containerRef.current?.setPointerCapture?.(ef.pointerId);
        break;
      case 'release':
        try {
          containerRef.current?.releasePointerCapture?.(ef.pointerId);
        } catch {
          /* not captured here — fine */
        }
        break;
      case 'begin':
        if (ef.gesture === 'pan') {
          panPrev.current = { x: ef.x, y: ef.y };
          userAdjusted.current = true;
        } else if (ef.gesture === 'move') {
          const startRu = (ef.data as { startRu: number }).startRu;
          hoverURef.current = startRu;
          setHoverU(startRu);
        } else if (ef.gesture === 'cable') {
          cabling.pick((ef.data as CableData).grip);
        }
        break;
      case 'update':
        if (ef.gesture === 'pan') {
          const prev = panPrev.current;
          panPrev.current = { x: ef.x, y: ef.y };
          setVp((v) => panBy(v, ef.x - prev.x, ef.y - prev.y));
        } else if (ef.gesture === 'move') {
          const u = yToU(ef.y);
          hoverURef.current = u;
          setHoverU(u);
        } else if (ef.gesture === 'cable') {
          const p = clientToSvg(ef.x, ef.y);
          cabling.track((ef.data as CableData).grip, p.x, p.y);
        } else if (ef.gesture === 'bay') {
          const d = ef.data as BayData;
          if (d.armed) {
            setHoverU(yToU(ef.y));
          } else {
            const p = clientToSvg(ef.x, ef.y);
            setMarqueeBox(normalizeRect(d.sx, d.sy, p.x, p.y));
          }
        }
        break;
      case 'commit':
        markGestureComplete(); // earned quiet (M3c)
        if (ef.gesture === 'move') {
          const u = hoverURef.current;
          hoverURef.current = null;
          setHoverU(null);
          if (u != null) onMoveTo((ef.data as { id: string }).id, u);
        } else if (ef.gesture === 'cable') {
          const p = clientToSvg(ef.x, ef.y);
          cabling.finish((ef.data as CableData).grip, p.x, p.y);
        } else if (ef.gesture === 'bay') {
          const d = ef.data as BayData;
          if (d.armed) {
            onPlaceAt(yToU(ef.y)); // drag-while-armed places at the release U
          } else if (marqueeBox && onMarquee) {
            onMarquee(devicesInMarquee(deviceRects, marqueeBox), d.additive);
          }
          setMarqueeBox(null);
        }
        break;
      case 'cancel':
        if (ef.gesture === 'move') {
          hoverURef.current = null;
          setHoverU(null);
        } else if (ef.gesture === 'cable') {
          cabling.letGo();
        } else if (ef.gesture === 'bay') {
          setMarqueeBox(null);
        }
        break;
      case 'click':
        if (ef.gesture === 'cable') {
          const d = ef.data as CableData;
          const p = clientToSvg(ef.x, ef.y);
          if (d.second) {
            cabling.finish(d.grip, p.x, p.y);
            break;
          }
          if (d.grip.replug) {
            onSelectCable(d.grip.replug.cableId); // tap a taken jack = "which cable is this?"
            break;
          }
          // Click-to-cable (M4e), same pref as the flat canvas: tap one jack to
          // arm it, tap another to connect. 'drag' mode keeps taps as plain
          // device selection (the Cable tool always arms).
          if (host?.tool || getConnectMode() !== 'drag') {
            cabling.pick(d.grip);
            cabling.arm(d.grip);
          }
          if (d.devId) onSelect(d.devId, d.additive);
        } else if (ef.gesture === 'bay') {
          const d = ef.data as BayData;
          if (cabling.armedRef.current) {
            cabling.letGo(); // a tap on open space puts the cable down
            break;
          }
          if (d.armed) onPlaceAt(yToU(ef.y));
          else onSelectCable(null); // click empty space → clear the cable highlight
        }
        break;
      case 'pinchStart':
        userAdjusted.current = true;
        break;
      case 'pinchUpdate': {
        // Two-finger touch (M4a): centroid delta pans, distance ratio zooms
        // at the centroid. Machine coords are client px → container-relative
        // for the anchored zoom.
        const r = rectOf();
        const ox = r?.left ?? 0;
        const oy = r?.top ?? 0;
        const cx = (ef.a.x + ef.b.x) / 2 - ox;
        const cy = (ef.a.y + ef.b.y) / 2 - oy;
        const pcx = (ef.prevA.x + ef.prevB.x) / 2 - ox;
        const pcy = (ef.prevA.y + ef.prevB.y) / 2 - oy;
        const dist = Math.hypot(ef.a.x - ef.b.x, ef.a.y - ef.b.y);
        const prevDist = Math.hypot(ef.prevA.x - ef.prevB.x, ef.prevA.y - ef.prevB.y);
        // Touch points update in ALTERNATING events, so a straight two-finger
        // pan oscillates the distance slightly — a 1% deadband keeps pans
        // from creeping the zoom while real pinches (>1%/event) pass through.
        const ratio = prevDist > 0 ? dist / prevDist : 1;
        const zooming = Math.abs(ratio - 1) > 0.01;
        setVp((v) => {
          const panned = panBy(v, cx - pcx, cy - pcy);
          return zooming ? zoomAt(panned, ratio, cx, cy) : panned;
        });
        break;
      }
      case 'pinchEnd':
        markGestureComplete();
        break;
      default:
        break; // swallowClick handled via machine state (no DOM click listener)
    }
  };
  dispatchRef.current = (e: MachineEvent, mods?: { alt?: boolean; shift?: boolean }) => {
    const r = reduce(machine.current, e, mods);
    machine.current = r.state;
    for (const ef of r.effects) runMachineEffect(ef);
  };

  /** Press on empty canvas (devices stopPropagation, so this is bay/background). */
  const onCanvasDown = (e: React.PointerEvent) => {
    if (machine.current.phase !== 'idle') return; // container routes second pointers
    if (e.button !== 0 || spaceHeld) return; // space+left = pan (container arms it)
    const p = clientToSvg(e.clientX, e.clientY);
    dispatchRef.current({
      type: 'arm',
      gesture: 'bay',
      data: {
        armed,
        additive: e.shiftKey || e.metaKey || e.ctrlKey,
        sx: p.x,
        sy: p.y,
      },
      pointerId: e.pointerId,
      pointerType: e.pointerType as PointerKind,
      x: e.clientX,
      y: e.clientY,
    });
  };

  /**
   * Try to resolve a press as cabling. Priority is cable > device-move: jacks are the
   * smaller target, and an armed cable owns the next press wherever it lands.
   */
  const pressCable = (
    e: React.PointerEvent,
    devId: string | null,
    additive = false,
  ): boolean => {
    const p = clientToSvg(e.clientX, e.clientY);
    const waiting = cabling.armedRef.current;
    const grip = waiting ?? cabling.gripAt(p.x, p.y, true);
    if (!grip) return false;
    e.stopPropagation();
    dispatchRef.current({
      type: 'arm',
      gesture: 'cable',
      data: { grip, devId, additive, second: waiting != null } satisfies CableData,
      swallowTrailingClick: true,
      pointerId: e.pointerId,
      pointerType: e.pointerType as PointerKind,
      x: e.clientX,
      y: e.clientY,
    });
    return true;
  };

  const onCableDown = (e: React.PointerEvent, id: string) => {
    if (machine.current.phase !== 'idle' || e.button !== 0 || armed || spaceHeld) return;
    if (pressCable(e, null)) return; // the plug end sits on a jack
    e.stopPropagation();
    onSelectCable(id === selectedCableId ? null : id);
  };

  const onDevDown = (e: React.PointerEvent, d: Device) => {
    if (machine.current.phase !== 'idle') return; // container routes second pointers
    if (armed || spaceHeld) return; // placing/panning — the bay/container owns the press
    if (e.button !== 0) return; // middle/right bubble to the container pan
    e.stopPropagation();
    const additive = e.shiftKey || e.metaKey || e.ctrlKey;
    if (pressCable(e, d.id, additive)) return;
    onSelect(d.id, additive);
    if (additive) return; // additive = building a multi-selection; no move
    dispatchRef.current({
      type: 'arm',
      gesture: 'move',
      data: { id: d.id, startRu: d.ru ?? 1 },
      immediate: true, // the drop preview tracks from the press (no threshold)
      pointerId: e.pointerId,
      pointerType: e.pointerType as PointerKind,
      x: e.clientX,
      y: e.clientY,
    });
  };

  // Anchor for the cable mini-controls: the selected cable's curve control
  // point (same bow math the scene draws with).
  const selCableControl = useMemo(() => {
    if (!selectedCableId) return null;
    const i = cables.findIndex((c) => c.id === selectedCableId);
    if (i < 0) return null;
    const c = cables[i]!;
    const a = layout.portCenters.get(`${c.aEnd.deviceId}:${c.aEnd.ifaceId}`);
    const b = layout.portCenters.get(`${c.bEnd.deviceId}:${c.bEnd.ifaceId}`);
    if (!a || !b) return null;
    return cablePath(a, b, i, false).control;
  }, [cables, selectedCableId, layout]);

  // Stable identities for the memoized scene (dispatchRef pattern): a scene
  // re-render must mean the MODEL changed, never that a closure was re-minted.
  const sceneApiRef = useRef({ onDevDown, onCableDown });
  sceneApiRef.current = { onDevDown, onCableDown };
  const onDevDownStable = useCallback(
    (e: React.PointerEvent, d: Device) => sceneApiRef.current.onDevDown(e, d),
    [],
  );
  const onCableDownStable = useCallback(
    (e: React.PointerEvent, id: string) => sceneApiRef.current.onCableDown(e, id),
    [],
  );

  return (
    <div
      ref={containerRef}
      className={styles.rackEditCanvas}
      data-canvas-surface
      tabIndex={-1} /* programmatic focus target: Escape/menu-close land here */
      onPointerDown={onContainerDown}
      onPointerMove={onContainerMove}
      onPointerUp={onContainerUp}
      onPointerCancel={onContainerCancel}
      onClickCapture={(e) => {
        // Make the machine's trailing-click swallow REAL (it was designed and
        // tested but never wired): after a commit that requested it, the next
        // native click is consumed here. Capture retargeting usually eats the
        // click first — this covers gestures that start AND end on the same
        // element with its own onClick.
        if (machine.current.swallowNextClick) {
          e.preventDefault();
          e.stopPropagation();
        }
        dispatchRef.current({ type: 'nativeclick' });
      }}
      onLostPointerCapture={(e) => {
        // Fires for EVERY released pointer — including the lifted finger the
        // machine itself just released (pinch → survivor pan). Only a loss of
        // the pointer the machine still OWNS is a real cancellation.
        if (machine.current.phase !== 'idle' && ownsPointer(machine.current, e.pointerId)) {
          dispatchRef.current({ type: 'lostcapture' });
        }
      }}
      onContextMenu={(e) => e.preventDefault() /* right-drag pans; no menu here */}
      onDoubleClick={(e) => {
        // Empty-bay double-click → quick place (M4c). Pointer capture lives on
        // this container, so the browser retargets the dblclick here and
        // e.target is NOT the element under the cursor — hit-test the point
        // instead to skip devices, cables, and floating chrome (zoom cluster,
        // device/cable toolbars — double-clicking "+" must not mount gear).
        if (!onQuickPlace || machine.current.phase !== 'idle') return;
        const under = document.elementFromPoint(e.clientX, e.clientY);
        if (!under || under.closest('[data-canvas-chrome]')) return;
        if (under.closest('g[role="button"]') || under.closest('g[style*="cursor: pointer"]')) return;
        onQuickPlace(yToU(e.clientY));
      }}
    >
    <svg
      className={styles.behind}
      width={1}
      height={1}
      aria-hidden="true"
      style={{ transform: `translate3d(${vp.tx}px, ${vp.ty}px, 0) scale(${vp.scale})` }}
      dangerouslySetInnerHTML={{ __html: backdrop }}
    />
    <svg
      ref={svgRef}
      data-testid="rack-canvas"
      className={styles.svg}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      style={{ overflow: 'visible', transformOrigin: '0 0', transform: `translate3d(${vp.tx}px, ${vp.ty}px, 0) scale(${vp.scale})` }}
      onPointerDown={onCanvasDown}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('text/rack-preset')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setDragU(yToU(e.clientY));
      }}
      onDragLeave={() => setDragU(null)}
      onDrop={(e) => {
        const key = e.dataTransfer.getData('text/rack-preset');
        setDragU(null);
        if (!key) return;
        e.preventDefault();
        onDropPreset(key, yToU(e.clientY));
      }}
    >
      <RackFocusScene
        rack={rack}
        cables={cables}
        views={views}
        side={side}
        selectedId={selectedId}
        selectedIds={selectedIds}
        selectedCableId={selectedCableId}
        layout={layout}
        below={room.height - cabinet.height}
        away={away}
        onDevDown={onDevDownStable}
        onCableDown={onCableDownStable}
        hiddenCableId={cabling.heldCableId}
      />

      {/* Rack-scoped callouts + leaders — outside the memoized scene so editing
          one never re-renders 42U of faceplate art (W3e). */}
      {callouts.length > 0 && (
        <RackCalloutLayer
          callouts={callouts}
          deviceRect={(id) => {
            const dr = layout.deviceRects.find((r) => r.id === id);
            return dr ? { x: dr.box.x, y: dr.box.y, width: dr.box.w, height: dr.box.h } : null;
          }}
        />
      )}

      {/* empty-face hint — so flipping to a bare face never reads as "gear vanished".
          Anchored near the TOP of the bay (not its vertical center) so it stays visible
          without scrolling a tall 42U cabinet. */}
      {layout.panels.length === 0 && layout.ghosts.length === 0 && !armed && dragU == null && (
        <text
          x={origin.x + BAY_W / 2} y={origin.y + Math.min(110, (rack.ruHeight * U_PX) / 2 + 4)} textAnchor="middle"
          fontFamily="var(--font-ui)" fontSize={13} style={{ fill: 'var(--chrome-fg-muted)' }}
        >
          Nothing on the {side} face yet — drag gear from the left
        </text>
      )}

      {/* drop / move preview — click-arm, device-drag, OR drag-from-library */}
      {(() => {
        const previewU =
          dragU ?? (armed || machine.current.gesture === 'move' ? hoverU : null);
        if (previewU == null) return null;
        return (
          <rect
            x={origin.x + RAIL_PX} y={origin.y + uToY(rack, previewU, 1)}
            width={BAY_W - RAIL_PX * 2} height={U_PX}
            rx={3} fill="color-mix(in srgb, var(--accent) 12%, transparent)"
            stroke="var(--accent)" strokeWidth={2} strokeDasharray="5 3" pointerEvents="none"
          />
        );
      })()}

      {/* rejected-drop feedback: red slot + reason, and a pulse at the nearest free U */}
      {reject && (
        <g pointerEvents="none">
          <rect
            x={origin.x + RAIL_PX} y={origin.y + uToY(rack, reject.u, reject.span)}
            width={BAY_W - RAIL_PX * 2} height={reject.span * U_PX}
            rx={3} fill="rgba(220,38,38,0.12)" stroke="#dc2626" strokeWidth={2}
          />
          <text
            x={origin.x + RAIL_PX + 8} y={origin.y + uToY(rack, reject.u, reject.span) + reject.span * U_PX / 2 + 4}
            fontFamily="var(--font-mono)" fontSize={11} style={{ fill: '#dc2626' }}
          >
            {reject.reason}
          </text>
          {reject.pulseU != null && (
            <rect
              className={styles.pulse}
              x={origin.x + RAIL_PX} y={origin.y + uToY(rack, reject.pulseU, reject.span)}
              width={BAY_W - RAIL_PX * 2} height={reject.span * U_PX}
              rx={3} fill="var(--accent)" stroke="var(--accent)" strokeWidth={2}
            />
          )}
        </g>
      )}
      {marqueeBox && (
        <rect
          className={styles.marquee}
          x={marqueeBox.x}
          y={marqueeBox.y}
          width={marqueeBox.w}
          height={marqueeBox.h}
          pointerEvents="none"
        />
      )}
      {cabling.overlay(vp.scale, true)}
    </svg>
      <div className={styles.zoomControls} data-canvas-chrome data-demote="chrome">
        <button onClick={() => zoomStep(1 / 1.2)} aria-label="Zoom out" title="Zoom out">−</button>
        <span>{Math.round(vp.scale * 100)}%</span>
        <button onClick={() => zoomStep(1.2)} aria-label="Zoom in" title="Zoom in">+</button>
        <button onClick={fitNow} aria-label="Fit to screen" title="Fit to screen">⊡</button>
      </div>
      {/* Floating device toolbar (M3): the primary quick-action path. Hidden
          while a gesture is active. SVG-user coords → container px is pure
          math (u * scale + translate), so it never lags the transform. */}
      {deviceActions &&
        selectedId &&
        machine.current.phase !== 'active' &&
        machine.current.phase !== 'pinch' &&
        (() => {
          const dr = deviceRects.find((r) => r.id === selectedId);
          if (!dr) return null;
          return (
            <RackDeviceToolbar
              bbox={{
                x: dr.box.x * vp.scale + vp.tx,
                y: dr.box.y * vp.scale + vp.ty,
                width: dr.box.w * vp.scale,
                height: dr.box.h * vp.scale,
              }}
              vw={csize.w}
              vh={csize.h}
              currentRackId={rack.id}
              actions={deviceActions}
            />
          );
        })()}
      {/* Cable mini-controls (M3): THE cable edit path — the schedule panel
          locates; this edits. Anchored below the curve's control point. */}
      {cableActions &&
        selectedCableId &&
        selCableControl &&
        machine.current.phase !== 'active' &&
        machine.current.phase !== 'pinch' &&
        (() => {
          const cable = cables.find((c) => c.id === selectedCableId);
          if (!cable) return null;
          const cx = (selCableControl as { x: number; y: number }).x * vp.scale + vp.tx;
          const cy = (selCableControl as { x: number; y: number }).y * vp.scale + vp.ty;
          return (
            <RackCableControls
              key={cable.id}
              anchor={{ x: cx - 10, y: cy - 10, width: 20, height: 20 }}
              vw={csize.w}
              vh={csize.h}
              cable={cable}
              actions={cableActions}
            />
          );
        })()}
    </div>
  );
}

/** Floating quick actions for the selected rack device. */
function RackDeviceToolbar({
  bbox,
  vw,
  vh,
  currentRackId,
  actions,
}: {
  bbox: { x: number; y: number; width: number; height: number };
  vw: number;
  vh: number;
  currentRackId: string;
  actions: RackDeviceActions;
}) {
  const [size, setSize] = useState({ width: 240, height: 36 });
  const pos = placeToolbar(bbox, size, { width: vw, height: vh });
  return (
    <SelectionToolbar
      left={pos.left}
      top={pos.top}
      label="Device actions"
      barRef={(el) => {
        if (
          el &&
          (Math.abs(el.offsetWidth - size.width) > 1 ||
            Math.abs(el.offsetHeight - size.height) > 1)
        ) {
          setSize({ width: el.offsetWidth, height: el.offsetHeight });
        }
      }}
    >
      <button title="Nudge up 1U" aria-label="Nudge up 1U" onClick={() => actions.nudge(1)}>
        <NexIcon name="arrow-up" />
      </button>
      <button
        title="Nudge down 1U"
        aria-label="Nudge down 1U"
        onClick={() => actions.nudge(-1)}
      >
        <NexIcon name="arrow-down" />
      </button>
      <ToolbarSep />
      {actions.racks.length > 0 && (
        <>
          <select
            value={currentRackId}
            onChange={(e) => actions.moveToRack(e.target.value)}
            disabled={actions.racks.length < 2}
            aria-label="Move to rack"
            title="Move to rack"
          >
            {actions.racks.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          <ToolbarSep />
        </>
      )}
      <button
        style={{ width: 'auto', padding: '0 8px', fontSize: 11 }}
        title="Take out of the rack. It stays under Unplaced gear."
        onClick={actions.unmount}
      >
        Unmount
      </button>
      <button title="Delete device" aria-label="Delete device" onClick={actions.remove}>
        <NexIcon name="trash" />
      </button>
    </SelectionToolbar>
  );
}

/** Inline cable editing: swatches, label, length (ft), delete. */
export function RackCableControls({
  anchor,
  vw,
  vh,
  cable,
  actions,
}: {
  anchor: { x: number; y: number; width: number; height: number };
  vw: number;
  vh: number;
  cable: RackCable;
  actions: RackCableActions;
}) {
  const [size, setSize] = useState({ width: 320, height: 36 });
  const [lenInvalid, setLenInvalid] = useState(false);
  // cardAbove=true → prefer BELOW the curve (the spec's slot for cables).
  const pos = placeToolbar(anchor, size, { width: vw, height: vh }, true);

  const commitLength = (raw: string, el: HTMLInputElement) => {
    const v = raw.trim();
    if (v === '') {
      setLenInvalid(false);
      actions.setLength(null);
      return;
    }
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) {
      setLenInvalid(true); // sev-error border; value not committed
      return;
    }
    setLenInvalid(false);
    actions.setLength(Math.round(n));
    el.value = String(Math.round(n));
  };

  return (
    <SelectionToolbar
      left={pos.left}
      top={pos.top}
      label="Cable actions"
      barRef={(el) => {
        if (
          el &&
          (Math.abs(el.offsetWidth - size.width) > 1 ||
            Math.abs(el.offsetHeight - size.height) > 1)
        ) {
          setSize({ width: el.offsetWidth, height: el.offsetHeight });
        }
      }}
    >
      {actions.colors.map((color) => (
        <button
          key={color}
          title={`Cable color: ${cableColorName(color)}`}
          aria-label={`Cable color: ${cableColorName(color)}`}
          aria-pressed={color === cable.color}
          onClick={() => actions.setColor(color)}
          style={{
            width: 18,
            height: 18,
            borderRadius: 4,
            background: color,
            outline: color === cable.color ? '2px solid var(--accent)' : undefined,
            outlineOffset: 1,
          }}
        />
      ))}
      <ToolbarSep />
      <input
        aria-label="Cable label"
        placeholder="label"
        defaultValue={cable.label ?? ''}
        style={{ width: 88 }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            // Revert the FIELD only — the cable stays selected.
            e.stopPropagation();
            e.currentTarget.value = cable.label ?? '';
            e.currentTarget.blur();
          }
        }}
        onBlur={(e) => {
          const v = e.currentTarget.value.trim();
          if (v !== (cable.label ?? '')) actions.setLabel(v);
        }}
      />
      <input
        aria-label="Cable length in feet"
        placeholder="ft"
        defaultValue={cable.lengthFt != null ? String(cable.lengthFt) : ''}
        className={lenInvalid ? toolbarStyles.invalid : undefined}
        style={{ width: 44 }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            e.stopPropagation();
            e.currentTarget.value = cable.lengthFt != null ? String(cable.lengthFt) : '';
            setLenInvalid(false);
            e.currentTarget.blur();
          }
        }}
        onBlur={(e) => commitLength(e.currentTarget.value, e.currentTarget)}
      />
      <select aria-label="Kind of cable" title="What the cable is. By its ends, unless you say so." value={cable.kind ?? ''} onChange={(e) => actions.setKind(e.target.value)} style={{ maxWidth: 128 }}>
        <option value="">{`By its ends: ${actions.byEnds}`}</option>
        {cable.kind && familyOf(cable.kind) === 'unknown' && <option value={cable.kind}>{cable.kind}</option>}
        {CABLE_KINDS.map((k) => <option key={k} value={k}>{kindName(k)}</option>)}
      </select>
      {actions.hasWays && (
        <button onClick={actions.putRight} title={actions.notes[0]?.text ?? 'What can go in between these two ports'} style={{ width: 'auto', padding: '0 8px', fontSize: 11 }}>
          {actions.notes.some((n) => n.fixable) ? 'Put right…' : 'Other ways…'}
        </button>
      )}
      <ToolbarSep />
      <button title="Delete cable" aria-label="Delete cable" onClick={actions.remove}>
        <NexIcon name="trash" />
      </button>
    </SelectionToolbar>
  );
}
