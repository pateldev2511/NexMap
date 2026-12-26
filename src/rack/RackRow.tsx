/**
 * Multi-rack ROW view (schema v3). Renders every rack side by side in ONE interactive SVG
 * so cross-rack cables can be drawn between cabinets. Each rack shows BOTH faces as two
 * adjacent columns (Front | Rear) so nothing on the back is hidden. This is the overview:
 * devices are labeled blocks (not port-level detail — that lives in the focused editor).
 * Click a rack/device to focus + select it; reorder cabinets with the ◀ ▶ chevrons.
 * Per-rack U + power/weight budget is shown inline.
 *
 * Input (M4d): all pointer work runs on the shared gesture machine — the same
 * skeleton as the flat canvas and the focused rack editor. Gestures here:
 *   'pan'     — press on background/face; below threshold = click (drill into
 *               the rack); past it = pan. Middle/right always pan.
 *   'moveDev' — press on a device; below threshold = select (+focus); past it
 *               = cross-rack drag with a live drop preview (green = the span
 *               is free at the hovered U, red = it will fall back to the
 *               nearest free U / be rejected). Commit calls onMoveDeviceToRack.
 * Machine coords are CLIENT px (like RackCanvas). Capture lives on the
 * container, so native clicks retarget there — face/device clicks are routed
 * through machine click effects, NOT DOM onClick.
 *
 * Perf (M4f): pan/zoom only changes the CSS transform on the <svg>; the whole
 * scene (shell/device innerHTML art, cables, budgets) lives in the memoized
 * RowScene below, whose props are all identity-stable across viewport frames.
 * rowScene.perf.test.tsx pins this: wheel-panning must not call the art
 * generators again.
 */
import { useRef, useState, useEffect, useMemo, useCallback, useDeferredValue, memo } from 'react';
import type { Device, DeviceType, Rack, RackCable } from '@/model/types';
import { panelKindFor, type PanelKind } from './panelKind';
import { reveal as revealBox, fit, ROW_MIN_SCALE, panBy, zoomAt, zoomTo, type Viewport, IDENTITY } from './viewport';
import {
  initialLodTier,
  lodTier,
  showsFaceplates,
  portsHittable,
  showsPorts,
  type LodTier,
} from './lod';
import { normalizeWheel, resolveWheel } from '@/input/wheel';
import { useGestureLayer } from '@/input/useGestureLayer';
import { followSafariPinch } from '@/input/safariPinch';
import { getConnectMode, getWheelAction } from '@/lib/prefs';
import { getZoomOptions } from '@/lib/settings';
import {
  reduce,
  IDLE,
  ownsPointer,
  type MachineState,
  type MachineEvent,
  type Effect as MachineEffect,
  type PointerKind,
} from '@/input/machine';
import { markGestureComplete } from '@/input/quiet';
import { RackCableControls, type RackCableActions, type RackGestureApi } from './RackCanvas';
import { consumeRackWheelHint, RACK_WHEEL_HINT_EVENT } from './wheelHint';
import {
  cabinetSize,
  bayOrigin,
  deviceRect,
  uAtY,
  uLabelCenterY,
  uToY,
  U_PX,
  BAY_W,
  AREA_TOP,
  FLOOR_H,
  rowLayout,
  signsHeight,
  type RackSpan,
  type RowLayout,
} from './rackLayout';
import { areaKey, groupRuns, rackAreas, runsOut, type AreaIndex, type RackArea } from './areas';
import { exitPath, ROOM, roomParts, sleevePart, throughAt, throughPath, throughRing, type ExitSide } from './roomArt';
import { RowSigns, type RoomSignActions, type SignOf } from './RowSigns';
import { devicesInMarquee, normalizeRect, type Box } from './marquee';
import { isFullDepth, slotOf, type Slot } from './rackModel';
import { rackBudget, occupiedUnits } from './rackBudget';
import { deviceFaceParts, deviceOppositeFaceParts, devicePortLayout, rackShellParts, RACK_ART_DEFS } from './rackDeviceArt';
import { deviceColorBy, type ColorByMode } from './rackColorBy';
import type { FeedFailure } from './powerCords';
import { cablePath } from './cablePath';
import { cablePlug, cableRun, cableSign, cableViews, SIGNS_UP_TO, type CableView } from './cableLook';
import { hasRearPorts } from './portLayouts';
import { rowPortTargets, rowDeviceBoxes, groupPortsByDevice } from './rowPorts';
import { portCenter, type PortTarget } from './portHit';
import { portKey } from './portSnap';
import { landingRect, moveLanding, type AimAt, type Landing } from './placing';
import { useCabling, type CableGrip, type CablingHost } from './useCabling';
import { isBracket, isOnWall, isShutBehind } from './wall';
import { bracketParts, bracketView, hangsBelow } from './bracketArt';
import styles from './RackDesigner.module.css';

export interface RackRowProps extends RoomSignActions {
  racks: Rack[];
  /** Every rack by area, shown or not. Absent: no areas. */
  index?: AreaIndex;
  /** The areas to draw (the one looked at alone, or all). */
  areas?: readonly RackArea[];
  /** Show another area: from a cable's sign, or one area's own button. */
  onShowArea?: (area: RackArea, alone: boolean) => void;
  alone?: boolean;
  /** Racks let go over a room: in this place of it, before another rack or at the end. */
  onPlaceRacks?: (rackIds: readonly string[], placeId: string | null, beforeRackId?: string) => void;
  onMoveArea?: (areaId: string, dir: -1 | 1) => void;
  /** Racks let go where a new room starts. */
  onNewArea?: (rackIds: readonly string[]) => void;
  /** Racks a box was drawn round; `add` keeps the ones picked before. */
  onPickBox?: (rackIds: string[], add: boolean) => void;
  /** Library gear let go in a room without racks. */
  onPlaceInRoom?: (areaId: string) => void;
  /** Right-click where there is no rack and no room. */
  onRowMenu?: (x: number, y: number) => void;
  /** A room to bring into view, each time `tick` changes. */
  revealRoom?: { key: string; tick: number } | null;
  devices: Device[];
  cables: RackCable[];
  /** How each cable is drawn. Absent: by its kind, all of them shown. */
  cableViews?: ReadonlyMap<string, CableView>;
  /**
   * Port cabling (W6b). Absent → disabled entirely and a press on a jack falls
   * through to device-move, which is what keeps the row view usable in contexts
   * that do not own the cable model (tests, exports).
   */
  cabling?: CablingHost;
  /** Set while library gear is being placed: where would it land if aimed here? */
  aimAt?: AimAt | null;
  onPlace?: (l: Landing) => void;
  /** A device to bring into view, each time `tick` changes. */
  reveal?: { id: string; tick: number } | null;
  selectedCableId?: string | null;
  onSelectCable?: (id: string | null) => void;
  /** Inline editing for the selected cable. */
  cableActions?: RackCableActions;
  activeRackId?: string;
  selectedId: string | null;
  selectedIds?: Set<string>;
  searchHits: Set<string>;
  showRear: boolean;
  colorBy: ColorByMode;
  /** The simulated feed failure a 'fail-a'/'fail-b' color mode tints by. */
  failure?: FeedFailure | null;
  onFocusRack: (rackId: string) => void;
  onSelect: (deviceId: string | null, additive?: boolean) => void;
  onReorder: (rackId: string, dir: -1 | 1) => void;
  /** Cross-rack pointer drag lands here; wantedU is the hovered U (bottom of the span). */
  onMoveDeviceToRack?: (deviceId: string, rackId: string, wantedU?: number) => void;
  /** Filled while mounted so Escape / undo routing can cancel an in-flight drag. */
  gestureApi?: React.MutableRefObject<RackGestureApi | null>;
}

/** Gap between the front and rear columns of the SAME rack (tighter than between racks). */
const FACE_GAP = 22;

type PanData = { tx: number; ty: number; faceRackId: string | null; button: number; pick: 'toggle' | 'range' | null };
/** A box round racks, in the row's own pixels. */
type BoxData = { faceRackId: string | null; x: number; y: number; add: boolean };
/** `grab`: which U of the device was grabbed, so tall gear doesn't jump to the pointer. */
type MoveData = { deviceId: string; grab: number; slot: Slot; name: string; fromRackId: string; additive: boolean };
/** Cable in hand (W6b). `second` = this press is the closing tap of click-to-cable. */
type CableData = { grip: CableGrip; deviceId: string | null; second: boolean };
type DropTarget = { rackId: string; colX: number; u: number; ok: boolean; reason: string | null };
type DragState = { deviceId: string; span: number; name: string; target: DropTarget | null };
type Col = { rack: Rack; frontX: number; rearX: number; y: number; size: ReturnType<typeof cabinetSize> };

/** Zoomed right out: a tinted slab with an accent, enough to tell a patch panel from a server. */
const FAR_TINT: Partial<Record<PanelKind, readonly [body: string, accent: string]>> = {
  switch: ['#5a6775', '#22c55e'],
  patch: ['#9aa6b3', '#475569'],
  firewall: ['#8f1d2a', '#f97316'],
  appliance: ['#2f3a48', '#3b82f6'],
  server: ['#2a323c', '#38bdf8'],
  ups: ['#20262e', '#ef4444'],
};
function FarBlock({ p, type, id }: { p: { x: number; y: number; w: number; h: number }; type: DeviceType; id?: string }) {
  const [body, accent] = FAR_TINT[panelKindFor(type)] ?? ['#262e38', '#64748b'];
  return (
    <g pointerEvents="none" data-far-block={id}>
      <rect x={p.x} y={p.y} width={p.w} height={p.h} rx={2} fill={body} stroke="#0a0e12" strokeWidth={1.5} />
      <rect x={p.x} y={p.y} width={p.w} height={p.h * 0.28} rx={2} fill="#fff" fillOpacity={0.1} />
      <rect x={p.x + 10} y={p.y + p.h / 2 - 3} width={64} height={6} rx={2} fill={accent} />
      <rect x={p.x + p.w * 0.24} y={p.y + p.h * 0.28} width={p.w * 0.6} height={p.h * 0.44} rx={2} fill="#05070a" fillOpacity={0.5} />
    </g>
  );
}

/**
 * Everything INSIDE the row svg except the drop preview. Memoized (M4f): all
 * props hold identity across pan/zoom frames (cols/devices/cables are
 * rev-memoized upstream, callbacks are stable), so viewport changes re-render
 * only the transform wrapper — not N racks × M devices of innerHTML art.
 */
const RowScene = memo(function RowScene({
  layout, index, span, cols, devices, cables, views, activeRackId, selectedId, selectedIds, searchHits, showRear, colorBy, failure,
  dragRackId, dimmedId, tier, portsByDevice, onDevDown, onReorder,
  selectedCableId, hiddenCableId, onCableDown,
}: {
  selectedCableId: string | null;
  /** The cable currently in the user's hand; the live overlay draws it instead. */
  hiddenCableId: string | null;
  onCableDown: (e: React.PointerEvent, id: string) => void;
  layout: RowLayout;
  index: AreaIndex;
  span: RackSpan;
  cols: Col[];
  devices: Device[];
  cables: RackCable[];
  views: ReadonlyMap<string, CableView>;
  activeRackId?: string;
  selectedId: string | null;
  selectedIds?: Set<string>;
  /**
   * Visible ports, grouped by device. Passed in rather than recomputed here so the
   * drawn jacks and RackRow's hit targets are provably the same geometry.
   */
  portsByDevice: Map<string, PortTarget[]>;
  /**
   * Zoom tier (W6). A plain STRING, derived by RackRow from the viewport scale.
   * Passing the raw scale would break this memo and re-render the whole scene on
   * every zoom frame — the exact hot path rowScene.perf.test.tsx pins. Because the
   * tier only changes at a hysteresis boundary, zooming within a tier is free.
   */
  tier: LodTier;
  searchHits: Set<string>;
  showRear: boolean;
  colorBy: ColorByMode;
  failure?: FeedFailure | null;
  /** Highlighted drop-target rack during a cross-rack device drag. */
  dragRackId: string | null;
  /** Device being dragged over another rack (rendered faded at its old slot). */
  dimmedId: string | null;
  onDevDown: (e: React.PointerEvent, d: Device, rack: Rack) => void;
  onReorder: (rackId: string, dir: -1 | 1) => void;
}) {
  if (import.meta.env.MODE === 'test') {
    (globalThis as { __rowSceneRenders?: number }).__rowSceneRenders =
      ((globalThis as { __rowSceneRenders?: number }).__rowSceneRenders ?? 0) + 1;
  }
  // Picking a device changes neither the art nor the cables, and those are nearly all of the
  // work in a full rack, so both are kept from one pick to the next.
  const art = useMemo(() => {
    const drawn = new Map<string, string>();
    return (key: string, draw: () => string[]) => {
      let html = drawn.get(key);
      if (html === undefined) drawn.set(key, (html = draw().join('')));
      return html;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new layout or a changed device needs new art
  }, [cols, devices]);
  const jacks = useMemo(() => {
    const drawn = new Map<string, React.ReactNode>();
    return (d: Device, panel: { x: number; w: number }) => {
      if (!drawn.has(d.id))
        drawn.set(d.id, (portsByDevice.get(d.id) ?? []).filter((pr) => pr.x >= panel.x - 1 && pr.x <= panel.x + panel.w).map((pr) => (
          <rect
            key={`jack-${d.id}-${pr.ifaceId}`}
            data-port={`${d.id}:${pr.ifaceId}`}
            x={pr.x}
            y={pr.y}
            width={pr.w}
            height={pr.h}
            rx={1}
            fill="none"
            stroke="#f8fafc"
            strokeOpacity={0.28}
            strokeWidth={0.6}
            pointerEvents="none"
          />
        )));
      return drawn.get(d.id);
    };
  }, [portsByDevice]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- all that drawCables reads
  const cableLayer = useMemo(() => drawCables(), [layout, index, cols, devices, cables, views, showRear, tier, portsByDevice, selectedCableId, hiddenCableId, onCableDown]);

  function drawCables() {
    // `${deviceId}:${ifaceId}` → visible port/NIC center, for cable routing. Rear devices are
    // only cabled when the rear face is shown.
    const portCenter = new Map<string, { x: number; y: number }>();
    const deviceCenter = new Map<string, { x: number; y: number }>();
    const rackOf = new Map(devices.map((d) => [d.id, d.rackId]));
    const shown = new Map(cols.map((c) => [c.rack.id, c]));
    const zoneOf = new Map(layout.zones.map((z) => [z.area.id, z]));
    for (const ports of portsByDevice.values()) for (const p of ports) portCenter.set(`${p.deviceId}:${p.ifaceId}`, { x: p.x + p.w / 2, y: p.y + p.h / 2 });
    for (const c of cols) {
      for (const d of devices) {
        if (d.rackId !== c.rack.id || d.ru == null) continue;
        const slot = slotOf(d);
        const isRear = slot.side === 'rear';
        if (isRear && !showRear) continue;
        const origin = bayOrigin(isRear ? c.rearX : c.frontX, c.y);
        const r = deviceRect(c.rack, d);
        const panel = { x: origin.x + r.x, y: origin.y + r.y, w: r.w, h: r.h };
        deviceCenter.set(d.id, { x: panel.x + panel.w / 2, y: panel.y + panel.h / 2 });
        // A strip in the side channel can't be cabled here, and its cords still end at its outlets.
        if (slot.mount === 'rail') for (const j of devicePortLayout(d, panel)) portCenter.set(`${d.id}:${j.ifaceId}`, { x: j.x + j.w / 2, y: j.y + j.h / 2 });
      }
    }

    /** The end of a cable to another area: from its port out of the room, if its rack is shown. */
    const exitOf = (end: RackCable['aEnd'], far: RackCable['bEnd'], lane: number): { d: string; at: { x: number; y: number }; side: ExitSide; wallX: number } | null => {
      const at = portCenter.get(`${end.deviceId}:${end.ifaceId}`) ?? deviceCenter.get(end.deviceId);
      const col = shown.get(rackOf.get(end.deviceId) ?? '');
      const [home, away] = [index.areaOf(rackOf.get(end.deviceId)), index.areaOf(rackOf.get(far.deviceId))];
      const zone = home && zoneOf.get(home.id);
      if (!at || !col || !zone || !home || !away) return null;
      const side = index.areas.indexOf(away) < index.areas.indexOf(home) ? 'left' : 'right';
      const wallX = side === 'left' ? zone.x : zone.x + zone.w;
      const rear = col.rearX !== col.frontX && at.x >= col.rearX;
      return { d: exitPath(at, { offsetX: rear ? col.rearX : col.frontX, size: col.size }, side, wallX, lane), at, side, wallX };
    };
    /** Whether this end is on the back of a rack in view, while the backs are not shown. */
    const byId = showRear ? null : new Map(devices.map((d) => [d.id, d]));
    const isBehind = (end: RackCable['aEnd']): boolean => {
      const d = byId?.get(end.deviceId);
      if (!d || d.ru == null || !shown.has(d.rackId ?? '')) return false;
      if (slotOf(d).side === 'rear') return true;
      return hasRearPorts(d) && !!d.interfaces?.some((i) => i.id === end.ifaceId && i.side === 'rear');
    };
    const sleeves = new Map<string, string>();
    return (
      <>
        {/* cables — intra-rack bow, cross-rack arc up and over the gap */}
        {cables.map((c, idx) => {
          if (c.id === hiddenCableId) return null;
          if (index.apart(rackOf.get(c.aEnd.deviceId), rackOf.get(c.bEnd.deviceId))) {
            const ends = [exitOf(c.aEnd, c.bEnd, idx), exitOf(c.bEnd, c.aEnd, idx)].filter((x) => x !== null);
            for (const e of ends) sleeves.set(`${e.side}${e.wallX}`, sleevePart(e.side, e.wallX, ROOM));
            return ends.length ? renderCable(c, ends.map((e) => e.d).join(' '), ends.map((e) => e.at)) : null;
          }
          const [behindA, behindB] = [isBehind(c.aEnd), isBehind(c.bEnd)];
          const pa = behindA ? undefined : portCenter.get(`${c.aEnd.deviceId}:${c.aEnd.ifaceId}`) ?? deviceCenter.get(c.aEnd.deviceId);
          const pb = behindB ? undefined : portCenter.get(`${c.bEnd.deviceId}:${c.bEnd.ifaceId}`) ?? deviceCenter.get(c.bEnd.deviceId);
          if ((pa && behindB) || (pb && behindA)) {
            const at = (pa ?? pb)!;
            const col = shown.get(rackOf.get((pa ? c.aEnd : c.bEnd).deviceId) ?? '')!;
            const cabinet = { offsetX: col.frontX, size: col.size };
            return renderCable(c, throughPath(at, cabinet), [at], undefined, throughAt(at, cabinet));
          }
          if (!pa || !pb) return null;
          const crossRack = rackOf.get(c.aEnd.deviceId) !== rackOf.get(c.bEnd.deviceId);
          const path = cablePath(pa, pb, idx, crossRack);
          return renderCable(c, path.d, [pa, pb], path.control);
        })}
        <g pointerEvents="none" dangerouslySetInnerHTML={{ __html: [...sleeves.values()].join('') }} />
      </>
    );
  }

  const renderFace = (col: Col, originX: number, face: 'front' | 'rear') => {
    const { rack, y: top } = col;
    const origin = bayOrigin(originX, top);
    const bayH = rack.ruHeight * U_PX;
    const size = cabinetSize(rack);
    return (
      // Whole face is a click target → drill into the focused editor, routed
      // through the machine's click effect (capture retargets native clicks).
      <g
        key={`${rack.id}-${face}`}
        data-rack-face={`${rack.id}-${face}`}
        style={{ cursor: 'pointer' }}
      >
        <g dangerouslySetInnerHTML={{
          __html: isBracket(rack)
            ? bracketParts({ rack, devices, x: originX, y: top, below: layout.height - top - size.height, active: rack.id === activeRackId, plain: !showsFaceplates(tier) }).join('')
            : rackShellParts({
            rackName: rack.name,
            ruHeight: rack.ruHeight,
            face,
            x: originX,
            y: top,
            width: size.width,
            height: size.height,
            bayX: origin.x,
            bayY: origin.y,
            bayW: BAY_W,
            bayH,
            active: rack.id === activeRackId,
            title: false, // its sign above it, which is readable at any zoom
          }).join(''),
        }} />
        <text x={originX + size.width - 6} y={top - 7} textAnchor="end" fontSize={14} fontFamily="var(--font-ui)" fill="var(--chrome-fg-muted)">
          {isBracket(rack) ? bracketView(rack, face) : face === 'front' ? 'Front' : 'Rear'}
        </text>
        {dragRackId === rack.id && (
          <rect
            x={originX + 5}
            y={top + 5}
            width={size.width - 10}
            height={size.height - 10}
            rx={8}
            fill="color-mix(in srgb, var(--accent) 10%, transparent)"
            stroke="var(--accent)"
            strokeDasharray="7 4"
            strokeWidth={2}
            pointerEvents="none"
          />
        )}
        {/* U ticks (every 5) */}
        {!isBracket(rack) && Array.from({ length: rack.ruHeight }, (_, k) => k + 1).filter((u) => u % 5 === 0 || u === 1).map((u) => (
          <text key={u} x={origin.x - 23} y={origin.y + uLabelCenterY(rack, u) + 3} textAnchor="end" fontSize={8} fontFamily="var(--font-mono)" fill="var(--chrome-fg-muted)">{u}</text>
        ))}
        {/* occupancy heatmap — a per-U track on the left edge: filled = used, faint = free */}
        {(() => {
          const occ = occupiedUnits(rack, devices, face);
          return Array.from({ length: rack.ruHeight }, (_, k) => k + 1).map((u) => (
            <rect
              key={`heat-${u}`}
              x={origin.x - 10.5}
              y={origin.y + uLabelCenterY(rack, u) - U_PX / 2 + 0.5}
              width={2.5}
              height={U_PX - 1}
              fill={occ.has(u) ? '#22c55e' : '#475569'}
              fillOpacity={occ.has(u) ? 0.6 : 0.22}
            />
          ));
        })()}
        {/* Opposite-face context: when both faces are visible, only full-depth gear spans
            into the other aisle; when rear is hidden, rear-mounted gear is hinted on front. */}
        {devices
          .filter((d) => {
            if (d.rackId !== rack.id || d.ru == null || slotOf(d).side === face || slotOf(d).mount === 'rail') return false;
            if (!showRear) return face === 'front';
            return isFullDepth(d.type) || hasRearPorts(d);
          })
          .map((d) => {
            const r = deviceRect(rack, d);
            const panel = { x: origin.x + r.x, y: origin.y + r.y, w: r.w, h: r.h };
            if (!showsFaceplates(tier)) return <FarBlock key={`opposite-${d.id}`} p={panel} type={d.type} />;
            if (hasRearPorts(d) && showRear) {
              return (
                <g key={`opposite-${d.id}`} data-dev-back={d.id} onPointerDown={(e) => onDevDown(e, d, rack)} style={{ cursor: 'grab' }}>
                  <g pointerEvents="none" dangerouslySetInnerHTML={{ __html: art(`${d.id}-back`, () => deviceOppositeFaceParts(d, panel, face)) }} />
                  <rect x={panel.x} y={panel.y} width={panel.w} height={panel.h} fill="transparent" />
                </g>
              );
            }
            return <g key={`opposite-${d.id}`} pointerEvents="none" dangerouslySetInnerHTML={{ __html: art(`${d.id}-back`, () => deviceOppositeFaceParts(d, panel, face)) }} />;
          })}
        {/* devices on this face — realistic shared art + select/search overlay */}
        {devices.filter((d) => d.rackId === rack.id && d.ru != null && slotOf(d).side === face).map((d) => {
          const r = deviceRect(rack, d);
          const panel = { x: origin.x + r.x, y: origin.y + r.y, w: r.w, h: r.h };
          const sel = d.id === selectedId || (selectedIds?.has(d.id) ?? false);
          const anySel = selectedId != null || (selectedIds?.size ?? 0) > 0;
          // `dimmedId` is the drag ghost and must win; focus dimming is the weaker,
          // wider demotion applied to everything the selection isn't.
          const focusDim = anySel && !sel;
          const hit = searchHits.has(d.id);
          return (
            <g
              key={d.id}
              data-dev-id={d.id}
              onPointerDown={(e) => onDevDown(e, d, rack)}
              style={{ cursor: 'grab' }}
              opacity={dimmedId === d.id ? 0.35 : focusDim ? 0.42 : 1}
            >
              {showsFaceplates(tier) ? (
                <g dangerouslySetInnerHTML={{ __html: art(d.id, () => deviceFaceParts(d, panel, 'front')) }} />
              ) : (
                /* Far tier: at this zoom faceplate detail is sub-pixel, and skipping it is
                   what makes a 20-rack row cheap to draw. */
                <FarBlock p={panel} type={d.type} id={d.id} />
              )}
              {/* Near tier only: individual jacks. Below this a jack is ~2px, so
                  drawing it would imply an aim you cannot actually achieve (E20). */}
              {showsPorts(tier) && jacks(d, panel)}
              {colorBy !== 'gear' && (() => {
                const tint = deviceColorBy(d, colorBy, failure);
                return tint ? <rect x={panel.x} y={panel.y} width={panel.w} height={panel.h} rx={3} fill={tint} fillOpacity={0.6} pointerEvents="none" /> : null;
              })()}
              <rect x={panel.x} y={panel.y} width={panel.w} height={panel.h} fill="transparent" />
              {(sel || hit) && (
                <rect x={panel.x} y={panel.y} width={panel.w} height={panel.h} rx={3} fill="none"
                  stroke={sel ? 'var(--accent)' : '#f59e0b'} strokeWidth={2} pointerEvents="none" />
              )}
            </g>
          );
        })}
      </g>
    );
  };

  return (
    <>
      <g pointerEvents="none" dangerouslySetInnerHTML={{ __html: roomParts(layout, ROOM, 'var(--canvas-bg)', span) }} />
      {cols.map((c) => {
        const b = rackBudget(c.rack, devices);
        const mates = index.areaOf(c.rack.id)?.racks ?? cols.map((x) => x.rack);
        const i = mates.indexOf(c.rack);
        // On the floor there is the floor line to clear; under a wall rack there is wall.
        const under = c.y + c.size.height + (isBracket(c.rack) ? Math.min(hangsBelow(c.rack, devices), layout.height - c.y - c.size.height - 24) : isOnWall(c.rack) ? 0 : FLOOR_H + 4);
        const groupRight = c.rearX + c.size.width;
        return (
          <g key={c.rack.id}>
            {renderFace(c, c.frontX, 'front')}
            {c.rearX !== c.frontX && renderFace(c, c.rearX, 'rear')}
            {/* reorder chevrons over the rack group — real buttons: keyboard
                reachable (Enter/Space), 24px hit target, not just a 13px glyph */}
            {i > 0 && (
              <g
                role="button"
                tabIndex={0}
                aria-label={`Move ${c.rack.name} left`}
                style={{ cursor: 'pointer' }}
                onClick={() => onReorder(c.rack.id, -1)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onReorder(c.rack.id, -1); }
                }}
              >
                <rect x={c.frontX} y={under + 2} width={24} height={20} fill="transparent" />
                <text x={c.frontX + 10} y={under + 14} fontSize={13} fill="var(--accent)">◀</text>
              </g>
            )}
            {i < mates.length - 1 && (
              <g
                role="button"
                tabIndex={0}
                aria-label={`Move ${c.rack.name} right`}
                style={{ cursor: 'pointer' }}
                onClick={() => onReorder(c.rack.id, 1)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onReorder(c.rack.id, 1); }
                }}
              >
                <rect x={groupRight - 24} y={under + 2} width={24} height={20} fill="transparent" />
                <text x={groupRight - 16} y={under + 14} fontSize={13} fill="var(--accent)">▶</text>
              </g>
            )}
            {/* whole-rack budget under the front column */}
            <text x={bayOrigin(c.frontX).x} y={under + 15} fontSize={10} fontFamily="var(--font-mono)" fill={b.overWatts || b.overWeight || b.overDepth ? '#dc2626' : 'var(--chrome-fg-muted)'}>
              {b.usedU}/{c.rack.ruHeight}U · {b.freeU} free{b.maxWatts != null ? ` · ${b.watts}/${b.maxWatts}W` : b.watts ? ` · ${b.watts}W` : ''}{b.maxWeightKg != null ? ` · ${b.weightKg}/${b.maxWeightKg}kg` : ''}
            </text>
          </g>
        );
      })}

      {cableLayer}
    </>
  );

  function renderCable(c: RackCable, d: string, plugs: { x: number; y: number }[], sign?: { x: number; y: number }, through?: { x: number; y: number }) {
    const sel = c.id === selectedCableId;
    const v = views.get(c.id);
    if (!v || (v.hide && !sel)) return null;
    const near = showsFaceplates(tier);
    return (
      <g
        key={c.id}
        data-cable-id={c.id}
        data-cable-family={v.family}
        style={{ cursor: 'pointer' }}
        opacity={selectedCableId && !sel ? 0.3 : v.dim && !sel ? 0.2 : 1}
        onPointerDown={(e) => onCableDown(e, c.id)}
      >
        <title>{v.title}{through ? '\nGoes through to the back' : ''}</title>
        <path d={d} fill="none" stroke="transparent" strokeWidth={10} pointerEvents="stroke" />
        <g
          pointerEvents="none"
          dangerouslySetInnerHTML={{
            __html:
              cableRun(d, v, { wider: sel ? 1.4 : 0, plain: !near }) +
              (near ? plugs.map((q) => cablePlug(q.x, q.y, v, sel ? 1.2 : 1)).join('') : '') +
              (sign && near && (cables.length <= SIGNS_UP_TO || sel) ? cableSign(sign.x, sign.y, v) : '') +
              (through ? throughRing(through, v.color) : ''),
          }}
        />
      </g>
    );
  }
});

const NO_AREAS: readonly RackArea[] = [];
/** A room this wide (screen px) shows its name and its buttons. */
const ROOM_SEEN = 108;
/** One that is in view with this much of it is left where it is, with all the others round it. */
const ROOM_ENOUGH = 60;
/** A very long row is not made to fit: its names could not be read. Zooming out goes further. */
const FIT_MIN = 0.06;

export function RackRow({
  racks, index: given, areas = NO_AREAS, onShowArea, alone = false, onPlaceRacks, onMoveArea, onNewArea, onPickBox, onPlaceInRoom, onRowMenu, revealRoom, devices, cables, cableViews: givenViews, activeRackId, selectedId, selectedIds, searchHits, showRear, colorBy, failure,
  onRoom, onAddRack, onMenu, renaming, onRenaming, onRename, picked, onPick, roomKey,
  onFocusRack, onSelect, onReorder, onMoveDeviceToRack, cabling: host, gestureApi,
  selectedCableId = null, onSelectCable, cableActions, aimAt, onPlace, reveal,
}: RackRowProps) {
  const views = useMemo(() => givenViews ?? cableViews(cables, devices), [givenViews, cables, devices]);
  const [dragRackId, setDragRackId] = useState<string | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  dragRef.current = drag;

  // Front (and optionally rear) column per rack, laid out left-to-right.
  // Memoized so the RowScene's props hold identity across viewport frames.
  const index = useMemo(() => given ?? rackAreas(racks, []), [given, racks]);
  const { layout, cols, span } = useMemo(() => {
    // A cabinet fixed to a wall has no rear to look at, unless something is mounted there.
    const behind = new Set(devices.filter((d) => d.ru != null && slotOf(d).side === 'rear').map((d) => d.rackId));
    const rear = (r: Rack) => showRear && (!isShutBehind(r) || behind.has(r.id));
    const span: RackSpan = (r, w) => (rear(r) ? w * 2 + FACE_GAP : w);
    const row = rowLayout(racks, areas, span);
    const cs: Col[] = row.placements.map(({ rack, offsetX, y, size }) => ({
      rack, frontX: offsetX, rearX: rear(rack) ? offsetX + size.width + FACE_GAP : offsetX, y, size,
    }));
    return { layout: row, cols: cs, span };
  }, [racks, areas, devices, showRear]);
  const { width, height } = layout;
  /** How many rows of cable signs the tallest area sign has. */
  const signRows = useMemo(
    () =>
      Math.max(0, ...areas.map((a) => {
        const runs = groupRuns(index, a, runsOut(index, new Set(a.racks.map((r) => r.id)), devices, cables));
        const left = runs.filter((g) => g.side === 'left').length;
        return Math.max(left, runs.length - left);
      })),
    [areas, index, devices, cables],
  );
  const svgH = height + FLOOR_H + 26 + (layout.zones.some((z) => z.rows.length > 0) ? 40 : 0);

  // ── Pan / zoom viewport ─────────────────────────────────────────────────────
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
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

  /**
   * Zoom tier, sticky across renders so the hysteresis has somewhere to live (W6/E19).
   *
   * Derived during render rather than via state + effect: `lodTier` is idempotent
   * (proved in lod.test.ts), so recomputing from the previous tier and an unchanged
   * scale always yields that same tier. That makes this safe under React's
   * double-invoked render and avoids the extra render pass an effect would cost.
   */
  const tierRef = useRef<LodTier>(initialLodTier(IDENTITY.scale));
  const tier = lodTier(vp.scale, tierRef.current);
  tierRef.current = tier;
  // Drawing a new tier mounts thousands of nodes; let that yield to the zoom in progress.
  const sceneTier = useDeferredValue(tier);

  /**
   * Every visible port, in row-SVG space. ONE array feeds both the drawn jacks
   * (via RowScene) and hit-testing (below) — drawing from one computation and
   * hit-testing from another is the desync that puts a cable on the wrong port.
   */
  const portTargets = useMemo(
    () => rowPortTargets(cols, devices, showRear),
    [cols, devices, showRear],
  );
  // Read through refs inside the STABLE onDevDown: closing over these directly
  // would churn its identity on every zoom tier change and defeat RowScene's memo.
  const portsByDevice = useMemo(() => groupPortsByDevice(portTargets), [portTargets]);
  const boxes = useMemo(
    () => rowDeviceBoxes(cols, devices, showRear),
    [cols, devices, showRear],
  );
  const cabling = useCabling({ ports: portTargets, boxes, devices, cables, scaleRef: vpRef, host });
  // Drawn left and right of the racks, and above them: walls, and the ceiling of each area.
  const edge = areas.length > 0 ? { side: 8, top: AREA_TOP } : { side: 44, top: 44 };
  const rect = () => containerRef.current?.getBoundingClientRect();

  /** The user has panned or zoomed: resizes must not take that view away. ⊡ re-arms it. */
  const userAdjusted = useRef(false);
  function fitNow() {
    userAdjusted.current = false;
    const r = rect();
    if (!r) return;
    const head = areas.length > 0 ? signsHeight(signRows) : 14;
    const pad = r.width < 500 ? 10 : 24;
    const v = fit(width + edge.side * 2, svgH + edge.top, r.width, r.height - head, pad, r.width < 500 ? 0.1 : FIT_MIN);
    // A row that is too long even at the smallest scale starts at its first rack, not in its middle.
    setVp({ scale: v.scale, tx: Math.max(v.tx, pad) + edge.side * v.scale, ty: v.ty + head + edge.top * v.scale });
  }
  /** Bring a room into view, big enough to read and to use its buttons. */
  function showZone(zone: RowLayout['zones'][number]) {
    const r = rect();
    if (!r) return;
    const head = signsHeight(signRows);
    setVp((v) => {
      const wide = zone.w * v.scale;
      const left = zone.x * v.scale + v.tx;
      const seen = Math.min(r.width, left + wide) - Math.max(0, left);
      if (wide >= ROOM_ENOUGH && seen >= Math.min(wide, r.width * 0.6)) return v;
      userAdjusted.current = true;
      // As near as it was, or near enough to press its buttons; the floor stays where it was seen.
      const scale = Math.max(v.scale, ROOM_SEEN / zone.w);
      const tx = zone.w * scale > r.width - 40 ? 20 - zone.x * scale : r.width / 2 - (zone.x + zone.w / 2) * scale;
      const ty = scale === v.scale ? v.ty : head + edge.top * scale + Math.max(0, (r.height - head - (svgH + edge.top) * scale) / 2);
      return { scale, tx, ty };
    });
  }
  // Fit on first mount (content + container measured by then), and whenever the row gets
  // longer or shorter — a rack you just added must not appear off-screen.
  useEffect(() => {
    fitNow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [racks.length, areas.length, alone && areas[0]?.id, showRear]);
  // A room picked from the list, or one that was just made.
  const shownRoom = useRef(revealRoom?.tick);
  useEffect(() => {
    if (!revealRoom || revealRoom.tick === shownRoom.current) return;
    shownRoom.current = revealRoom.tick;
    const zone = layout.zones.find((z) => areaKey(z.area) === revealRoom.key);
    if (zone) showZone(zone);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealRoom, layout]);
  // Find jumped to a device: zoom in far enough to read it, unless it already is in view.
  const revealed = useRef(reveal?.tick);
  useEffect(() => {
    if (!reveal || reveal.tick === revealed.current) return;
    revealed.current = reveal.tick;
    const box = boxes.find((b) => b.id === reveal.id)?.box;
    const r = rect();
    if (!box || !r) return;
    userAdjusted.current = true;
    setVp((v) => revealBox(v, box, r.width, r.height, 0.6));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal]);
  const fitRef = useRef(fitNow);
  fitRef.current = fitNow;
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (!userAdjusted.current) fitRef.current();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Wheel contract (shared with the flat canvas): plain wheel PANS by default
  // per DA-DES-5.1, ctrl/pinch zooms at the cursor; the Settings wheelAction
  // pref flips plain wheel to zoom.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      userAdjusted.current = true;
      // One-time migration hint for returning users: their wheel used to zoom.
      if (consumeRackWheelHint()) window.dispatchEvent(new CustomEvent(RACK_WHEEL_HINT_EVENT));
      const n = normalizeWheel(e);
      const intent = resolveWheel(n, getWheelAction(), getZoomOptions());
      if (intent.kind === 'zoom') {
        const r = el.getBoundingClientRect();
        setVp((v) => zoomAt(v, intent.factor, e.clientX - r.left, e.clientY - r.top, ROW_MIN_SCALE));
      } else {
        setVp((v) => panBy(v, -intent.dx, -intent.dy));
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    const stopPinch = followSafariPinch(el, (factor, x, y) => {
      userAdjusted.current = true;
      const r = el.getBoundingClientRect();
      setVp((v) => zoomAt(v, factor, x - r.left, y - r.top, ROW_MIN_SCALE));
    });
    return () => {
      el.removeEventListener('wheel', onWheel);
      stopPinch();
    };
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

  // ── Gesture machine (M4d) ───────────────────────────────────────────────────
  const machine = useRef<MachineState>(IDLE);
  const dispatchRef = useRef<(e: MachineEvent, mods?: { alt?: boolean; shift?: boolean }) => void>(() => {});
  const suppressMenu = useRef(false);
  const panPrev = useRef({ x: 0, y: 0 });

  /** Client px → SVG user space (the svg carries the pan/zoom CSS transform). */
  const svgPoint = (clientX: number, clientY: number): { x: number; y: number } => {
    const el = svgRef.current;
    if (!el) return { x: 0, y: 0 };
    const r = el.getBoundingClientRect();
    const scale = vpRef.current.scale || 1;
    return { x: (clientX - r.left) / scale, y: (clientY - r.top) / scale };
  };

  /** Which rack column + U is under this client point (null = aisle/background/outside the bay). */
  const hitTarget = (clientX: number, clientY: number): { col: Col; u: number } | null => {
    const p = svgPoint(clientX, clientY);
    for (const c of cols) {
      let colX: number | null = null;
      if (p.x >= c.frontX && p.x <= c.frontX + c.size.width) colX = c.frontX;
      else if (c.rearX !== c.frontX && p.x >= c.rearX && p.x <= c.rearX + c.size.width) colX = c.rearX;
      if (colX == null) continue;
      const origin = bayOrigin(colX, c.y);
      // Outside the bay vertically (rack title, budget line) is NOT a target —
      // clamping here would show a confident preview the user isn't aiming at.
      if (p.y < origin.y || p.y > origin.y + c.rack.ruHeight * U_PX) continue;
      return { col: c, u: uAtY(c.rack, p.y - origin.y) };
    }
    return null;
  };

  /** The room without racks under this point: gear let go there needs a rack first. */
  const vacantAt = (clientX: number, clientY: number): RowLayout['zones'][number] | null => {
    const p = svgPoint(clientX, clientY);
    const zone = layout.zones.find((z) => p.x >= z.x && p.x <= z.x + z.w && p.y >= -AREA_TOP && p.y <= height);
    return zone && zone.area.id !== null && zone.area.racks.length === 0 ? zone : null;
  };
  const [vacant, setVacant] = useState<string | null>(null);
  if (vacant && !aimAt) setVacant(null);
  /** Show where the gear in the hand would go. */
  const aimHere = (clientX: number, clientY: number) => {
    setAimed(aimFrom(clientX, clientY));
    setVacant(onPlaceInRoom ? vacantAt(clientX, clientY)?.area.id ?? null : null);
  };
  /** Let it go there: false where nothing takes it. */
  const placeHere = (clientX: number, clientY: number): boolean => {
    const l = aimFrom(clientX, clientY);
    const room = vacantAt(clientX, clientY)?.area.id;
    if (l) onPlace?.(l);
    else if (room && onPlaceInRoom) onPlaceInRoom(room);
    else return false;
    return true;
  };

  const hitTargetRef = useRef(hitTarget);
  hitTargetRef.current = hitTarget;

  // ── Placing library gear: dragged in, or armed and clicked ─────────────────
  const [aimed, setAimed] = useState<Landing | null>(null);
  const aimAtRef = useRef(aimAt);
  aimAtRef.current = aimAt;
  if (aimed && !aimAt) setAimed(null); // placed, cancelled, or dropped elsewhere
  const aimFrom = (clientX: number, clientY: number): Landing | null => {
    const t = hitTarget(clientX, clientY);
    if (!t || !aimAt) return null;
    const rear = t.col.rearX !== t.col.frontX && svgPoint(clientX, clientY).x >= t.col.rearX;
    return aimAt(t.col.rack.id, rear ? 'rear' : 'front', t.u);
  };
  const renderAimed = () => {
    const empty = vacant && layout.zones.find((z) => z.area.id === vacant);
    if (empty) {
      return <rect data-testid="room-preview" pointerEvents="none" x={empty.x + 6} y={-AREA_TOP + 6} width={empty.w - 12} height={height + AREA_TOP - 12} rx={8}
        fill="#22c55e" fillOpacity={0.16} stroke="#22c55e" strokeWidth={2 / vp.scale} />;
    }
    const col = aimed && cols.find((c) => c.rack.id === aimed.rackId);
    if (!aimed || !col) return null;
    const origin = bayOrigin(aimed.slot.side === 'rear' ? col.rearX : col.frontX, col.y);
    const r = landingRect(col.rack, aimed);
    const color = aimed.ok ? '#22c55e' : '#ef4444';
    const k = 1 / vp.scale; // label stays readable at fit zoom
    const w = aimed.label.length * 7 + 18;
    return (
      <g pointerEvents="none" data-testid="place-preview" data-ok={aimed.ok}>
        <rect x={origin.x + r.x} y={origin.y + r.y} width={r.w} height={r.h} rx={2}
          fill={color} fillOpacity={0.28} stroke={color} strokeWidth={2 * k} />
        <g transform={`translate(${origin.x + r.x} ${origin.y + r.y}) scale(${k}) translate(0 -28)`}>
          <rect width={w} height={22} rx={11} fill="#0f172a" stroke={color} />
          <text x={9} y={15} fontSize={12} fontWeight={600} fontFamily="var(--font-ui)" fill="#f8fafc"
            textLength={w - 18} lengthAdjust="spacingAndGlyphs">{aimed.label}</text>
        </g>
      </g>
    );
  };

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
          // Delta-from-previous (like the other canvases): survives a
          // machine-seeded survivor pan (data null) and never stomps
          // concurrent viewport writers with an arm-time snapshot.
          panPrev.current = { x: ef.x, y: ef.y };
          userAdjusted.current = true;
        } else if (ef.gesture === 'moveDev') {
          const d = ef.data as MoveData;
          const next = { deviceId: d.deviceId, span: d.slot.ruSpan, name: d.name, target: null };
          dragRef.current = next; // ref first: commit may land before React flushes
          setDrag(next);
        } else if (ef.gesture === 'cable') {
          cabling.pick((ef.data as CableData).grip);
        }
        break;
      case 'update':
        if (ef.gesture === 'box') {
          const d = ef.data as BoxData;
          const p = svgPoint(ef.x, ef.y);
          setBox(normalizeRect(d.x, d.y, p.x, p.y));
        } else if (ef.gesture === 'cable') {
          const p = svgPoint(ef.x, ef.y);
          cabling.track((ef.data as CableData).grip, p.x, p.y);
        } else if (ef.gesture === 'pan') {
          const prev = panPrev.current;
          panPrev.current = { x: ef.x, y: ef.y };
          setVp((v) => panBy(v, ef.x - prev.x, ef.y - prev.y));
        } else if (ef.gesture === 'moveDev') {
          const d = ef.data as MoveData;
          const cur = dragRef.current;
          if (!cur) break;
          const t = hitTarget(ef.x, ef.y);
          const dev = devices.find((x) => x.id === d.deviceId);
          const l = t && dev && moveLanding(dev, t.col.rack, devices, d.slot.side, t.u - d.grab, racks);
          // Back over its own slot (or off the racks): nothing would change, so show nothing.
          if (!t || !l || (l.rackId === d.fromRackId && l.slot.ru === d.slot.ru)) {
            setDragRackId(null);
            const cleared = { ...cur, target: null };
            dragRef.current = cleared;
            setDrag(cleared);
            break;
          }
          // Preview draws in the column of the device's OWN side (where it
          // will actually land), not the hovered column.
          const colX = d.slot.side === 'rear' ? t.col.rearX : t.col.frontX;
          setDragRackId(l.rackId);
          const next = {
            ...cur,
            target: { rackId: l.rackId, colX, u: l.slot.ru, ok: l.ok, reason: l.ok ? null : l.label },
          };
          dragRef.current = next;
          setDrag(next);
        }
        break;
      case 'commit':
        markGestureComplete(); // earned quiet (M3c)
        if (ef.gesture === 'box') {
          const d = ef.data as BoxData;
          const p = svgPoint(ef.x, ef.y);
          setBox(null);
          const racksOf = cols.map((c) => ({ id: c.rack.id, box: { x: c.frontX, y: c.y, w: c.rearX + c.size.width - c.frontX, h: c.size.height } }));
          onPickBox?.(devicesInMarquee(racksOf, normalizeRect(d.x, d.y, p.x, p.y)), d.add);
        } else if (ef.gesture === 'pan') {
          // Null data = machine-seeded survivor pan (touch, never a right-drag).
          const d = ef.data as PanData | null;
          if (d?.button === 2) suppressMenu.current = true; // no menu after a real right-pan
        } else if (ef.gesture === 'moveDev') {
          const d = ef.data as MoveData;
          const t = dragRef.current?.target ?? null;
          dragRef.current = null;
          setDrag(null);
          setDragRackId(null);
          if (t) onMoveDeviceToRack?.(d.deviceId, t.rackId, t.u);
        } else if (ef.gesture === 'cable') {
          const p = svgPoint(ef.x, ef.y);
          cabling.finish((ef.data as CableData).grip, p.x, p.y);
        }
        break;
      case 'cancel':
        setBox(null);
        if (ef.gesture === 'moveDev') {
          dragRef.current = null;
          setDrag(null);
          setDragRackId(null);
        } else if (ef.gesture === 'cable') {
          // E21/E22: Escape, a lost pointer (pointercancel), or a window blur all
          // land here. Clearing the rubber-band is the WHOLE undo — no cable was
          // ever created, so there is no partial commit to unwind.
          cabling.letGo();
        }
        break;
      case 'click':
        if (ef.gesture === 'box') {
          const d = ef.data as BoxData;
          if (d.faceRackId) onPick?.(d.faceRackId, 'range');
        } else if (ef.gesture === 'cable') {
          const d = ef.data as CableData;
          const p = svgPoint(ef.x, ef.y);
          if (d.second) {
            cabling.finish(d.grip, p.x, p.y);
          } else if (d.grip.replug) {
            onSelectCable?.(d.grip.replug.cableId); // a tap on a taken jack = "which cable is this?"
          } else if (host?.tool || getConnectMode() !== 'drag') {
            cabling.pick(d.grip);
            cabling.arm(d.grip);
          } else if (d.deviceId) {
            onSelect(d.deviceId);
          }
        } else if (ef.gesture === 'pan') {
          const d = ef.data as PanData | null;
          if (aimAt && d?.button === 0) {
            placeHere(ef.x, ef.y);
            break;
          }
          if (d?.pick && d.faceRackId && onPick) {
            onPick(d.faceRackId, d.pick);
            break;
          }
          if (selectedCableId) onSelectCable?.(null);
          if (cabling.armedRef.current) {
            cabling.letGo(); // a tap on open space puts the cable down
            break;
          }
          if (d?.button === 0 && d.faceRackId) onFocusRack(d.faceRackId);
        } else if (ef.gesture === 'moveDev') {
          const d = ef.data as MoveData;
          dragRef.current = null;
          setDrag(null);
          onSelect(d.deviceId, d.additive);
          if (!d.additive) onFocusRack(d.fromRackId); // shift/cmd builds a selection without drilling in
        }
        break;
      case 'pinchUpdate': {
        userAdjusted.current = true;
        // Two-finger touch: centroid delta pans, distance ratio zooms at the
        // centroid (same 1% deadband as the other canvases — touch points
        // update in alternating events, so plain pans oscillate the distance).
        const r = rect();
        const ox = r?.left ?? 0;
        const oy = r?.top ?? 0;
        const cx = (ef.a.x + ef.b.x) / 2 - ox;
        const cy = (ef.a.y + ef.b.y) / 2 - oy;
        const pcx = (ef.prevA.x + ef.prevB.x) / 2 - ox;
        const pcy = (ef.prevA.y + ef.prevB.y) / 2 - oy;
        const dist = Math.hypot(ef.a.x - ef.b.x, ef.a.y - ef.b.y);
        const prevDist = Math.hypot(ef.prevA.x - ef.prevB.x, ef.prevA.y - ef.prevB.y);
        const ratio = prevDist > 0 ? dist / prevDist : 1;
        const zooming = Math.abs(ratio - 1) > 0.01;
        setVp((v) => {
          const panned = panBy(v, cx - pcx, cy - pcy);
          return zooming ? zoomAt(panned, ratio, cx, cy, ROW_MIN_SCALE) : panned;
        });
        break;
      }
      case 'pinchEnd':
        markGestureComplete();
        break;
      default:
        break; // begin(pan)/pinchStart/swallowClick need no DOM work here
    }
  };
  dispatchRef.current = (e: MachineEvent, mods?: { alt?: boolean; shift?: boolean }) => {
    const r = reduce(machine.current, e, mods);
    machine.current = r.state;
    for (const ef of r.effects) runMachineEffect(ef);
  };

  // Escape / undo-mid-drag routing (the designer's keyboard handler drives this).
  useEffect(() => {
    if (!gestureApi) return;
    gestureApi.current = {
      cancel: () => dispatchRef.current({ type: 'escape' }),
      active: () => machine.current.phase !== 'idle',
      clearArmed: () => {
        if (!cablingRef.current.armedRef.current) return false;
        cablingRef.current.letGo();
        return true;
      },
    };
    return () => {
      gestureApi.current = null;
    };
  }, [gestureApi]);

  const cablingRef = useRef(cabling);
  cablingRef.current = cabling;

  /**
   * Try to resolve a press as cabling. Priority is cable > device: jacks are the
   * smaller target, and an armed cable owns the next press wherever it lands.
   */
  const pressCable = (e: React.PointerEvent, deviceId: string | null): boolean => {
    const cb = cablingRef.current;
    const p = svgPoint(e.clientX, e.clientY);
    const armed = cb.armedRef.current;
    const grip = armed ?? cb.gripAt(p.x, p.y, portsHittable(tierRef.current));
    if (!grip) return false;
    e.stopPropagation();
    dispatchRef.current({
      type: 'arm',
      gesture: 'cable',
      data: { grip, deviceId, second: armed != null } satisfies CableData,
      swallowTrailingClick: true,
      pointerId: e.pointerId,
      pointerType: e.pointerType as PointerKind,
      x: e.clientX,
      y: e.clientY,
    });
    return true;
  };
  const pressCableRef = useRef(pressCable);
  pressCableRef.current = pressCable;
  const onSelectCableRef = useRef(onSelectCable);
  onSelectCableRef.current = onSelectCable;

  const onCableDown = useCallback((e: React.PointerEvent, id: string) => {
    if (machine.current.phase !== 'idle' || e.button !== 0 || aimAtRef.current) return;
    if (pressCableRef.current(e, null)) return; // the plug end sits on a jack
    e.stopPropagation();
    onSelectCableRef.current?.(id);
  }, []);

  // Stable (touches refs only) so RowScene's memo isn't defeated by identity churn.
  const onDevDown = useCallback((e: React.PointerEvent, d: Device, rack: Rack) => {
    if (machine.current.phase !== 'idle') return; // container routes second pointers
    if (e.button !== 0) return; // middle/right bubble to the container pan
    if (aimAtRef.current) return; // placing: the container owns the click
    e.stopPropagation();

    if (pressCableRef.current(e, d.id)) return;

    dispatchRef.current({
      type: 'arm',
      gesture: 'moveDev',
      data: {
        deviceId: d.id,
        grab: Math.max(0, (hitTargetRef.current(e.clientX, e.clientY)?.u ?? 0) - (d.ru ?? 0)),
        slot: slotOf(d),
        name: d.name,
        fromRackId: rack.id,
        additive: e.shiftKey || e.metaKey || e.ctrlKey,
      } satisfies MoveData,
      swallowTrailingClick: true,
      pointerId: e.pointerId,
      pointerType: e.pointerType as PointerKind,
      x: e.clientX,
      y: e.clientY,
    });
  }, []);

  function onContainerDown(e: React.PointerEvent) {
    if (machine.current.phase !== 'idle') {
      // Second pointer: the machine decides (touch → pinch, mouse → ignored).
      dispatchRef.current({
        type: 'down',
        pointerId: e.pointerId,
        pointerType: e.pointerType as PointerKind,
        button: e.button,
        x: e.clientX,
        y: e.clientY,
      });
      return;
    }
    const t = e.target as Element;
    // Chevron buttons and the zoom cluster keep their native clicks — arming
    // would capture the pointer and retarget those clicks away from them.
    if (t.closest('[data-canvas-chrome]') || t.closest('g[role="button"]')) return;
    if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
    if (e.button === 1) e.preventDefault(); // Windows would start its autoscroll
    const faceAttr = t.closest('[data-rack-face]')?.getAttribute('data-rack-face') ?? null;
    const faceRackId = faceAttr ? faceAttr.replace(/-(front|rear)$/, '') : null;
    if (e.button === 0 && e.shiftKey && onPickBox && !aimAt && !cabling.armedRef.current) {
      const p = svgPoint(e.clientX, e.clientY);
      dispatchRef.current({
        type: 'arm',
        gesture: 'box',
        data: { faceRackId, x: p.x, y: p.y, add: e.ctrlKey || e.metaKey } satisfies BoxData,
        swallowTrailingClick: true,
        pointerId: e.pointerId,
        pointerType: e.pointerType as PointerKind,
        x: e.clientX,
        y: e.clientY,
      });
      return;
    }
    dispatchRef.current({
      type: 'arm',
      gesture: 'pan',
      data: {
        tx: vpRef.current.tx,
        ty: vpRef.current.ty,
        faceRackId,
        button: e.button,
        pick: e.ctrlKey || e.metaKey ? 'toggle' : null,
      } satisfies PanData,
      swallowTrailingClick: true,
      pointerId: e.pointerId,
      pointerType: e.pointerType as PointerKind,
      x: e.clientX,
      y: e.clientY,
    });
  }
  function onContainerMove(e: React.PointerEvent) {
    if (machine.current.phase === 'idle') {
      if (aimAt) aimHere(e.clientX, e.clientY);
      if (cabling.armed) {
        const p = svgPoint(e.clientX, e.clientY);
        cabling.track(cabling.armed, p.x, p.y);
      }
      return;
    }
    dispatchRef.current(
      {
        type: 'move',
        pointerId: e.pointerId,
        buttons: e.buttons,
        x: e.clientX,
        y: e.clientY,
      },
      { alt: e.altKey, shift: e.shiftKey },
    );
  }
  function onContainerUp(e: React.PointerEvent) {
    if (machine.current.phase === 'idle') return;
    dispatchRef.current(
      { type: 'up', pointerId: e.pointerId, x: e.clientX, y: e.clientY },
      { alt: e.altKey, shift: e.shiftKey },
    );
  }
  function onContextMenu(e: React.MouseEvent) {
    if (suppressMenu.current) {
      e.preventDefault();
      suppressMenu.current = false;
      return;
    }
    if (!onMenu || (e.target as Element).closest('[data-canvas-chrome]')) return;
    e.preventDefault();
    // The right button's pan has the pointer captured, so the event's own target is the canvas.
    const el = document.elementsFromPoint?.(e.clientX, e.clientY)[0] ?? (e.target as Element);
    const face = el.closest('[data-rack-face]')?.getAttribute('data-rack-face');
    const p = svgPoint(e.clientX, e.clientY);
    const zone = layout.zones.find((z) => p.x >= z.x && p.x <= z.x + z.w && p.y >= -AREA_TOP && p.y <= height + FLOOR_H);
    const what: SignOf | null = face ? { rack: face.replace(/-(front|rear)$/, '') } : zone ? { room: zone.area.id } : null;
    if (what) onMenu(what, e.clientX, e.clientY);
    else onRowMenu?.(e.clientX, e.clientY);
  }
  /** Where the selected cable's controls hang: the middle of its curve, in container px. */
  const cableAnchor = () => {
    const i = cables.findIndex((c) => c.id === selectedCableId);
    const c = cables[i];
    if (!c) return null;
    const find = (key: string) => portTargets.find((p) => portKey(p) === key);
    const a = find(portKey(c.aEnd));
    const b = find(portKey(c.bEnd));
    const rackOf = (id: string) => devices.find((d) => d.id === id)?.rackId;
    const one = a ?? b;
    if (!one) return null;
    const apart = index.apart(rackOf(c.aEnd.deviceId), rackOf(c.bEnd.deviceId));
    if (!apart && (!a || !b)) return null;
    // Between two areas there is no middle to hang on: the end that is shown carries them.
    const control = apart ? portCenter(one) : cablePath(portCenter(a!), portCenter(b!), i, rackOf(a!.deviceId) !== rackOf(b!.deviceId)).control;
    return {
      cable: c,
      box: { x: control.x * vp.scale + vp.tx - 10, y: control.y * vp.scale + vp.ty - 10, width: 20, height: 20 },
    };
  };
  const zoomStep = (k: number) => {
    userAdjusted.current = true;
    const r = rect();
    setVp((v) => zoomTo(v, v.scale * k, r?.width ?? 800, r?.height ?? 600, ROW_MIN_SCALE));
  };

  /** Live drop preview: the device's U-span outlined at the hovered bay. */
  const renderDropPreview = () => {
    const t = drag?.target;
    if (!drag || !t) return null;
    const col = cols.find((c) => c.rack.id === t.rackId);
    if (!col) return null;
    const origin = bayOrigin(t.colX, col.y);
    const y = origin.y + uToY(col.rack, t.u, drag.span);
    const h = drag.span * U_PX;
    const color = t.ok ? '#22c55e' : '#f59e0b';
    const label = `${drag.name} → U${t.u}${drag.span > 1 ? `–U${t.u + drag.span - 1}` : ''}${t.reason ? ` · ${t.reason}` : ''}`;
    return (
      <g pointerEvents="none" data-testid="row-drop-preview">
        <rect x={origin.x} y={y} width={BAY_W} height={h} rx={3}
          fill={color} fillOpacity={0.14} stroke={color} strokeWidth={1.5} strokeDasharray="5 3" />
        {/* Label sits on an opaque theme plate — raw green/amber 9px text on
            the light canvas was ~2:1 contrast; the outline still carries the
            ok/blocked color and the reason text is the non-color cue. */}
        <rect x={origin.x} y={y - 17} width={label.length * 6.2 + 10} height={14} rx={3}
          fill="var(--chrome-bg)" stroke={color} strokeWidth={1} />
        <text x={origin.x + 5} y={y - 6.5} fontSize={10} fontFamily="var(--font-mono)"
          fill="var(--chrome-fg)">
          {label}
        </text>
      </g>
    );
  };

  return (
    <div
      ref={containerRef}
      className={styles.panCanvas}
      data-canvas-surface
      tabIndex={-1} /* programmatic focus target: Escape/menu-close land here */
      onPointerDown={onContainerDown}
      onPointerMove={onContainerMove}
      onPointerUp={onContainerUp}
      onPointerCancel={() => dispatchRef.current({ type: 'cancel' })}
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
        // Only a loss of the pointer the machine still OWNS cancels — the
        // browser also fires this for fingers the machine itself released
        // (pinch → survivor pan must keep panning).
        if (machine.current.phase !== 'idle' && ownsPointer(machine.current, e.pointerId)) {
          dispatchRef.current({ type: 'lostcapture' });
        }
      }}
      onContextMenu={onContextMenu}
      onPointerLeave={() => { setAimed(null); setVacant(null); }}
      onDragOver={(e) => {
        if (!aimAt) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        aimHere(e.clientX, e.clientY);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) { setAimed(null); setVacant(null); }
      }}
      onDrop={(e) => {
        if (aimAt && placeHere(e.clientX, e.clientY)) e.preventDefault();
      }}
    >
      <svg
        ref={svgRef}
        width={width}
        height={svgH}
        className={styles.svg}
        style={{ overflow: 'visible', transformOrigin: '0 0', transform: `translate3d(${vp.tx}px, ${vp.ty}px, 0) scale(${vp.scale})` }}
        role="img"
        aria-label="All racks"
      >
        <g dangerouslySetInnerHTML={{ __html: RACK_ART_DEFS }} />
        <RowScene
          layout={layout}
          index={index}
          span={span}
          cols={cols}
          devices={devices}
          cables={cables}
          views={views}
          activeRackId={activeRackId}
          selectedId={selectedId}
          selectedIds={selectedIds}
          tier={sceneTier}
          portsByDevice={portsByDevice}
          searchHits={searchHits}
          showRear={showRear}
          colorBy={colorBy}
          failure={failure}
          dragRackId={dragRackId}
          dimmedId={drag && drag.target ? drag.deviceId : null}
          onDevDown={onDevDown}
          onReorder={onReorder}
          selectedCableId={selectedCableId}
          hiddenCableId={cabling.heldCableId}
          onCableDown={onCableDown}
        />
        {renderDropPreview()}
        {renderAimed()}
        {box && <rect data-testid="rack-box" pointerEvents="none" x={box.x} y={box.y} width={box.w} height={box.h} fill="var(--accent)" fillOpacity={0.1} stroke="var(--accent)" strokeWidth={1.5 / vp.scale} />}
        {cabling.overlay(vp.scale, showsPorts(tier))}
      </svg>
      <RowSigns
        layout={layout}
        index={index}
        devices={devices}
        cables={cables}
        vp={vp}
        span={span}
        rows={signRows}
        alone={alone}
        svgPoint={svgPoint}
        onFocusRack={onFocusRack}
        onShowArea={(area, only) => {
          const zone = layout.zones.find((z) => z.area.id === area.id);
          const r = rect();
          if (only || !zone || !r) return onShowArea?.(area, only);
          userAdjusted.current = true;
          setVp((v) => revealBox(v, { x: zone.x, y: -AREA_TOP, w: zone.w, h: height + AREA_TOP }, r.width, r.height));
        }}
        onPan={(dx) => {
          const w = rect()?.width ?? 0;
          setVp((v) => {
            // Only as far as there is something to come to.
            const to = dx < 0 ? Math.min(v.tx, Math.max(v.tx + dx, w - 20 - width * v.scale)) : Math.max(v.tx, Math.min(v.tx + dx, 20));
            if (to === v.tx) return v;
            userAdjusted.current = true;
            return { ...v, tx: to };
          });
        }}
        {...{ onRoom, onAddRack, onMenu, renaming, onRenaming, onRename, picked, onPick, roomKey }}
        onPlaceRacks={onPlaceRacks}
        onMoveArea={onMoveArea}
        onNewArea={onNewArea}
      />
      {cableActions &&
        machine.current.phase === 'idle' &&
        !cabling.armed &&
        (() => {
          const at = cableAnchor();
          const r = rect();
          return at && r ? (
            <RackCableControls
              key={at.cable.id}
              anchor={at.box}
              vw={r.width}
              vh={r.height}
              cable={at.cable}
              actions={cableActions}
            />
          ) : null;
        })()}
      <div className={styles.zoomControls} data-canvas-chrome data-demote="chrome">
        <button onClick={() => zoomStep(1 / 1.2)} aria-label="Zoom out" title="Zoom out">−</button>
        <span>{Math.round(vp.scale * 100)}%</span>
        <button onClick={() => zoomStep(1.2)} aria-label="Zoom in" title="Zoom in">+</button>
        <button onClick={fitNow} aria-label="Fit to screen" title="Fit to screen">⊡</button>
      </div>
    </div>
  );
}
